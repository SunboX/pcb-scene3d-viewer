import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dCopperDetailGroupBuilder } from '../src/PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dCopperOutlineTextFactory } from '../src/PcbScene3dCopperOutlineTextFactory.mjs'
import { PcbScene3dCopperTextFactory } from '../src/PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dViewCompensation } from '../src/PcbScene3dViewCompensation.mjs'
import { PcbScene3dViewScale } from '../src/PcbScene3dViewScale.mjs'

const LETTER_WIDTH = 20

/**
 * Replaces the document of the browser by one whose letters are all 20 mils
 * wide, 28 mils high, and reach 8 mils below their baseline.
 * @param {import('node:test').TestContext} t Test context.
 * @returns {{ text?: string, x: number, y: number, width?: number, height?: number, color: string }[]} Filled rectangles and written lines.
 */
function writeWithFakeFont(t) {
    const lines = []
    const context = {
        measureText: (text) => ({
            width: text.length * LETTER_WIDTH,
            actualBoundingBoxAscent: 28,
            actualBoundingBoxDescent: 8
        }),
        clearRect() {},
        scale() {},
        fillRect(x, y, width, height) {
            lines.push({ x, y, width, height, color: this.fillStyle })
        },
        fillText(text, x, y) {
            lines.push({ text, x, y, color: this.fillStyle })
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
    return lines
}

/**
 * Builds a copper text in an outline font.
 * @param {object} [changes] Other fields.
 * @returns {object}
 */
function text(changes = {}) {
    return {
        value: 'AB',
        x: 300,
        y: 200,
        rotation: 0,
        rotationFrame: 'board',
        sizeX: 40,
        sizeY: 40,
        thickness: 4,
        hAlign: 'left',
        vAlign: 'baseline',
        mirrored: false,
        side: 'top',
        fontType: 1,
        ...changes
    }
}

/**
 * Builds the scene of a made-up Altium board.
 * @param {object[]} copperTexts Copper texts.
 * @returns {object}
 */
function sceneOf(copperTexts) {
    return {
        sourceFormat: 'altium',
        board: {
            widthMil: 1000,
            heightMil: 600,
            thicknessMil: 60,
            minX: 0,
            minY: 0,
            centerX: 500,
            centerY: 300
        },
        detail: { copperTexts }
    }
}

/**
 * Collects the text planes of a scene the way the view shows them.
 * @param {object} scene Scene description.
 * @param {string} [preset] View.
 * @returns {{ planes: any[], scale: object }}
 */
function show(scene, preset = 'isometric') {
    const scale = PcbScene3dViewScale.resolve(preset, scene)
    const root = new THREE.Group()
    root.scale.set(scale.x, scale.y, scale.z)
    root.add(PcbScene3dCopperOutlineTextFactory.buildGroup(THREE, scene))
    PcbScene3dViewCompensation.apply(root, scale)
    root.updateMatrixWorld(true)
    const planes = []
    root.traverse((object) => object.isMesh && planes.push(object))
    return { planes, scale }
}

/**
 * Resolves the place of a point of the written picture in the view.
 * @param {any} plane Text plane.
 * @param {number} u Picture coordinate to the right.
 * @param {number} v Picture coordinate upwards.
 * @returns {any}
 */
function pictured(plane, u, v) {
    const { position, uv } = plane.geometry.attributes
    const at = (index) =>
        new THREE.Vector3()
            .fromBufferAttribute(position, index)
            .applyMatrix4(plane.matrixWorld)
    const corner = (cornerU, cornerV) =>
        at(
            [0, 1, 2, 3].find(
                (index) =>
                    uv.getX(index) === cornerU && uv.getY(index) === cornerV
            )
        )
    const origin = corner(0, 0)
    return origin
        .clone()
        .add(corner(1, 0).sub(origin).multiplyScalar(u))
        .add(corner(0, 1).sub(origin).multiplyScalar(v))
}

test('outline texts on copper read like stroke texts on both sides', (t) => {
    writeWithFakeFont(t)

    for (const preset of ['isometric', 'top', 'bottom']) {
        for (const side of ['top', 'bottom']) {
            for (const mirrored of [false, true]) {
                for (const rotation of [0, 30, 90, 180, 250]) {
                    const row = text({ side, mirrored, rotation })
                    const { planes, scale } = show(sceneOf([row]), preset)
                    const name = [preset, side, mirrored, rotation].join(' ')
                    assert.equal(planes.length, 1, name)
                    const { width, height } = planes[0].geometry.parameters
                    // The letters start 5.012 mils inside of their picture.
                    const margin = 40 * 0.895 * 0.14
                    for (const [x, y] of [
                        [0, 0],
                        [40, 0],
                        [0, -28]
                    ]) {
                        const point = pictured(
                            planes[0],
                            (margin + x) / width,
                            (margin + 8 - y) / height
                        )
                        const stroke = PcbScene3dCopperTextFactory.placePoint(
                            row,
                            { x: row.x + x, y: row.y + y }
                        )
                        assert.ok(
                            Math.hypot(
                                point.x - (stroke.x - 500) * scale.x,
                                point.y - (stroke.y - 300) * scale.y
                            ) < 0.01,
                            name + ' at ' + x + ', ' + y
                        )
                        const isAbove = point.z * scale.z > 30
                        assert.equal(isAbove, side === 'top', name)
                    }
                }
            }
        }
    }
})

test('aligned outline texts lie around their anchor', (t) => {
    const lines = writeWithFakeFont(t)
    const bounds = (row) => {
        const [plane] = show(sceneOf([row])).planes
        const { width, height } = plane.geometry.parameters
        const margin = 40 * 0.895 * 0.14
        plane.geometry.computeBoundingBox()
        const { min } = plane.geometry.boundingBox
        return [
            min.x + margin,
            min.y + margin,
            min.x + width - margin,
            min.y + height - margin
        ].map((value) => Math.round(value * 100) / 100 || 0)
    }

    assert.deepEqual(bounds(text()), [0, -8, 40, 28])
    assert.deepEqual(bounds(text({ vAlign: 'bottom' })), [0, -8, 40, 28])
    assert.deepEqual(
        bounds(text({ hAlign: 'center', vAlign: 'center' })),
        [-20, -18, 20, 18]
    )
    assert.deepEqual(
        bounds(text({ hAlign: 'right', vAlign: 'top' })),
        [-40, -36, 0, 0]
    )

    lines.length = 0
    show(sceneOf([text({ value: 'WIDE\nI', hAlign: 'right' })]))
    const written = lines.filter((line) => line.text)
    assert.equal(written[1].x - written[0].x, 3 * LETTER_WIDTH)
})

test('outline texts are the color of exposed or covered copper', (t) => {
    writeWithFakeFont(t)
    const { planes } = show(
        sceneOf([text(), text({ value: 'CD', solderMaskOpening: true })])
    )

    assert.equal(planes.length, 2)
    const colors = planes.map(({ material }) => material.color.getHex())
    assert.equal(colors.filter((color) => color === 0xd9a61d).length, 1)
    for (const plane of planes) {
        assert.equal(plane.material.type, 'MeshStandardMaterial')
        // Silkscreen in outline fonts lies above and is drawn later.
        assert.ok(plane.renderOrder < 0)
    }
})

test('pictures of outline texts hold their coverage and not their color', (t) => {
    const lines = writeWithFakeFont(t)

    for (const isInverted of [false, true]) {
        lines.length = 0
        const [{ geometry, material }] = show(
            sceneOf([text({ isInverted })])
        ).planes
        const { width, height } = geometry.parameters
        const [letters, ground] = isInverted
            ? ['#000000', '#ffffff']
            : ['#ffffff', '#000000']

        // Transparent pixels are black and darken the edges of small texts.
        assert.equal(material.map, null)
        assert.ok(material.alphaMap)
        assert.equal(material.alphaMap.colorSpace, THREE.NoColorSpace)
        assert.deepEqual(lines, [
            { x: 0, y: 0, width, height, color: ground },
            { ...lines[1], text: 'AB', color: letters }
        ])
    }
})

test('light falls on the front of mirrored outline texts', (t) => {
    writeWithFakeFont(t)

    for (const mirrored of [false, true]) {
        const { geometry } = show(sceneOf([text({ mirrored })])).planes[0]
        const { position, normal } = geometry.attributes
        const [a, b, c] = [0, 1, 2].map((corner) =>
            new THREE.Vector3().fromBufferAttribute(
                position,
                geometry.index.getX(corner)
            )
        )
        const face = b.sub(a).cross(c.sub(a))
        assert.ok(face.z * normal.getZ(0) > 0, String(mirrored))
    }
})

test('the generated copper leaves outline texts to the browser fonts', () => {
    const named = (copperTexts) => {
        const names = []
        PcbScene3dCopperDetailGroupBuilder.build(
            THREE,
            sceneOf(copperTexts),
            30.05,
            (x, y) => ({ x: x - 500, y: y - 300 })
        ).traverse((object) => object.isMesh && names.push(object.name))
        return names
    }

    assert.deepEqual(named([text()]), [])
    assert.deepEqual(named([text({ fontType: 0 })]), [
        'mask-covered-copper-text'
    ])
})

test('boards without outline texts on copper do not load fonts', async () => {
    const group = await PcbScene3dCopperOutlineTextFactory.load(
        THREE,
        sceneOf([text({ fontType: 0 })])
    )

    assert.equal(group.children.length, 0)
})

test('exported outline texts keep their alignment', async () => {
    const place = async (changes) => {
        const { meshes } = await PcbAssemblyGeometryBuilder.build(
            sceneOf([text({ value: 'HH', ...changes })])
        )
        const points = meshes
            .filter((mesh) => mesh.name.startsWith('copper-top-text'))
            .flatMap((mesh) => mesh.vertices)
        const [xs, ys] = [0, 1].map((axis) => points.map((q) => q[axis]))
        return [
            (Math.min(...xs) + Math.max(...xs)) / 2 + 200,
            (Math.min(...ys) + Math.max(...ys)) / 2 - 100
        ]
    }

    const [left, baseline] = await place({})
    const [center, middle] = await place({ hAlign: 'center', vAlign: 'center' })
    const [right, top] = await place({ hAlign: 'right', vAlign: 'top' })
    assert.ok(left > 10 && baseline > 10)
    assert.ok(Math.abs(center) < 3 && Math.abs(middle) < 3)
    assert.ok(right < -10 && top < -10)
})

test('covered texts in both fonts have the finish of covered tracks', (t) => {
    writeWithFakeFont(t)
    const scene = sceneOf([text(), text({ fontType: 0 })])
    scene.detail.tracks = [
        { x1: 100, y1: 100, x2: 200, y2: 100, width: 10, layerId: 1 }
    ]
    const looks = []
    const colors = new Set()
    const collect = (object) => {
        if (!object.isMesh) return
        const { roughness, metalness } = object.material
        colors.add(object.material.color.getHex())
        looks.push([object.name, roughness, metalness])
    }
    PcbScene3dCopperDetailGroupBuilder.build(THREE, scene, 30.05, (x, y) => ({
        x: x - 500,
        y: y - 300
    })).traverse(collect)
    PcbScene3dCopperOutlineTextFactory.buildGroup(THREE, scene).traverse(
        collect
    )

    assert.deepEqual(looks, [
        ['mask-covered-copper-tracks', 0.56, 0],
        ['mask-covered-copper-text', 0.56, 0],
        ['copper-outline-text', 0.56, 0]
    ])
    assert.equal(colors.size, 1)
})

test('covered stroke texts lie above the board, however thick it is', () => {
    for (const thicknessMil of [31.5, 39.37, 60, 62, 62.99, 63, 78.74]) {
        const scene = sceneOf([
            text({ fontType: 0 }),
            text({ fontType: 0, side: 'bottom' })
        ])
        scene.board.thicknessMil = thicknessMil
        const group = PcbScene3dCopperDetailGroupBuilder.build(
            THREE,
            scene,
            thicknessMil / 2 + 0.05,
            (x, y) => ({ x: x - 500, y: y - 300 })
        )
        group.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(group)
        assert.ok(box.max.z > thicknessMil / 2, 'top of ' + thicknessMil)
        assert.ok(box.min.z < -thicknessMil / 2, 'bottom of ' + thicknessMil)
        group.traverse((object) => {
            if (!object.isMesh) return
            const { min, max } = new THREE.Box3().setFromObject(object)
            assert.ok(
                Math.min(Math.abs(min.z), Math.abs(max.z)) > thicknessMil / 2,
                'height at ' + thicknessMil
            )
        })
    }
})

test('stroke texts stand with their feet on their first baseline', () => {
    const height = 60
    const { strokes } = PcbScene3dCopperTextFactory.strokeLines(
        text({ fontType: 0, value: 'H', sizeX: height, sizeY: height })
    )
    const rows = strokes.flat().map(({ y }) => y)

    assert.ok(Math.abs(Math.max(...rows) - text({}).y) < 0.001)
    assert.ok(Math.abs(Math.min(...rows) - (text({}).y - height)) < 0.001)
})
