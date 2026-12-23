import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dTriangleBlocks } from '../src/PcbScene3dTriangleBlocks.mjs'
import { PolygonFixtures } from './helpers/PolygonFixtures.mjs'

/**
 * Builds a turned and scaled mesh of made-up small triangles.
 * @param {{ isIndexed?: boolean, groupCount?: number }} [options] Whether the triangles have indexes, and the number of materials.
 * @returns {any}
 */
function createMesh({ isIndexed = false, groupCount = 0 } = {}) {
    const random = PolygonFixtures.random(5)
    const triangleCount = 6000
    const positions = []
    for (let index = 0; index < triangleCount; index += 1) {
        const place = [index % 100, Math.floor(index / 100), 0]
        for (let corner = 0; corner < 3; corner += 1) {
            positions.push(...place.map((value) => value + random() * 5))
        }
    }
    const geometry = new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute(positions, 3)
    )
    if (isIndexed) {
        geometry.setIndex(
            Array.from({ length: triangleCount * 3 }, (_, index) => index)
        )
    }
    for (let index = 0; index < groupCount; index += 1) {
        const count = (triangleCount * 3) / groupCount
        geometry.addGroup(index * count, count, index)
    }
    const materials = Array.from(
        { length: Math.max(groupCount, 1) },
        () => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    )
    const mesh = new THREE.Mesh(geometry, groupCount ? materials : materials[0])
    mesh.position.set(3, -4, 5)
    mesh.rotation.set(0.3, 0.2, 0.1)
    mesh.scale.set(2, 1, -0.5)
    mesh.updateMatrixWorld()
    return mesh
}

/**
 * Lists what rays from many places hit.
 * @param {any} root Node.
 * @returns {object[][]} Hits per ray, the nearest first.
 */
function castRays(root) {
    const random = PolygonFixtures.random(9)
    return Array.from({ length: 60 }, (_, index) => {
        const target = new THREE.Vector3(
            random() * 100,
            random() * 60,
            random()
        ).applyMatrix4(root.matrixWorld)
        const origin = new THREE.Vector3(random() * 200, random() * 60, 300)
        const direction = target.sub(origin).normalize()
        // Some rays run along an axis.
        if (index % 5 === 0) direction.set(0, 0, -1)
        return new THREE.Raycaster(origin, direction)
            .intersectObject(root, true)
            .map(({ distance, faceIndex, face, object }) => ({
                distance,
                faceIndex,
                materialIndex: face.materialIndex,
                object
            }))
    })
}

test('rays hit the same triangles of meshes with blocks', () => {
    for (const options of [
        {},
        { isIndexed: true },
        { groupCount: 5 },
        { isIndexed: true, groupCount: 5 }
    ]) {
        const mesh = createMesh(options)
        const expected = castRays(mesh)
        const { raycast } = mesh
        PcbScene3dTriangleBlocks.attach(new THREE.Group().add(mesh))
        assert.notEqual(mesh.raycast, raycast)
        assert.deepEqual(castRays(mesh), expected)
        assert.ok(expected.flat().length > 30, String(expected.flat().length))
        assert.deepEqual(mesh.geometry.drawRange, {
            start: 0,
            count: Infinity
        })
    }
})

test('rays only look at few triangles of a mesh with blocks', () => {
    const mesh = createMesh()
    let cornerCount = 0
    mesh.raycast = function (raycaster, hits) {
        cornerCount += this.geometry.drawRange.count
        THREE.Mesh.prototype.raycast.call(this, raycaster, hits)
    }
    PcbScene3dTriangleBlocks.attach(mesh)
    castRays(mesh)
    const average = cornerCount / 3 / 60
    assert.ok(average > 0 && average < 1000, average + ' triangles per ray')
})

test('blocks stay with the geometry that copies of a model share', () => {
    const mesh = createMesh()
    const copy = new THREE.Mesh(mesh.geometry, mesh.material)
    copy.position.set(0, 0, 50)
    copy.updateMatrixWorld()
    const root = new THREE.Group().add(mesh, copy)
    const expected = castRays(root)
    PcbScene3dTriangleBlocks.attach(root)
    assert.deepEqual(castRays(root), expected)
})

test('small meshes and those without fixed triangles stay as they are', () => {
    const { geometry, material } = createMesh()
    const small = new THREE.Mesh(new THREE.BoxGeometry(), material)
    const instances = new THREE.InstancedMesh(geometry, material, 3)
    const skinned = new THREE.SkinnedMesh(geometry, material)
    const partial = createMesh()
    partial.geometry.setDrawRange(0, 30)
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial())
    const nodes = [small, instances, skinned, partial, line]
    PcbScene3dTriangleBlocks.attach(new THREE.Group().add(...nodes))
    for (const node of nodes) {
        assert.equal(Object.hasOwn(node, 'raycast'), false)
    }
    assert.doesNotThrow(() => {
        PcbScene3dTriangleBlocks.attach(null)
        PcbScene3dTriangleBlocks.attach({ children: [] })
    })
})
