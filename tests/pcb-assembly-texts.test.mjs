import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbAssemblyBoardArtwork } from '../src/PcbAssemblyBoardArtwork.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dCopperTextFactory } from '../src/PcbScene3dCopperTextFactory.mjs'

const BOARD = {
    widthMil: 1000,
    heightMil: 1000,
    thicknessMil: 60,
    centerX: 0,
    centerY: 0
}

/**
 * Builds the meshes of a made-up board that counts `y` down.
 * @param {{ top?: object[], bottom?: object[], copper?: object[], silkscreen?: object }} texts Texts of either side.
 * @returns {Promise<{ meshes: object[], scene: object }>}
 */
async function build({ top = [], bottom = [], copper = [], silkscreen = {} }) {
    const scene = {
        sourceFormat: 'kicad',
        yAxis: 'down',
        board: BOARD,
        detail: {
            copperTexts: copper,
            silkscreen: {
                top: { ...silkscreen, texts: top },
                bottom: { ...silkscreen, texts: bottom }
            }
        }
    }
    const { meshes } = await PcbAssemblyGeometryBuilder.build(scene)
    return { meshes, scene }
}

/**
 * Lists the meshes of texts.
 * @param {object[]} meshes Assembly meshes.
 * @returns {object[]}
 */
function textMeshes(meshes) {
    return meshes.filter((mesh) => /-text-/u.test(mesh.name))
}

/**
 * Checks whether the upper face of a text covers a point, given in mils from
 * the center of the board with `y` up.
 * @param {object[]} meshes Text meshes.
 * @param {number} x Horizontal position.
 * @param {number} y Vertical position.
 * @returns {boolean}
 */
function covers(meshes, x, y) {
    return meshes.some(({ vertices, faces }) => {
        const height = Math.max(...vertices.map((vertex) => vertex[2]))
        return faces.some((face) => {
            const points = face.map((index) => vertices[index])
            if (points.some((point) => point[2] !== height)) return false
            const sides = points.map(([startX, startY], index) => {
                const [endX, endY] = points[(index + 1) % points.length]
                return (
                    (endX - startX) * (y - startY) -
                    (endY - startY) * (x - startX)
                )
            })
            return (
                sides.every((side) => side >= 0) ||
                sides.every((side) => side <= 0)
            )
        })
    })
}

/**
 * Measures the area that text meshes cover.
 * @param {object[]} meshes Text meshes.
 * @returns {{ left: number, right: number, low: number, high: number }}
 */
function bounds(meshes) {
    const points = meshes.flatMap((mesh) => mesh.vertices)
    const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]))
    return {
        left: Math.min(...xs),
        right: Math.max(...xs),
        low: Math.min(...ys),
        high: Math.max(...ys)
    }
}

/**
 * Builds one text of letters 100 mils high and wide.
 * @param {string} value Text.
 * @param {object} [changes] Other fields.
 * @returns {object}
 */
function text(value, changes = {}) {
    return {
        value,
        x: 0,
        y: 0,
        rotation: 0,
        sizeX: 100,
        sizeY: 100,
        thickness: 10,
        hAlign: 'center',
        vAlign: 'center',
        mirrored: false,
        ...changes
    }
}

test('exported texts consist of the strokes of the 3D view', async () => {
    const texts = [
        text('L'),
        text('F', { x: 200, y: 100, rotation: 30 }),
        text('Two\nlines', { x: -200, hAlign: 'left', vAlign: 'bottom' })
    ]

    for (const single of texts) {
        const { meshes } = await build({ top: [single] })
        const built = textMeshes(meshes)
        const { strokes } = PcbScene3dCopperTextFactory.strokeLines(single)
        assert.ok(strokes.length > 0)
        for (const { x, y } of strokes.flat()) {
            assert.ok(covers(built, x, -y), `${single.value} at ${x}, ${y}`)
        }
    }

    // The upper right of an `L` is empty. A block of its size would fill it.
    const { meshes } = await build({ top: [texts[0]] })
    assert.equal(covers(textMeshes(meshes), 15, 20), false)
})

test('connected letters are single closed bodies with their counters open', async () => {
    const { meshes } = await build({ top: [text('O')] })
    const letters = textMeshes(meshes)

    assert.deepEqual(
        letters.map((mesh) => mesh.name),
        ['silkscreen-top-text-1']
    )
    assert.equal(covers(letters, 0, 0), false)

    const edges = new Map()
    for (const face of letters[0].faces) {
        face.forEach((start, index) => {
            const end = face[(index + 1) % face.length]
            const key = [Math.min(start, end), Math.max(start, end)].join()
            edges.set(key, (edges.get(key) || 0) + 1)
        })
    }
    assert.ok([...edges.values()].every((count) => count === 2))
})

test('separate shapes of a text are bodies of their own', async () => {
    const { meshes } = await build({ top: [text('II')] })

    assert.deepEqual(
        textMeshes(meshes).map((mesh) => mesh.name),
        ['silkscreen-top-text-1-island-1', 'silkscreen-top-text-1-island-2']
    )
})

test('texts lie on their side, mirrored ones run to the left as seen from the top', async () => {
    const { meshes } = await build({
        bottom: [text('LL', { hAlign: 'left', mirrored: true })],
        copper: [
            text('L', { layerId: 1, x: 200 }),
            text('L', { layerId: 32, x: -200 })
        ]
    })
    const at = (name) => meshes.filter((mesh) => mesh.name.startsWith(name))

    assert.ok(bounds(at('silkscreen-bottom-text-1')).right <= 0)
    assert.ok(
        at('silkscreen-bottom-text-1').every((mesh) =>
            mesh.vertices.every((vertex) => vertex[2] < -30)
        )
    )
    assert.ok(at('copper-top-text-1')[0].vertices.every(([, , z]) => z > 29))
    assert.ok(
        at('copper-bottom-text-2')[0].vertices.every(([, , z]) => z < -29)
    )
})

test('letters are as wide as `sizeX` and as high as `sizeY`', async () => {
    const size = async (sizeX, sizeY) => {
        const { meshes } = await build({ top: [text('H', { sizeX, sizeY })] })
        const { left, right, low, high } = bounds(textMeshes(meshes))
        return { width: right - left - 10, height: high - low - 10 }
    }
    const square = await size(100, 100)
    const wide = await size(200, 100)

    assert.ok(Math.abs(wide.height - square.height) < 0.5)
    assert.ok(Math.abs(wide.width - square.width * 2) < 0.5)
})

test('texts in outline fonts have the size of their font', async () => {
    const outline = {
        text: 'HH',
        x: 0,
        y: 0,
        height: 100,
        rotation: 90,
        rotationFrame: 'board',
        fontType: 1
    }
    const { meshes } = await build({ top: [outline] })
    const { left, right, low, high } = bounds(textMeshes(meshes))

    // It reads upwards from its anchor and stands on the left of it.
    assert.ok(left > -75 && left < -65, String(left))
    assert.ok(right > 0 && right < 10, String(right))
    assert.ok(low > 0 && low < 20, String(low))
    assert.ok(high > 100 && high < 140, String(high))
})

test('inverted texts in outline fonts are cut out of their rectangle', async () => {
    const inverted = {
        text: 'L',
        x: 0,
        y: 0,
        height: 100,
        fontType: 1,
        isInverted: true,
        marginBorderWidth: 20
    }
    const { meshes } = await build({ top: [inverted] })
    const plate = textMeshes(meshes)

    assert.equal(covers(plate, -10, 30), true)
    assert.equal(covers(plate, 45, 50), true)
    // The stem of the letter.
    assert.equal(covers(plate, 18, 30), false)

    // Areas that hold the inverted text already need no second one.
    const native = await build({
        top: [inverted],
        silkscreen: { nativeTextKnockouts: true }
    })
    assert.deepEqual(textMeshes(native.meshes), [])
})

test('texts without letters leave no bodies', async () => {
    const { meshes } = await build({ top: [text(''), text(' ')] })

    assert.deepEqual(textMeshes(meshes), [])
})

test('pictures of the board replace the texts of their side', async () => {
    const { meshes, scene } = await build({
        top: [text('L')],
        bottom: [text('L')],
        copper: [text('L', { layerId: 1 }), text('L', { layerId: 32 })]
    })
    const names = (pictures) =>
        textMeshes(PcbAssemblyBoardArtwork.apply(meshes, scene, pictures)).map(
            (mesh) => mesh.name
        )

    assert.deepEqual(names({ top: 'data:image/png;base64,AA==' }), [
        'copper-bottom-text-2',
        'silkscreen-bottom-text-1'
    ])
    assert.equal(names(null).length, 4)
})
