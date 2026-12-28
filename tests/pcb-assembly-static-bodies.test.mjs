import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { PcbAssemblyColor } from '../src/PcbAssemblyColor.mjs'
import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dRuntime } from '../src/PcbScene3dRuntime.mjs'
import { PcbScene3dStaticBodyFactory } from '../src/PcbScene3dStaticBodyFactory.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

const GEOMETRIES = [
    {
        kind: 'extruded-polygon',
        verticesMil: [
            { x: 0, y: 0 },
            { x: 300, y: 0 },
            { x: 0, y: 100 }
        ],
        heightMil: 80
    },
    { kind: 'cylinder', radiusMil: 60, heightMil: 120 },
    { kind: 'cone', radiusMil: 50, heightMil: 90 },
    { kind: 'sphere', radiusMil: 40 }
]

/**
 * Builds one made-up body on the board.
 * @param {object} geometry Body geometry.
 * @param {object} [fields] Further fields of the placement.
 * @returns {object}
 */
function body(geometry, fields = {}) {
    return {
        designator: 'B1',
        mountSide: 'top',
        rotationDeg: 30,
        positionMil: { x: 250, y: -150, z: 90 },
        geometry,
        ...fields
    }
}

/**
 * Lists the vertices that the 3D view shows for one body, seen with `y` up.
 * @param {object} sceneDescription Scene with one body.
 * @returns {THREE.Vector3[]}
 */
function shownVertices(sceneDescription) {
    const { rootGroup } = PcbScene3dStaticBodyFactory.build(
        THREE,
        sceneDescription.staticBodyPlacements[0]
    )
    const { x, y, z } = PcbScene3dRuntime.resolveViewScale(
        'isometric',
        sceneDescription
    )
    const board = new THREE.Group()
    board.scale.set(x, y, z)
    board.add(rootGroup)
    board.updateMatrixWorld(true)
    const vertices = []
    rootGroup.traverse((part) => {
        const positions = part.geometry?.attributes?.position
        for (let index = 0; index < (positions?.count || 0); index += 1) {
            vertices.push(
                new THREE.Vector3()
                    .fromBufferAttribute(positions, index)
                    .applyMatrix4(part.matrixWorld)
            )
        }
    })
    return vertices
}

/**
 * Measures the box around a list of vertices.
 * @param {(THREE.Vector3 | number[])[]} vertices Vertices.
 * @returns {number[]}
 */
function box(vertices) {
    const box = new THREE.Box3().setFromPoints(
        vertices.map((vertex) =>
            Array.isArray(vertex) ? new THREE.Vector3(...vertex) : vertex
        )
    )
    return [...box.min.toArray(), ...box.max.toArray()]
}

/**
 * Finds the exported meshes of the bodies.
 * @param {object[]} meshes Exported meshes.
 * @returns {object[]}
 */
function solids(meshes) {
    return meshes.filter((mesh) => /-solid-\d+$/u.test(mesh.name))
}

test('bodies that the board file describes are exported where the view shows them', async () => {
    for (const geometry of GEOMETRIES) {
        for (const coordinateSystem of [undefined, 'kicad-3d-y-up']) {
            for (const mountSide of ['top', 'bottom']) {
                const scene = Fixtures.scene({
                    coordinateSystem,
                    staticBodyPlacements: [
                        body(geometry, {
                            mountSide,
                            positionMil: {
                                x: 250,
                                y: -150,
                                z: mountSide === 'top' ? 90 : -90
                            }
                        })
                    ]
                })
                const { meshes } = await Fixtures.export(scene)
                const [solid] = solids(meshes)
                const label = [geometry.kind, coordinateSystem, mountSide].join(
                    ' '
                )

                assert.equal(solid?.name, 'component-B1-solid-1', label)
                assert.ok(Fixtures.volume(solid) > 0, label)
                const shown = box(shownVertices(scene))
                box(solid.vertices).forEach((value, index) =>
                    // Round shapes may start their circle at another corner.
                    assert.ok(Math.abs(value - shown[index]) < 0.6, label)
                )
            }
        }
    }
})

test('a bare board omits every type of part without losing pads or loading files', async () => {
    const scene = Fixtures.scene({
        staticBodyPlacements: [body(GEOMETRIES[0])],
        externalPlacements: [
            { designator: 'D1', externalModel: Fixtures.wedgeModel() }
        ],
        components: [
            {
                designator: 'C1',
                positionMil: { x: 0, y: 0, z: 50 },
                body: { sizeMil: { width: 40, depth: 40, height: 40 } }
            }
        ]
    })
    let loads = 0
    const defaults = await Fixtures.export(Fixtures.scene())
    const result = await PcbAssemblyGeometryBuilder.build(scene, {
        includeComponents: false,
        renderFallbackBodies: true,
        modelMeshLoader: () => ++loads
    })
    assert.equal(loads, 0)
    assert.deepEqual(result, defaults)
    assert.equal(scene.staticBodyPlacements.length, 1)
    assert.equal(scene.components.length, 1)
    assert.equal(scene.externalPlacements.length, 1)
})

test('a footprint with its body deliberately suppressed needs no missing model warning', async () => {
    const scene = Fixtures.scene({
        components: [{ designator: 'C1', renderFallbackBody: false }]
    })
    const { diagnostics } = await Fixtures.export(scene)
    assert.deepEqual(diagnostics, [])
})

test('exported bodies keep their color and opacity', async () => {
    const { meshes } = await Fixtures.export(
        Fixtures.scene({
            staticBodyPlacements: [
                body(GEOMETRIES[1], {
                    bodyColor: { raw: 0xff8000 },
                    bodyOpacity: 0.4
                }),
                body(GEOMETRIES[1], {
                    bodyColor: {
                        raw: 0x000080ff,
                        rgb: { red: 255, green: 128, blue: 0 }
                    }
                }),
                body(GEOMETRIES[1], { bodyOpacity: 0 })
            ]
        })
    )
    const [tinted, plain, ...rest] = solids(meshes)

    for (const { color } of [tinted, plain]) {
        assert.deepEqual(
            PcbAssemblyColor.toDisplay(color).map((value) =>
                Math.round(value * 255)
            ),
            [255, 128, 0]
        )
    }
    assert.equal(tinted.opacity, 0.4)
    assert.equal(plain.name, 'component-B1-solid-2')
    assert.equal(plain.opacity, undefined)
    assert.deepEqual(rest, [])
})

test('a part with a body of its own needs neither a placeholder nor a model', async () => {
    const component = (designator) => ({
        designator,
        mountSide: 'top',
        rotationDeg: 0,
        positionMil: { x: 0, y: 0, z: 50 },
        body: {
            family: 'chip',
            sizeMil: { width: 100, depth: 60, height: 40 }
        }
    })
    const { meshes, diagnostics } = await Fixtures.export(
        Fixtures.scene({
            components: [component('B1'), component('B2')],
            staticBodyPlacements: [
                body(GEOMETRIES[0]),
                body({ kind: 'unknown', heightMil: 10 }, { designator: 'B2' })
            ]
        })
    )
    const names = meshes
        .map((mesh) => mesh.name)
        .filter((name) => /B[12]/u.test(name))

    assert.ok(names.includes('component-B1-solid-1'))
    assert.deepEqual(
        names.filter((name) => /B1/u.test(name)),
        ['component-B1-solid-1']
    )
    assert.ok(names.some((name) => /B2/u.test(name)))
    assert.equal(
        diagnostics.some((entry) => /B1/u.test(JSON.stringify(entry))),
        false
    )
    assert.ok(diagnostics.some((entry) => /B2/u.test(JSON.stringify(entry))))
})
