import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dInkFill } from '../src/PcbScene3dInkFill.mjs'

/** Intersect the actual printed surface at the supplied board coordinates. */
function height(mesh, x, y) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(x, y, 10),
        new THREE.Vector3(0, 0, -1)
    )
    return ray.intersectObject(mesh)[0]?.point.z
}

/** Sum the projected area and ensure the surface remains front-facing. */
function area(geometry) {
    const {
        index,
        attributes: { position }
    } = geometry
    const points = [
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3()
    ]
    let total = 0
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        points.forEach((p, k) =>
            p.fromBufferAttribute(position, index ? index.getX(i + k) : i + k)
        )
        const [a, b, c] = points
        const signed = b.sub(a).cross(c.sub(a)).z
        assert.ok(signed > 0)
        total += signed / 2
    }
    return total
}

test('solid ink rolls up from the authored outline to a smooth raised center', () => {
    for (const scale of [1, 1000]) {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(28 * scale, 16 * scale)
        )
        mesh.position.z = 3
        mesh.updateMatrixWorld()
        PcbScene3dInkFill.apply(THREE, mesh)
        const x = 14 * scale
        const rim = height(mesh, x, 1),
            shoulder = height(mesh, x - 0.45, 1),
            top = height(mesh, 0, 1)
        assert.ok(rim > 3 && rim < 3.2)
        assert.ok(rim < shoulder && shoulder < top)
        assert.ok(top > 3.6 && top < 3.9)
        assert.equal(height(mesh, x + 0.001, 1), undefined)
        assert.ok(mesh.geometry.index.count < 150)
        assert.ok(Math.abs(area(mesh.geometry) - 28 * 16 * scale ** 2) < 1e-5)
        const normal = mesh.geometry.attributes.normal
        let min = 1
        for (let i = 0; i < normal.count; i++) {
            const n = new THREE.Vector3().fromBufferAttribute(normal, i)
            assert.ok(Math.abs(n.length() - 1) < 1e-6 && n.z > 0)
            min = Math.min(min, n.z)
        }
        assert.ok(min < 0.9)
    }
})

test('inset shoulders beside a hole and a concave notch leave both openings empty', () => {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    for (const [x, y] of [
        [40, 0],
        [40, 32],
        [30, 32],
        [30, 19],
        [24, 19],
        [24, 32],
        [0, 32]
    ])
        shape.lineTo(x, y)
    const hole = new THREE.Path()
    hole.moveTo(7, 7)
    hole.lineTo(7, 17)
    hole.lineTo(17, 17)
    hole.lineTo(17, 7)
    shape.holes.push(hole)
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape).toNonIndexed())
    PcbScene3dInkFill.apply(THREE, mesh)
    assert.ok(Math.abs(area(mesh.geometry) - (40 * 32 - 6 * 13 - 100)) < 1e-4)
    for (const [x, y] of [
        [12, 12],
        [7.001, 16],
        [29.999, 23],
        [27, 19.001]
    ])
        assert.equal(height(mesh, x, y), undefined)
    assert.ok(height(mesh, 5, 12) > height(mesh, 6.8, 12))
    assert.ok(height(mesh, 32.5, 26) > height(mesh, 30.2, 26))
})

test('an acute thin fill never inverts its triangles', () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(250, 0.7))
    PcbScene3dInkFill.apply(THREE, mesh)
    assert.ok(Math.abs(area(mesh.geometry) - 175) < 1e-4)
    assert.ok(height(mesh, 0, 0) > height(mesh, 0, 0.34))
})

test('a clipped T-junction retains its projected geometry and receives a thin ink film', () => {
    const raw = [0, 0, 0, 4, 0, 0, 0, 4, 0, 4, 0, 0, 4, 4, 0, 2, 2, 0]
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(raw, 3))
    g.computeVertexNormals()
    const mesh = new THREE.Mesh(g)
    PcbScene3dInkFill.apply(THREE, mesh)
    assert.equal(area(mesh.geometry), 12)
    assert.ok(height(mesh, 1, 1) > 0)
    assert.equal(height(mesh, 1, 3.8), undefined)
})
