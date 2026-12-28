import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dMaterialFinish } from '../src/PcbScene3dMaterialFinish.mjs'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'

const PALE_GOLD = 0xdbbc7e
const SILVER = 0xd2d1c7
const BLACK = 0x262525
const PLACES = [-150, -50, 50, 150]

/**
 * Collects the triangles of boxes. Every face has corners of its own, as in CAD models.
 * @param {number[][]} boxes Center and size of each box in mils.
 * @returns {number[]}
 */
function triangles(boxes) {
    return boxes.flatMap(([x, y, z, width, depth, height]) => [
        ...new THREE.BoxGeometry(width, depth, height)
            .translate(x, y, z)
            .toNonIndexed()
            .getAttribute('position').array
    ])
}

/**
 * Places a model whose pins stand in the plated holes of a board.
 * @param {{ color: number, boxes: number[][] }[]} parts Colored parts.
 * @param {{ single?: boolean, turn?: number, isPlated?: boolean, material?: object }} [options] Whether the parts are ranges of one mesh, the rotation of the placement in degrees, the kind of the holes, and further properties of the last material.
 * @returns {any[]} Materials of the parts after the contacts were found.
 */
function place(
    parts,
    { single = false, turn = 0, isPlated = true, material = {} } = {}
) {
    const angle = THREE.MathUtils.degToRad(turn)
    const contacts = new PcbScene3dModelContacts(THREE, {
        board: { thicknessMil: 60 },
        detail: {
            pads: PLACES.map((x) => ({
                x: x * Math.cos(angle),
                y: x * Math.sin(angle),
                sizeTopX: 66,
                sizeTopY: 66,
                sizeBottomX: 66,
                sizeBottomY: 66,
                shapeTop: 1,
                shapeBottom: 1,
                holeDiameter: 40,
                isPlated
            }))
        }
    })
    const root = new THREE.Group()
    root.rotation.z = angle
    new THREE.Group().add(root)
    const materials = parts.map(
        ({ color }, index) =>
            new THREE.MeshStandardMaterial({
                color,
                ...PcbScene3dMaterialFinish.bodyProperties(color),
                ...(index === parts.length - 1 ? material : {})
            })
    )
    const shapes = parts.map(({ boxes }) => triangles(boxes))
    const build = (positions) =>
        new THREE.BufferGeometry().setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
    let meshes
    if (single) {
        const geometry = build(shapes.flat())
        let start = 0
        shapes.forEach((shape, index) => {
            geometry.addGroup(start, shape.length / 3, index)
            start += shape.length / 3
        })
        meshes = [new THREE.Mesh(geometry, materials)]
    } else {
        meshes = shapes.map(
            (shape, index) => new THREE.Mesh(build(shape), materials[index])
        )
    }
    root.add(...meshes)
    contacts.apply({ mountSide: 'top' }, root)
    return meshes.flatMap((mesh) => mesh.material)
}

/** Sections in the holes, the only parts of the pins that meet the board. */
const SECTIONS = {
    color: PALE_GOLD,
    boxes: PLACES.map((x) => [x, 0, -15, 25, 25, 120])
}
/** Shafts above the board and tips below it, drawn as one part. */
const SHAFTS = {
    color: PALE_GOLD,
    boxes: PLACES.flatMap((x) => [
        [x, 0, 195, 25, 25, 300],
        [x, 0, -80, 20, 20, 10]
    ])
}
const HOUSING = { color: BLACK, boxes: [[0, 0, 90, 400, 100, 100]] }

for (const single of [false, true]) {
    const kind = single ? 'ranges of one mesh' : 'separate meshes'
    test(`Pins in several parts are gold over their whole length as ${kind}`, () => {
        for (const turn of [0, 45]) {
            const [sections, housing, shafts] = place(
                [SECTIONS, HOUSING, SHAFTS],
                { single, turn }
            )
            assert.ok(PcbScene3dMaterialFinish.isGilded(sections))
            assert.ok(PcbScene3dMaterialFinish.isGilded(shafts), `${turn}`)
            assert.equal(shafts.color.getHex(), PALE_GOLD)
            assert.equal(housing.metalness, 0)
        }
    })
}

test('A housing in the color of its pins stays plastic, also beside shafts in the same part', () => {
    const beige = { ...HOUSING, color: PALE_GOLD }
    const mixed = {
        color: PALE_GOLD,
        boxes: [...SHAFTS.boxes, ...HOUSING.boxes]
    }
    for (const body of [beige, mixed]) {
        const [sections, housing] = place([SECTIONS, body])
        assert.ok(PcbScene3dMaterialFinish.isGilded(sections))
        assert.equal(housing.metalness, 0)
    }
})

test('Slender parts in another tone or without a gold contact stay plastic', () => {
    const [, other] = place([SECTIONS, { ...SHAFTS, color: 0xdbbc70 }])
    assert.equal(other.metalness, 0)
    const pegs = place([SECTIONS, HOUSING, SHAFTS], { isPlated: false })
    assert.deepEqual(
        pegs.map((material) => material.metalness),
        [0, 0, 0]
    )
})

test('Silver pins in several parts are tinned, a shield in their color is not', () => {
    const silver = (part) => ({ ...part, color: SILVER })
    const inferred = PcbScene3dMaterialFinish.modelProperties(
        new THREE.Color(SILVER).convertLinearToSRGB().toArray()
    )
    for (const single of [false, true]) {
        const [sections, housing, shafts] = place(
            [silver(SECTIONS), HOUSING, silver(SHAFTS)],
            { single, material: inferred }
        )
        assert.ok(PcbScene3dMaterialFinish.isTinned(sections))
        assert.ok(PcbScene3dMaterialFinish.isTinned(shafts))
        assert.equal(shafts.color.getHex(), SILVER)
        assert.equal(housing.metalness, 0)
    }
    const [, shield] = place([silver(SECTIONS), silver(HOUSING)], {
        material: inferred
    })
    assert.equal(shield.roughness, inferred.roughness)
    assert.equal(shield.metalness, inferred.metalness)
})

test('Metal that the source describes itself keeps its finish', () => {
    const own = { roughness: 0.2, metalness: 0.9 }
    for (const color of [PALE_GOLD, SILVER]) {
        const [, shafts] = place(
            [
                { ...SECTIONS, color },
                { ...SHAFTS, color }
            ],
            { material: own }
        )
        assert.equal(shafts.roughness, own.roughness)
        assert.equal(shafts.metalness, own.metalness)
    }
})

test('Textures and reflectance maps of the source keep their own finish', () => {
    for (const key of ['map', 'metalnessMap', 'roughnessMap']) {
        const [, , shafts] = place([SECTIONS, HOUSING, SHAFTS], {
            material: { [key]: new THREE.Texture() }
        })
        assert.equal(shafts.metalness, 0, key)
    }
})
