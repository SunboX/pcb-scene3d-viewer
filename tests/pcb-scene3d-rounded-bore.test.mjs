import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dSurfaceStack } from '../src/PcbScene3dSurfaceStack.mjs'
import { PcbScene3dViaFactory } from '../src/PcbScene3dViaFactory.mjs'

const thickness = 63
const faceZ = thickness / 2 + PcbScene3dSurfaceStack.copper

/** Sample a radial cross-section just clear of the seam at angle zero. */
function probe(group, x, z, dx, dz) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(x, 0.01, z),
        new THREE.Vector3(dx, 0, dz)
    )
    const [hit] = ray.intersectObject(group)
    if (hit) hit.normal.transformDirection(hit.object.matrixWorld)
    return hit
}

/** Check both the physical curve and its shading as it joins the flat land. */
function checkRim(group, side, throat, outer) {
    /** Probe the visible side from above or below the board. */
    const surface = (x) => probe(group, x, side * 50, 0, -side)
    assert.equal(surface(0), undefined)
    assert.equal(surface(throat - 0.1), undefined)
    assert.equal(surface(outer + 0.1), undefined)
    const land = surface(outer - 0.1)
    assert.ok(Math.abs(land.point.z * side - faceZ) < 0.001)
    assert.ok(land.normal.z * side > 0.999)

    const arc = []
    for (let i = 1; i <= 50; i++) {
        const hit = surface(throat + i * 0.02)
        const drop = faceZ - side * hit.point.z
        if (drop < 0.0001 && side * hit.normal.z > 0.999) break
        arc.push({ drop, normal: hit.normal })
    }
    const width = arc.length * 0.02
    assert.ok(width >= 0.12 && width < 1, `Rounded width ${width} mil`)
    const steep = arc[0]
    const shallow = arc[Math.floor(arc.length * 0.7)]
    // A straight bevel would still have about 30% of its drop here.
    assert.ok(shallow.drop > 0 && shallow.drop < steep.drop * 0.25)
    assert.ok(steep.normal.x < shallow.normal.x && shallow.normal.x < -0.05)
    assert.ok(side * steep.normal.z > 0 && side * shallow.normal.z > 0.8)
}

for (const [name, shape, inner, outer] of [
    ['plated pad sleeve', { barrelOnly: true }, 16, 20],
    ['exposed via', { diameter: 60 }, 20, 30]
]) {
    test(`${name} rounds only the inner copper rim on both faces`, () => {
        const group = PcbScene3dViaFactory.buildGroup(
            THREE,
            [{ x: 0, y: 0, holeDiameter: 40, ...shape }],
            thickness,
            (x, y) => ({ x, y })
        )
        group.updateMatrixWorld(true)
        for (const z of [0, faceZ - 1, 1 - faceZ]) {
            const wall = probe(group, 0, z, 1, 0)
            assert.ok(Math.abs(wall.point.x - inner) < 0.01)
            assert.ok(wall.normal.x < -0.99)
        }
        for (const side of [1, -1]) checkRim(group, side, inner, outer)
    })
}

test('opposite blind vias round the exposed end only and leave a narrow land flat', () => {
    const narrow = { x: 0, y: 0, holeDiameter: 40, diameter: 40.8 }
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [
            { ...narrow, layers: ['top', 'inner1'] },
            { ...narrow, layers: ['inner1', 'bottom'] }
        ],
        thickness,
        (x, y) => ({ x, y })
    )
    group.updateMatrixWorld(true)
    assert.equal(group.children.length, 2)
    for (const mesh of group.children) {
        const side = Math.sign(mesh.position.z)
        const lip = probe(mesh, 20.03, side * 50, 0, -side)
        const flat = probe(mesh, 20.15, side * 50, 0, -side)
        const buried = probe(mesh, 20.03, 0, 0, side)
        assert.ok(lip.normal.x < -0.1)
        assert.ok(lip.face.normal.z * side > 0)
        assert.ok(flat.normal.z * side > 0.999)
        assert.ok(buried.normal.z * side < -0.999)
    }
})
