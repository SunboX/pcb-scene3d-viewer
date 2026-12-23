import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dMeshMerger } from '../src/PcbScene3dMeshMerger.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

const { material, meshes, plate, seenFromAbove } = MeshFixtures

/**
 * Builds a mesh.
 * @param {any} geometry Geometry.
 * @param {any} surface Material or a list of materials.
 * @param {object} [properties] More properties of the mesh.
 * @returns {any}
 */
function mesh(geometry, surface, properties = {}) {
    return Object.assign(new THREE.Mesh(geometry, surface), properties)
}

/**
 * Builds a mesh that follows a bone.
 * @param {any} geometry Geometry.
 * @returns {any}
 */
function skinnedMesh(geometry) {
    const { count } = geometry.attributes.position
    const skin = geometry.clone()
    skin.setAttribute(
        'skinIndex',
        new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4)
    )
    skin.setAttribute(
        'skinWeight',
        new THREE.Float32BufferAttribute(new Float32Array(count * 4).fill(1), 4)
    )
    const node = new THREE.SkinnedMesh(skin, material(0xffffff))
    node.bind(new THREE.Skeleton([new THREE.Bone()]))
    return node
}

/**
 * Builds a group of flat plates and boxes. Many of them lie at the same height
 * and cover each other.
 * @param {() => number} random Generator of numbers.
 * @returns {any}
 */
function createRandomGroup(random) {
    const pick = (list) => list[Math.floor(random() * list.length)]
    const createMaterial = (options = {}) =>
        material(pick([0xff0000, 0x00ff00, 0x0000ff, 0x777777]), {
            roughness: pick([0.4, 0.4, 0.9]),
            transparent: random() < 0.05,
            ...options
        })
    const shared = createMaterial()
    const createSurface = () =>
        random() < 0.2
            ? shared
            : createMaterial({ vertexColors: random() < 0.1 })
    const createGeometry = (isBox) => {
        const place = () => Math.floor(random() * 16)
        const size = () => 1 + Math.floor(random() * 6)
        const geometry = isBox
            ? new THREE.BoxGeometry(5, 3, 1).translate(8, 8, 0.5)
            : plate(place(), place(), size(), size(), pick([0, 0, 0, 1]))
        const { count } = geometry.attributes.position
        geometry.setAttribute(
            'color',
            new THREE.Float32BufferAttribute(Array(count * 3).fill(0.5), 3)
        )
        return random() < 0.2 ? geometry.toNonIndexed() : geometry
    }
    const createNode = () => {
        const kind = random()
        if (kind < 0.15) {
            const surfaces = Array.from({ length: 6 }, createSurface)
            return mesh(createGeometry(true), surfaces)
        }
        if (kind > 0.25) return mesh(createGeometry(false), createSurface())

        const node = new THREE.InstancedMesh(
            createGeometry(false),
            createSurface(),
            2
        )
        node.setMatrixAt(0, new THREE.Matrix4())
        node.setMatrixAt(1, new THREE.Matrix4().makeTranslation(4, 3, 0))
        return node
    }
    const root = new THREE.Group()
    for (let index = 0; index < 24; index += 1) {
        const node = createNode()
        node.renderOrder = pick([0, 0, 0, 1])
        node.visible = random() > 0.05
        node.position.x = pick([0, 0, 2])
        if (random() < 0.05) {
            node.scale.x = -1
            node.position.x = 24
        }
        if (random() < 0.05) node.userData.scene3dViewCompensation = true
        root.add(random() < 0.3 ? new THREE.Group().add(node) : node)
    }
    return root
}

/**
 * Lists the places in the middle of the cells of a raster.
 * @param {number} count Number of columns and rows, one wide each.
 * @returns {{ x: number, y: number }[]}
 */
function rasterPoints(count) {
    return Array.from({ length: count * count }, (_, index) => ({
        x: (index % count) + 0.41,
        y: Math.floor(index / count) + 0.37
    }))
}

test('meshes that look the same are drawn at once', () => {
    const inner = new THREE.Group()
    inner.position.set(10, 0, 2)
    inner.rotation.set(0.4, 0.2, Math.PI / 3)
    inner.scale.set(1, 2, 3)
    const first = mesh(new THREE.BoxGeometry(4, 2, 6), material(0x112233), {
        name: 'body',
        renderOrder: 3,
        castShadow: true
    })
    first.position.set(1, 2, 3)
    first.rotation.x = 0.5
    const second = mesh(new THREE.SphereGeometry(3), material(0x112233), {
        renderOrder: 3,
        castShadow: true
    })
    inner.add(first)
    const root = new THREE.Group().add(inner, second)
    root.position.set(100, 100, 100)
    root.updateMatrixWorld(true)
    const toRoot = root.matrixWorld.clone().invert()
    const expected = [first, second].map(({ geometry, matrixWorld }) =>
        geometry
            .clone()
            .applyMatrix4(
                new THREE.Matrix4().multiplyMatrices(toRoot, matrixWorld)
            )
    )

    assert.equal(PcbScene3dMeshMerger.merge(THREE, root), root)
    assert.equal(root.children.length, 1)
    const [joined] = root.children
    assert.equal(joined.name, 'body')
    assert.equal(joined.renderOrder, 3)
    assert.equal(joined.castShadow, true)
    assert.equal(joined.material, first.material)
    assert.equal(joined.material.vertexColors, false)
    assert.deepEqual(Object.keys(joined.geometry.attributes), [
        'position',
        'normal'
    ])
    for (const name of ['position', 'normal']) {
        const values = expected.flatMap((geometry) => [
            ...geometry.attributes[name].array
        ])
        joined.geometry.attributes[name].array.forEach((value, index) =>
            assert.ok(Math.abs(value - values[index]) < 1e-3)
        )
    }
    const [one, other] = expected.map(({ index }) => [...index.array])
    const offset = expected[0].attributes.position.count
    assert.deepEqual(
        [...joined.geometry.index.array],
        [...one, ...other.map((vertex) => vertex + offset)]
    )
})

test('meshes of different colors share a material and keep their colors', () => {
    const [red, green] = [material(0xff0000), material(0x336699)]
    const shaded = plate(20, 0, 9, 9).setAttribute(
        'color',
        new THREE.Float32BufferAttribute(Array(12).fill(0.5), 3)
    )
    const root = new THREE.Group().add(
        mesh(plate(0, 0, 9, 9), red),
        mesh(plate(10, 0, 9, 9), green)
    )
    const shades = new THREE.Group().add(
        mesh(shaded, material(0xffffff, { vertexColors: true })),
        mesh(
            shaded.clone().translate(10, 0, 0),
            material(0x808080, { vertexColors: true })
        )
    )
    const points = [5, 15, 25, 35].map((x) => ({ x, y: 5 }))
    const before = [root, shades].map((group) => seenFromAbove(group, points))
    PcbScene3dMeshMerger.merge(THREE, root)
    PcbScene3dMeshMerger.merge(THREE, shades)

    assert.equal(root.children.length, 1)
    assert.equal(root.children[0].material, red)
    assert.equal(red.vertexColors, true)
    assert.equal(red.color.getHex(), 0xffffff)
    assert.equal(shades.children.length, 1)
    assert.deepEqual(
        [root, shades].map((group) => seenFromAbove(group, points)),
        before
    )
    assert.equal(new Set(before.flat()).size, 5)
})

test('a view of joined meshes is the same as before', () => {
    let countBefore = 0
    let countAfter = 0
    for (let seed = 1; seed <= 80; seed += 1) {
        const random = PolygonFixtures.random(seed)
        const root = createRandomGroup(random)
        const points = rasterPoints(24)
        const before = seenFromAbove(root, points)
        countBefore += meshes(root).length
        PcbScene3dMeshMerger.merge(THREE, root)
        countAfter += meshes(root).length
        assert.deepEqual(seenFromAbove(root, points), before, 'view ' + seed)
    }
    assert.ok(countAfter < countBefore * 0.9, countBefore + ' ' + countAfter)
})

test('surfaces in the same place are still seen in their order', () => {
    // The second look lies over the first one and below the third plate.
    const root = new THREE.Group().add(
        mesh(plate(0, 0, 10, 10), material(0xff0000)),
        mesh(plate(0, 0, 10, 10), material(0x00ff00, { roughness: 0.2 })),
        mesh(plate(0, 0, 5, 10), material(0x0000ff)),
        mesh(plate(20, 0, 5, 10), material(0x0000ff))
    )
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.equal(meshes(root).length, 3)
    assert.deepEqual(
        seenFromAbove(
            root,
            [2, 7, 22].map((x) => ({ x, y: 3 }))
        ),
        ['0000ff', '00ff00', '0000ff']
    )
})

test('only materials that ask for them get the colors of the vertices', () => {
    const box = new THREE.BoxGeometry(4, 4, 4)
    box.setAttribute(
        'color',
        new THREE.Float32BufferAttribute(Array(72).fill(0.5), 3)
    )
    const create = (x, color) => {
        const plain = material(color)
        const shaded = material(color, { vertexColors: true })
        const node = mesh(box, [shaded, shaded, shaded, shaded, plain, shaded])
        node.position.x = x
        return node
    }
    const root = new THREE.Group().add(create(2, 0xff0000), create(12, 0xffff))
    const points = [2, 12].map((x) => ({ x: x + 0.3, y: 0.7 }))
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.equal(root.children.length, 2)
    assert.deepEqual(seenFromAbove(root, points), ['ff0000', '00ffff'])
})

test('meshes that move with the view keep their place in the order', () => {
    const plates = [
        mesh(plate(20, 0, 10, 10), material(0xff0000)),
        mesh(plate(0, 0, 10, 10), material(0x00ff00)),
        mesh(plate(0, 0, 10, 10), material(0x0000ff))
    ]
    plates[1].userData.scene3dViewCompensation = true
    const root = new THREE.Group().add(...plates)
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.deepEqual(root.children, plates)
    assert.deepEqual(seenFromAbove(root, [{ x: 5, y: 4 }]), ['0000ff'])
})

test('lines and points keep their place between the meshes', () => {
    const nodesOf = (createNode) => [
        mesh(plate(20, 0, 10, 10), material(0xff0000)),
        createNode(plate(2, 2, 6, 6)),
        mesh(plate(0, 0, 10, 10), material(0x0000ff))
    ]
    const createLine = (geometry) =>
        new THREE.Line(geometry, new THREE.LineBasicMaterial())
    const createPoints = (geometry) =>
        new THREE.Points(geometry, new THREE.PointsMaterial())

    for (const createNode of [createLine, createPoints]) {
        // The blue plate hides them, but only while it is drawn after them.
        const nodes = nodesOf(createNode)
        const root = new THREE.Group().add(...nodes)
        PcbScene3dMeshMerger.merge(THREE, root)
        assert.deepEqual(root.children, nodes)
    }

    const nodes = nodesOf(createLine)
    nodes[1].position.x = 100
    const root = new THREE.Group().add(...nodes)
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.equal(root.children.length, 2)
    assert.equal(root.children[0], nodes[1])
})

test('a material keeps its colors when several meshes need it', () => {
    const shared = material(0xff0000)
    const between = () =>
        mesh(plate(0, 0, 10, 10), material(0x00ff00, { roughness: 0.2 }))
    const last = mesh(plate(0, 0, 5, 5), shared)
    // The last plate has the material of the first one, but is drawn later.
    last.renderOrder = 2
    const root = new THREE.Group().add(
        mesh(plate(0, 0, 10, 10), shared),
        mesh(plate(20, 0, 10, 10), material(0x0000ff)),
        Object.assign(between(), { renderOrder: 1 }),
        last
    )
    const points = [
        { x: 2, y: 2 },
        { x: 7, y: 7 },
        { x: 25, y: 5 }
    ]
    const before = seenFromAbove(root, points)
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.deepEqual(seenFromAbove(root, points), before)
    assert.deepEqual(before, ['ff0000', '00ff00', '0000ff'])

    // A mirrored plate cannot be joined and still needs the red material.
    const other = material(0xff0000)
    const mirrored = mesh(plate(-50, 0, 10, 10), other)
    mirrored.scale.x = -1
    const group = new THREE.Group().add(
        mesh(plate(0, 0, 10, 10), other),
        mesh(plate(20, 0, 10, 10), material(0x0000ff)),
        mirrored
    )
    PcbScene3dMeshMerger.merge(THREE, group)
    assert.deepEqual(
        seenFromAbove(
            group,
            [5, 25, 45].map((x) => ({ x, y: 5 }))
        ),
        ['ff0000', '0000ff', 'ff0000']
    )
})

test('meshes that need more than their place stay on their own', () => {
    const geometry = plate(0, 0, 5, 5)
    const texture = new THREE.Texture()
    const special = [
        material(0xffffff, { map: texture }),
        material(0xffffff, { transparent: true, opacity: 0.5 }),
        new THREE.MeshPhysicalMaterial({ transmission: 0.5 }),
        new THREE.ShaderMaterial(),
        Object.assign(material(0xffffff), { onBeforeCompile: () => {} })
    ].flatMap((surface) => [mesh(geometry, surface), mesh(geometry, surface)])
    const mirrored = mesh(geometry, material(0xffffff))
    mirrored.scale.x = -1
    const moving = mesh(geometry, material(0xffffff))
    moving.userData.scene3dViewCompensation = 'text'
    const partial = mesh(geometry.clone(), material(0xffffff))
    partial.geometry.setDrawRange(0, 3)
    const parent = mesh(geometry, material(0xffffff))
    parent.add(new THREE.LineSegments(geometry))
    const hidden = mesh(geometry, material(0xffffff), { visible: false })
    const empty = mesh(new THREE.BufferGeometry(), material(0xffffff))
    const alone = [
        ...special,
        mirrored,
        moving,
        partial,
        parent,
        hidden,
        empty,
        new THREE.InstancedMesh(geometry, material(0xffffff), 2),
        skinnedMesh(geometry)
    ]
    const root = new THREE.Group().add(
        ...alone,
        mesh(geometry, material(0xffffff)),
        mesh(geometry, material(0xffffff))
    )
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.deepEqual(root.children.slice(0, alone.length), alone)
    assert.equal(root.children.length, alone.length + 1)
})

test('meshes with several materials are split into what each of them needs', () => {
    const [red, green] = [material(0xff0000), material(0x00ff00)]
    const box = new THREE.BoxGeometry(10, 10, 10)
    const glass = material(0x0000ff, { transparent: true })
    const root = new THREE.Group().add(
        mesh(box, [red, red, green, green, red, red]),
        mesh(box.clone().translate(20, 0, 0), material(0x00ff00))
    )
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.equal(root.children.length, 1)
    const { index, attributes } = root.children[0].geometry
    assert.equal(index.count, 72)
    // Every side of the first box has four vertices of its own.
    assert.equal(attributes.position.count, 48)

    const partly = new THREE.Group().add(
        mesh(box, [red, red, green, green, red, glass])
    )
    const [original] = partly.children
    PcbScene3dMeshMerger.merge(THREE, partly)
    assert.deepEqual(partly.children, [original])
})

test('joined meshes stay below a size that can be skipped off screen', () => {
    const geometry = new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(120000 * 3), 3)
    )
    const surface = new THREE.MeshBasicMaterial()
    const root = new THREE.Group().add(
        ...Array.from({ length: 5 }, () => mesh(geometry, surface))
    )
    PcbScene3dMeshMerger.merge(THREE, root)
    assert.deepEqual(
        root.children
            .map((node) => node.geometry.attributes.position.count)
            .sort(),
        [120000, 240000, 240000]
    )
})

test('copies of a group share their joined geometries', () => {
    const geometry = new THREE.BoxGeometry(5, 5, 5)
    const create = (x, color) => {
        const part = mesh(geometry, material(color))
        part.position.x = x
        return new THREE.Group().add(mesh(geometry, material(0xff0000)), part)
    }
    const geometries = new Map()
    const joined = [
        create(9, 0x00ff00),
        create(9, 0x00ff00),
        create(9, 0x0000ff),
        create(8, 0x00ff00)
    ].map((group) => {
        PcbScene3dMeshMerger.merge(THREE, group, geometries)
        return group.children[0]
    })
    assert.equal(joined[0].geometry, joined[1].geometry)
    assert.notEqual(joined[0].material, joined[1].material)
    assert.notEqual(joined[0].geometry, joined[2].geometry)
    assert.notEqual(joined[0].geometry, joined[3].geometry)
    assert.equal(geometries.size, 3)
})
