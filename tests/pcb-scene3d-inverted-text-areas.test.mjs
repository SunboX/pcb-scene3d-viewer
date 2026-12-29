import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCopperOutlineTextFactory } from '../src/PcbScene3dCopperOutlineTextFactory.mjs'
import { PcbScene3dCopperTextFactory } from '../src/PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dSilkscreenFactory } from '../src/PcbScene3dSilkscreenFactory.mjs'
import { PcbScene3dViewCompensation } from '../src/PcbScene3dViewCompensation.mjs'
import { PcbScene3dViewScale } from '../src/PcbScene3dViewScale.mjs'
import { ExportedBoardFixtures } from './helpers/ExportedBoardFixtures.mjs'

/** Pixels of a picture per mil. */
const PICTURE_SCALE = 2
/** Fits on the board of the fixtures wherever it turns. */
const AREA = {
    x: 0,
    y: -160,
    width: 360,
    height: 160,
    fontSize: 100,
    lines: [
        { text: 'WH', x: 130, y: -90, width: 90 },
        { text: 'L', x: 145, y: -10, width: 60 }
    ]
}

/** @typedef {{ text: string, left: number, right: number, baseline: number, size: number, kerning: string }} WrittenLine */

/**
 * Replaces the document of the browser by one that notes what is written. Every
 * letter is half as wide as the font is high, and a tenth of it is blank on
 * both sides together.
 * @param {import('node:test').TestContext} t Test context.
 * @param {object} [extents] Measured distances from the baseline.
 * @returns {WrittenLine[]} Visible edges and baselines, counted in mils from the upper left corner of the picture.
 */
function writeWithFakeFont(t, extents = {}) {
    const written = []
    const kept = []
    let place = { x: 0, y: 0, scaleX: 1, scaleY: 1 }
    const context = {
        font: '',
        fontKerning: 'auto',
        measureText(text) {
            const size = Number(/([\d.]+)px/u.exec(context.font)[1])
            const width = (text.length * size) / 2
            return {
                width,
                actualBoundingBoxLeft: -size / 20,
                actualBoundingBoxRight: width - size / 20,
                actualBoundingBoxAscent: size * 0.7,
                actualBoundingBoxDescent: size * 0.2,
                ...extents
            }
        },
        save: () => kept.push([place, context.fontKerning]),
        restore: () => ([place, context.fontKerning] = kept.pop()),
        setTransform(scaleX, _b, _c, scaleY, x, y) {
            place = { x, y, scaleX, scaleY }
        },
        translate(x, y) {
            place = {
                ...place,
                x: place.x + x * place.scaleX,
                y: place.y + y * place.scaleY
            }
        },
        scale(x, y) {
            place = {
                ...place,
                scaleX: place.scaleX * x,
                scaleY: place.scaleY * y
            }
        },
        fillRect() {},
        fillText(text, x, y) {
            const {
                width,
                actualBoundingBoxLeft = 0,
                actualBoundingBoxRight = width
            } = context.measureText(text)
            const across = (value) =>
                (place.x + value * place.scaleX) / PICTURE_SCALE
            written.push({
                text,
                left: across(x - actualBoundingBoxLeft),
                right: across(x + actualBoundingBoxRight),
                baseline: (place.y + y * place.scaleY) / PICTURE_SCALE,
                size: Number(/([\d.]+)px/u.exec(context.font)[1]),
                kerning: context.fontKerning
            })
        }
    }
    const before = globalThis.document
    globalThis.document = {
        createElement: () => ({ getContext: () => context })
    }
    t.after(() => {
        if (before === undefined) delete globalThis.document
        else globalThis.document = before
    })
    return written
}

/**
 * Builds an inverted text in an outline font.
 * @param {object} [changes] Other fields.
 * @returns {object}
 */
function text(changes = {}) {
    return {
        value: 'WH\nL',
        x: -40,
        y: 30,
        rotation: 0,
        rotationFrame: 'board',
        sizeX: 100,
        sizeY: 100,
        hAlign: 'left',
        vAlign: 'baseline',
        mirrored: false,
        side: 'top',
        fontType: 1,
        trueTypeFontScale: 1,
        isInverted: true,
        marginBorderWidth: 20,
        ...changes
    }
}

/**
 * Shows one text on the silkscreen and on copper.
 * @param {object} row Text.
 * @param {string} [preset] View.
 * @returns {{ width: number, height: number, at: (x: number, y: number) => number[] }[]} Size of both pictures in mils, and a function that finds a point of the picture, counted in mils from its upper left corner, on the board.
 */
function show(row, preset = 'isometric') {
    const scene = {
        sourceFormat: 'altium',
        board: { ...ExportedBoardFixtures.board(), centerX: 0, centerY: 0 },
        detail: { copperTexts: [row] }
    }
    const scale = PcbScene3dViewScale.resolve(preset, scene)
    const root = new THREE.Group()
    root.scale.set(scale.x, scale.y, scale.z)
    root.add(
        PcbScene3dSilkscreenFactory.buildGroup(
            THREE,
            { [row.side]: { texts: [row] } },
            31,
            -31,
            (x, y) => ({ x, y })
        ),
        PcbScene3dCopperOutlineTextFactory.buildGroup(THREE, scene)
    )
    PcbScene3dViewCompensation.apply(root, scale)
    root.updateMatrixWorld(true)
    const planes = []
    root.traverse((object) => object.isMesh && planes.push(object))
    assert.equal(planes.length, 2)

    return planes.map((plane) => {
        const { position, uv } = plane.geometry.attributes
        const corner = (u, v) =>
            new THREE.Vector3()
                .fromBufferAttribute(
                    position,
                    [0, 1, 2, 3].find(
                        (index) => uv.getX(index) === u && uv.getY(index) === v
                    )
                )
                .applyMatrix4(plane.matrixWorld)
        const origin = corner(0, 1)
        const right = corner(1, 1).sub(origin)
        const down = corner(0, 0).sub(origin)
        const [width, height] = [right.length(), down.length()]

        return {
            width,
            height,
            at: (x, y) => {
                const point = origin
                    .clone()
                    .addScaledVector(right, x / width)
                    .addScaledVector(down, y / height)
                return [point.x / scale.x, point.y / scale.y]
            }
        }
    })
}

/**
 * Checks that two lists have the same numbers, apart from their rounding.
 * @param {number[]} actual Numbers.
 * @param {number[]} expected Expected numbers.
 * @returns {void}
 */
function assertClose(actual, expected) {
    assert.equal(actual.length, expected.length)
    assert.ok(
        actual.every(
            (value, index) => Math.abs(value - expected[index]) < 1e-3
        ),
        `${actual} instead of ${expected}`
    )
}

/**
 * Lists the kinds of places that a text can have.
 * @returns {object[]}
 */
function places() {
    return ['top', 'bottom'].flatMap((side) =>
        [false, true].flatMap((mirrored) =>
            [0, 30, 90, 200].map((rotation) => ({ side, mirrored, rotation }))
        )
    )
}

for (const [value, ascent, descent] of [
    ['----', 32, -22],
    ['HI', 70, 0],
    ['__', -4, 12]
]) {
    test(`measured inverted ${value} respects signed baseline distances on silk and copper`, (t) => {
        const written = writeWithFakeFont(t, {
            actualBoundingBoxAscent: ascent,
            actualBoundingBoxDescent: descent
        })
        const row = text({ value })
        const margin = row.marginBorderWidth
        for (const plane of show(row)) {
            assert.equal(plane.height, ascent + descent + 2 * margin)
            assertClose(plane.at(margin, margin + ascent), [row.x, row.y])
        }
        assert.deepEqual(
            written.map((line) => line.baseline),
            [margin + ascent, margin + ascent]
        )
    })
}

test('a stated area and its letters lie at their place on the board', (t) => {
    const written = writeWithFakeFont(t)
    // Scenes count `y` down and angles counterclockwise.
    const [plain] = show(text({ invertedArea: AREA }))
    assertClose(plain.at(0, 0), [-40, -130])
    assertClose(plain.at(360, 160), [320, 30])
    const [turned] = show(text({ invertedArea: AREA, rotation: 90 }))
    assertClose(turned.at(0, 160), [-40, 30])
    assertClose(turned.at(360, 160), [-40, -330])
    const [mirrored] = show(text({ invertedArea: AREA, mirrored: true }))
    assertClose(mirrored.at(0, 160), [-40, 30])
    assertClose(mirrored.at(360, 0), [-400, -130])

    for (const place of places()) {
        const row = text({ ...place, invertedArea: AREA })
        const onBoard = (x, y) => {
            const point = PcbScene3dCopperTextFactory.placePoint(row, {
                x: row.x + x,
                y: row.y + y
            })
            return [point.x, point.y]
        }
        for (const preset of ['isometric', 'top', 'bottom']) {
            written.length = 0
            for (const { width, height, at } of show(row, preset)) {
                assertClose([width, height], [360, 160])
                assertClose(at(0, 0), onBoard(0, -160))
                assertClose(at(360, 0), onBoard(360, -160))
                assertClose(at(0, 160), onBoard(0, 0))

                for (const { x, y, width: visible } of AREA.lines) {
                    const line = written.shift()
                    assertClose(at(line.left, line.baseline), onBoard(x, y))
                    assertClose(
                        at(line.right, line.baseline),
                        onBoard(x + visible, y)
                    )
                }
            }
            assert.deepEqual(written, [])
        }
    }
})

test('letters of a stated area have its font size and are not moved in pairs', (t) => {
    const written = writeWithFakeFont(t)
    show(text({ invertedArea: { ...AREA, fontSize: 80 } }))

    assert.deepEqual(
        written.map(({ text, size, kerning }) => [text, size, kerning]),
        Array(2)
            .fill([
                ['WH', 80, 'none'],
                ['L', 80, 'none']
            ])
            .flat()
    )

    // Pairs of letters stay apart in every other text as well.
    written.length = 0
    show(text({ isInverted: false }))
    show(text())
    assert.equal(written.length, 8)
    assert.ok(written.every(({ kerning }) => kerning === 'none'))
})

test('browsers that do not know the edges of letters fit their widths', (t) => {
    const written = writeWithFakeFont(t)
    const context = document.createElement('canvas').getContext('2d')
    const { measureText } = context
    context.measureText = (value) => ({ width: measureText(value).width })
    show(text({ invertedArea: AREA }))

    assertClose(
        written.flatMap(({ left, right }) => [left, right]),
        [130, 220, 145, 205, 130, 220, 145, 205]
    )
})

test('a scene without a stated area is measured', (t) => {
    const written = writeWithFakeFont(t)
    const sized = {
        value: 'WH',
        useInvertedRectangle: true,
        textboxRectWidth: 360,
        textboxRectHeight: 160
    }
    /** Shows the text and lists the corners of its area and its letters. */
    const measure = (changes) => {
        written.length = 0
        const [{ width, height, at }] = show(text(changes))
        const [{ left, baseline }] = written
        return {
            corners: [...at(0, 0), ...at(width, height)],
            letters: at(left, baseline)
        }
    }

    // Two letters are 100 wide and reach from 20 below to 70 above.
    assertClose(measure({ value: 'WH' }).corners, [-60, -60, 80, 70])
    assertClose(measure({ value: 'WH' }).letters, [-35, 30])

    const points = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((point) => {
        const { corners, letters } = measure({
            ...sized,
            textboxRectJustification: point
        })
        // The place of the text is the lower left corner.
        assertClose(corners, [-40, -130, 320, 30])
        return letters
    })
    const [left, center, right] = [-35, 95, 225]
    const [top, middle, bottom] = [-60, -25, 10]
    assertClose(
        points.flat(),
        [left, center, right].flatMap((x) =>
            [top, middle, bottom].flatMap((y) => [x, y])
        )
    )
    assertClose(measure(sized).letters, [left, bottom])
    assertClose(
        measure({ ...sized, textboxRectJustification: 1, textOffsetMil: 8 })
            .letters,
        [left + 8, top + 8]
    )
    assertClose(
        measure({ ...sized, textboxRectJustification: 9, textOffsetMil: 8 })
            .letters,
        [right - 8, bottom - 8]
    )

    // An area that is too small grows to the right and up.
    assertClose(
        measure({ ...sized, textboxRectWidth: 50, textboxRectHeight: 30 })
            .corners,
        [-40, -60, 60, 30]
    )
})

test('an incomplete area of a scene is measured', (t) => {
    writeWithFakeFont(t)
    const sizeOf = (invertedArea) => {
        const [{ width, height }] = show(text({ value: 'WH', invertedArea }))
        return [width, height]
    }

    assertClose(sizeOf(AREA), [360, 160])
    for (const area of [
        null,
        'area',
        { ...AREA, x: undefined },
        { ...AREA, y: NaN },
        { ...AREA, width: 0 },
        { ...AREA, height: -160 },
        { ...AREA, width: Infinity },
        { ...AREA, fontSize: '100' },
        { ...AREA, lines: null }
    ]) {
        assertClose(sizeOf(area), [140, 130])
    }
})

test('lines of a stated area without a place are left out', (t) => {
    const written = writeWithFakeFont(t)
    const [line] = AREA.lines
    show(
        text({
            invertedArea: {
                ...AREA,
                lines: [
                    null,
                    { ...line, x: NaN },
                    { ...line, width: 0 },
                    { ...line, y: undefined },
                    line
                ]
            }
        })
    )

    assert.deepEqual(
        written.map(({ text }) => text),
        ['WH', 'WH']
    )
})

test('exported boards have the area and the letters of the view', async (t) => {
    writeWithFakeFont(t)
    // The strokes of the letter fill the sides and the foot of its place.
    const area = {
        ...AREA,
        lines: [{ text: 'U', x: 130, y: -50, width: 90 }]
    }
    for (const place of places()) {
        const row = text({ ...place, invertedArea: area })
        const [{ at }] = show(row)
        const { covers } = await ExportedBoardFixtures.build({
            copperTexts: [row],
            silkscreen: { [row.side]: { texts: [row] } }
        })
        for (const kind of ['silkscreen', 'copper']) {
            /** Tells whether a point of the picture is filled. */
            const isFilled = (x, y) => covers(kind, row.side, ...at(x, y))

            for (const [x, y] of [
                [0, 0],
                [360, 0],
                [360, 160],
                [0, 160]
            ]) {
                const [insideX, insideY] = [x ? x - 1 : 1, y ? y - 1 : 1]
                const [outsideX, outsideY] = [x ? x + 1 : -1, y ? y + 1 : -1]
                assert.equal(isFilled(insideX, insideY), true)
                assert.equal(isFilled(outsideX, insideY), false)
                assert.equal(isFilled(insideX, outsideY), false)
            }
            // The letter reaches from 130 to 220 and stands at 110.
            assert.equal(isFilled(129, 75), true)
            assert.equal(isFilled(131, 75), false)
            assert.equal(isFilled(175, 75), true)
            assert.equal(isFilled(219, 75), false)
            assert.equal(isFilled(221, 75), true)
            assert.equal(isFilled(175, 109), false)
            assert.equal(isFilled(175, 111), true)
        }
    }
})

test('narrow edges around exported letters stay closed', async () => {
    const visible = { x: -2, y: -73.6, width: 94, height: 75.6 }
    const { meshes, covers } = await ExportedBoardFixtures.build({
        silkscreen: {
            top: {
                texts: [
                    text({
                        x: 0,
                        y: 0,
                        invertedArea: {
                            ...visible,
                            fontSize: 100,
                            lines: [{ text: 'U', x: 0, y: 0, width: 90 }]
                        }
                    })
                ]
            }
        }
    })

    // The inner side of the letter is joined to the rest at its top.
    assert.equal(
        meshes.filter(({ name }) => name.startsWith('silkscreen-top')).length,
        1
    )
    for (const x of [1, 20, 45, 70, 89]) {
        assert.equal(covers('silkscreen', 'top', x, 1), true)
        assert.equal(covers('silkscreen', 'top', x, -72.6), true)
    }
    for (const y of [-60, -40, -20]) {
        assert.equal(covers('silkscreen', 'top', -1, y), true)
        assert.equal(covers('silkscreen', 'top', 91, y), true)
    }
})

test('exported boards without a stated area put it at the place of the text', async () => {
    const { covers } = await ExportedBoardFixtures.build({
        silkscreen: {
            top: {
                texts: [
                    text({
                        value: 'L',
                        x: -200,
                        y: 100,
                        useInvertedRectangle: true,
                        textboxRectWidth: 400,
                        textboxRectHeight: 200,
                        textboxRectJustification: 9
                    })
                ]
            }
        }
    })
    const isFilled = (x, y) => covers('silkscreen', 'top', x, y)

    assert.equal(isFilled(-199, 99), true)
    assert.equal(isFilled(199, -99), true)
    assert.equal(isFilled(-201, 99), false)
    assert.equal(isFilled(-199, 101), false)
    assert.equal(isFilled(199, -101), false)
    // The letter stands in the lower right corner.
    const letters = [140, 150, 160, 170, 180, 190].filter(
        (x) => !isFilled(x, 40) || !isFilled(x, 60)
    )
    assert.ok(letters.length > 0)
})
