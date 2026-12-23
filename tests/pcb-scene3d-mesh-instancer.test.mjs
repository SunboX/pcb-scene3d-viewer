import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dMeshInstancer } from '../src/PcbScene3dMeshInstancer.mjs'
import { PcbScene3dStaticMeshes } from '../src/PcbScene3dStaticMeshes.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'

const { material, meshes } = MeshFixtures

/**
 * Lists where a view shows a geometry, no matter how its meshes are divided.
 * @param {any} root Node.
 * @returns {string[]} Geometry, material, and place of each copy.
 */
function drawnPlaces(root) {
    root.updateMatrixWorld(true)
    return meshes(root)
        .flatMap((mesh) => {
            const places = mesh.isInstancedMesh
                ? Array.from({ length: mesh.count }, (_, index) => {
                      const place = new THREE.Matrix4()
                      mesh.getMatrixAt(index, place)
                      return place.premultiply(mesh.matrixWorld)
                  })
                : [mesh.matrixWorld]
            return places.map((place) =>
                [
                    mesh.geometry.id,
                    mesh.material.id,
                    ...place.elements.map((value) => Math.round(value * 100))
                ].join(' ')
            )
        })
        .sort()
}

/**
 * Builds pads of equal shape, each in a group of its own that is turned.
 * @param {number} count Number of pads.
 * @param {any} [geometry] Shape.
 * @param {any} [surface] Material.
 * @returns {any[]}
 */
function createPads(
    count,
    geometry = new THREE.BoxGeometry(6, 4, 1),
    surface = material(0xcc9933)
) {
    return Array.from({ length: count }, (_, index) => {
        const pad = new THREE.Mesh(geometry, surface)
        const group = new THREE.Group().add(pad)
        pad.name = 'pad'
        pad.position.set(1, 2, 3)
        group.position.set((index % 40) * 10, Math.floor(index / 40) * 10, 0)
        group.rotation.z = (index * Math.PI) / 2
        return group
    })
}

test('equal meshes become instances in the same places', () => {
    const root = new THREE.Group().add(
        ...createPads(30),
        ...createPads(20),
        ...createPads(1)
    )
    root.position.set(5, 6, 7)
    const before = drawnPlaces(root)
    assert.equal(PcbScene3dMeshInstancer.combine(THREE, root), root)
    assert.deepEqual(drawnPlaces(root), before)
    assert.deepEqual(
        root.children.map((node) => node.count ?? 0),
        [0, 30, 20]
    )
    assert.ok(root.children[1].isInstancedMesh)
    assert.equal(root.children[1].name, 'pad')
    // The single pad keeps its group.
    assert.equal(root.children[0].children.length, 1)
})

test('many equal meshes are divided into parts that lie close together', () => {
    const root = new THREE.Group().add(...createPads(1500))
    const before = drawnPlaces(root)
    PcbScene3dMeshInstancer.combine(THREE, root)
    assert.deepEqual(drawnPlaces(root), before)
    assert.equal(root.children.length, 8)
    for (const part of root.children) {
        assert.ok(part.count > 150 && part.count <= 256)
        part.computeBoundingBox()
        const size = part.boundingBox.getSize(new THREE.Vector3())
        assert.ok(size.x < 230 && size.y < 220, size.toArray().join(' '))
    }
})

test('meshes with different traits are not drawn together', () => {
    const [geometry, surface] = [new THREE.BoxGeometry(), material(0xcc9933)]
    const pairs = [
        {},
        { name: 'via' },
        { renderOrder: 2 },
        { castShadow: true },
        { material: material(0xcc9933) },
        { geometry: new THREE.BoxGeometry() }
    ]
    const root = new THREE.Group().add(
        ...[...pairs, ...pairs].map((traits) =>
            Object.assign(new THREE.Mesh(geometry, surface), traits)
        )
    )
    PcbScene3dMeshInstancer.combine(THREE, root)
    assert.deepEqual(
        root.children.map(({ count }) => count),
        pairs.map(() => 2)
    )
    root.children.forEach((mesh, index) => {
        for (const [name, value] of Object.entries(pairs[index])) {
            assert.equal(mesh[name], value)
        }
    })
})

test('meshes that are special in any way stay as they are', () => {
    const geometry = new THREE.BoxGeometry()
    const surface = material(0xffffff)
    const change = (mesh, properties) => Object.assign(mesh, properties)
    const create = () => {
        const mirrored = new THREE.Mesh(geometry, surface)
        mirrored.scale.y = -1
        const moving = new THREE.Group().add(new THREE.Mesh(geometry, surface))
        moving.userData.scene3dViewCompensation = true
        const partial = geometry.clone().setDrawRange(0, 6)
        const glass = material(0xffffff, { transparent: true })
        return [
            mirrored,
            moving,
            new THREE.Mesh(partial, surface),
            new THREE.Mesh(geometry, glass),
            new THREE.Mesh(geometry, Array(6).fill(surface)),
            change(new THREE.Mesh(geometry, surface), { visible: false }),
            new THREE.Mesh(geometry, surface).add(new THREE.Object3D()),
            new THREE.InstancedMesh(geometry, surface, 2)
        ]
    }
    const nodes = [...create(), ...create()]
    const root = new THREE.Group().add(...nodes)
    PcbScene3dMeshInstancer.combine(THREE, root)
    assert.deepEqual(root.children, nodes)
})

test('groups without any content are removed', () => {
    const line = new THREE.LineSegments(new THREE.BufferGeometry())
    const root = new THREE.Group().add(
        new THREE.Group().add(new THREE.Group(), new THREE.Group()),
        new THREE.Group().add(line),
        ...createPads(4)
    )
    PcbScene3dMeshInstancer.combine(THREE, root)
    assert.deepEqual(
        root.children.map(({ type }) => type),
        ['Group', 'Mesh']
    )
    assert.equal(root.children[0].children[0], line)
})

test('nothing changes without support for instances', () => {
    const pads = createPads(4)
    const root = new THREE.Group().add(...pads)
    assert.equal(PcbScene3dMeshInstancer.combine({}, root), root)
    assert.deepEqual(root.children, pads)
})

test('static meshes know their place in the coordinates of the root', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material(0xffffff))
    mesh.position.set(1, 0, 0)
    const inner = new THREE.Group().add(mesh)
    inner.position.set(10, 0, 0)
    inner.rotation.z = Math.PI / 2
    const fixed = new THREE.Mesh(mesh.geometry, mesh.material)
    fixed.matrixAutoUpdate = false
    fixed.matrix.makeTranslation(3, 4, 5)
    const root = new THREE.Group().add(inner, fixed)
    root.position.set(100, 100, 100)
    const [first, second] = PcbScene3dStaticMeshes.collect(THREE, root)
    const place = ({ matrix }) =>
        new THREE.Vector3()
            .setFromMatrixPosition(matrix)
            .toArray()
            .map((value) => Math.round(value * 1e6) / 1e6)
    assert.deepEqual([first.mesh, second.mesh], [mesh, fixed])
    assert.deepEqual(place(first), [10, 1, 0])
    assert.deepEqual(place(second), [3, 4, 5])
    assert.ok(first.isPlain && second.isPlain)

    inner.userData.scene3dViewCompensation = true
    const [moving] = PcbScene3dStaticMeshes.collect(THREE, root)
    assert.deepEqual(moving, { mesh, matrix: null, isPlain: false })
})
