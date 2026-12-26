import { PcbScene3dSurfaceStack as Stack } from '../src/PcbScene3dSurfaceStack.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dViaFactory } from '../src/PcbScene3dViaFactory.mjs'

test('equal drilled vias share the same open annular geometry', () => {
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [
            { x: 20, y: 30, diameter: 24, holeDiameter: 10 },
            { x: 64, y: 45, diameter: 24, holeDiameter: 10 }
        ],
        63,
        (x, y) => ({ x, y })
    )

    assert.equal(group.children.length, 2)
    assert.equal(group.children[0].geometry, group.children[1].geometry)
    assertOpenBarrel(group.children[1], 5, 12)
    assert.equal(group.children[0].position.x, 20)
    assert.equal(group.children[0].position.y, 30)
})

test('PcbScene3dViaFactory keeps drilled via barrels without filling the aperture', () => {
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [{ x: 20, y: 30, diameter: 24, holeDiameter: 10 }],
        63,
        (x, y) => ({ x, y })
    )

    assertOpenBarrel(group.children[0], 5, 12)
    assert.equal(
        group.children[0].material.side,
        THREE.DoubleSide,
        'Expected the drilled via barrel to render from the underside'
    )
})

test('PcbScene3dViaFactory falls back to solid cylinders when no drill is present', () => {
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [{ x: 20, y: 30, diameter: 24, holeDiameter: 0 }],
        63,
        (x, y) => ({ x, y })
    )

    assert.equal(group.children[0].geometry.type, 'CylinderGeometry')
    assert.equal(group.children[0].rotation.x, Math.PI / 2)
})

test('PcbScene3dViaFactory renders through-hole pad barrels as annular liners', () => {
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [{ x: 20, y: 30, holeDiameter: 40, barrelOnly: true }],
        63,
        (x, y) => ({ x, y })
    )

    assert.equal(group.children.length, 1)
    assertOpenBarrel(group.children[0], 16, 20)
})

test('PcbScene3dViaFactory uses supplied material for masked via annuli', () => {
    const material = new THREE.MeshStandardMaterial({ color: 0x2f6b2b })
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [{ x: 20, y: 30, diameter: 24, holeDiameter: 10 }],
        63,
        (x, y) => ({ x, y }),
        { material }
    )

    assert.equal(group.children[0].material, material)
})

test('PcbScene3dViaFactory masks via faces while preserving copper drill walls', () => {
    const copperMaterial = new THREE.MeshStandardMaterial({ color: 0xcaa24e })
    const surfaceMaterial = new THREE.MeshStandardMaterial({ color: 0x2f6b2b })
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [
            {
                x: 20,
                y: 30,
                diameter: 60,
                holeDiameter: 40,
                barrelOnly: true,
                isTentingTop: true,
                isTentingBottom: false
            }
        ],
        63,
        (x, y) => ({ x, y }),
        { material: copperMaterial, surfaceMaterial }
    )
    const barrelMesh = group.children.find(
        (mesh) => mesh.material === copperMaterial
    )
    const surfaceMeshes = group.children.filter(
        (mesh) => mesh.geometry.type === 'ShapeGeometry'
    )
    const barrelBounds = worldZBounds(barrelMesh)

    assert.equal(barrelMesh.material, copperMaterial)
    assert.ok(barrelBounds.max <= 0.001)
    assert.ok(barrelBounds.min < -31.5)
    assert.equal(surfaceMeshes.length, 1)
    assert.equal(surfaceMeshes[0].material, surfaceMaterial)
    assert.ok(surfaceMeshes[0].position.z > 0)
    assert.equal(surfaceMeshes[0].geometry.parameters.shapes.holes.length, 1)
})

test('PcbScene3dViaFactory hides copper barrels tented on both board sides', () => {
    const copperMaterial = new THREE.MeshStandardMaterial({ color: 0xcaa24e })
    const surfaceMaterial = new THREE.MeshStandardMaterial({ color: 0x2f6b2b })
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [
            {
                x: 20,
                y: 30,
                diameter: 60,
                holeDiameter: 40,
                barrelOnly: true,
                isTentingTop: true,
                isTentingBottom: true
            }
        ],
        63,
        (x, y) => ({ x, y }),
        { material: copperMaterial, surfaceMaterial }
    )
    const copperMeshes = group.children.filter(
        (mesh) => mesh.material === copperMaterial
    )
    const surfaceMeshes = group.children.filter(
        (mesh) => mesh.material === surfaceMaterial
    )

    assert.equal(copperMeshes.length, 0)
    assert.equal(surfaceMeshes.length, 2)
})

test('via lips curve down to both walls, preserving the bore and the perimeter on both faces', () => {
    const surfaceMaterial = new THREE.MeshStandardMaterial()
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [
            {
                x: 20,
                y: 30,
                diameter: 24,
                holeDiameter: 10,
                isTentingTop: true,
                isTentingBottom: true
            }
        ],
        62,
        (x, y) => ({ x, y }),
        { surfaceMaterial }
    )
    group.updateMatrixWorld(true)
    const faces = new Set()
    for (const mesh of group.children.filter(
        (child) => child.material === surfaceMaterial
    )) {
        const { position, normal } = mesh.geometry.attributes
        const transform = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)
        const face = Math.sign(mesh.position.z)
        faces.add(face)
        let min = Infinity,
            max = 0,
            crest = 0
        let outerWall = false,
            innerWall = false
        for (let i = 0; i < position.count; i++) {
            const radial = new THREE.Vector3()
                .fromBufferAttribute(position, i)
                .applyMatrix4(mesh.matrixWorld)
                .sub(mesh.position)
            const height = face * radial.z
            radial.z = 0
            const radius = radial.length()
            min = Math.min(min, radius)
            max = Math.max(max, radius)
            crest = Math.max(crest, height)
            const direction = new THREE.Vector3()
                .fromBufferAttribute(normal, i)
                .applyMatrix3(transform)
            assert.ok(Math.abs(direction.length() - 1) < 1e-5)
            assert.ok(direction.z * face >= -1e-5)
            const tilt = radial.normalize().dot(direction)
            if (height < -1) {
                if (radius < 8.5) innerWall ||= tilt < -0.99
                else outerWall ||= tilt > 0.99
            }
            assert.ok(
                Math.abs(radial.x * direction.y - radial.y * direction.x) < 1e-5
            )
        }
        assert.ok(Math.abs(min - 5) < 1e-5)
        assert.ok(Math.abs(max - 12) < 1e-5)
        assert.ok(Math.abs(crest - Stack.viaLip) < 1e-5)
        assert.ok(innerWall && outerWall)
    }
    assert.deepEqual(faces, new Set([-1, 1]))
})

test('PcbScene3dViaFactory respects blind, buried, and through via spans', () => {
    const boardThickness = 64
    const group = PcbScene3dViaFactory.buildGroup(
        THREE,
        [
            {
                x: -30,
                y: 0,
                diameter: 24,
                holeDiameter: 10,
                layers: ['top', 'inner2']
            },
            {
                x: -10,
                y: 0,
                diameter: 24,
                holeDiameter: 10,
                fromLayer: 'inner2',
                toLayer: 'bottom'
            },
            {
                x: 10,
                y: 0,
                diameter: 24,
                holeDiameter: 10,
                layers: ['inner1', 'inner3']
            },
            {
                x: 30,
                y: 0,
                diameter: 24,
                holeDiameter: 10,
                from_layer: 'top',
                to_layer: 'bottom'
            }
        ],
        boardThickness,
        (x, y) => ({ x, y })
    )
    const topBlind = group.children.find((mesh) => mesh.position.x === -30)
    const bottomBlind = group.children.find((mesh) => mesh.position.x === -10)
    const buried = group.children.find((mesh) => mesh.position.x === 10)
    const through = group.children.find((mesh) => mesh.position.x === 30)
    const topBounds = worldZBounds(topBlind)
    const bottomBounds = worldZBounds(bottomBlind)
    const throughBounds = worldZBounds(through)

    assert.equal(group.children.length, 3)
    assert.ok(topBlind)
    assert.ok(bottomBlind)
    assert.equal(buried, undefined)
    assert.ok(through)
    const copperZ = PcbScene3dPadFactory.surfaceZ(
        { thicknessMil: boardThickness },
        0
    )
    assert.ok(topBounds.min > boardThickness / 2 - 1.2)
    assert.ok(bottomBounds.max < -boardThickness / 2 + 1.2)
    for (const z of [
        topBounds.max,
        -bottomBounds.min,
        -throughBounds.min,
        throughBounds.max
    ]) {
        assert.ok(Math.abs(z - copperZ) < 0.001)
    }
})

/**
 * Resolves world-space Z bounds for one mesh.
 * @param {THREE.Mesh} mesh Mesh to inspect.
 * @returns {{ min: number, max: number }}
 */
function worldZBounds(mesh) {
    mesh.updateMatrixWorld(true)
    const bounds = new THREE.Box3().setFromObject(mesh)
    return { min: bounds.min.z, max: bounds.max.z }
}

/**
 * Cast through the bore and across its cylindrical wall. This also covers
 * indexed meshes without assuming any material groups or triangle order.
 */
function assertOpenBarrel(mesh, inner, outer) {
    mesh.updateMatrixWorld(true)
    const center = mesh.position.clone()
    const axial = new THREE.Vector3(0, 0, -1)
    const ray = new THREE.Raycaster()
    for (let i = 0; i < 16; ++i) {
        const angle = (i * Math.PI) / 8
        const radial = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0)
        ray.set(center, radial)
        const [wall] = ray.intersectObject(mesh)
        assert.ok(Math.abs(wall.distance - inner) < 0.04)
        assert.ok(wall.face.normal.dot(radial) < -0.98)
        const origin = center.clone().addScaledVector(axial, -100)
        for (const r of [0, inner / 2, inner - 0.1]) {
            ray.set(origin.clone().addScaledVector(radial, r), axial)
            assert.equal(ray.intersectObject(mesh).length, 0)
        }
        ray.set(origin.addScaledVector(radial, (inner + outer) / 2), axial)
        assert.ok(ray.intersectObject(mesh).length >= 2)
    }
}
