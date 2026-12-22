import assert from 'node:assert/strict'
import test from 'node:test'

import { unzipSync } from 'fflate'

import { PcbAssemblyMeshUtils } from '../src/PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { PcbModelArchiveExporter } from '../src/PcbModelArchiveExporter.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { AssemblyExportFixtures as Fixtures } from './helpers/AssemblyExportFixtures.mjs'

const MIL_TO_MM = 0.0254

/**
 * Measures the center of a mesh seen from the top.
 * @param {{ vertices: number[][] }} mesh Mesh.
 * @returns {number[]}
 */
function center(mesh) {
    return [0, 1].map((axis) => {
        const values = mesh.vertices.map((vertex) => vertex[axis])
        return Math.round((Math.min(...values) + Math.max(...values)) / 2)
    })
}

/**
 * Finds one mesh by its name.
 * @param {object[]} meshes Meshes.
 * @param {string} name Mesh name.
 * @returns {object}
 */
function named(meshes, name) {
    const mesh = meshes.find((candidate) => candidate.name === name)
    assert.ok(mesh, name)
    return mesh
}

/**
 * Builds a CircuitJSON board with one part and its model.
 * @param {string | undefined} software Program that the rows name.
 * @param {object} [part] Further fields of the part.
 * @returns {object}
 */
function circuitJsonScene(software, part = {}) {
    const layer = part.layer || 'top'

    return PcbScene3dCircuitJsonAdapter.build(
        [
            {
                type: 'source_project_metadata',
                ...(software ? { software_used_string: software } : {})
            },
            {
                type: 'pcb_board',
                pcb_board_id: 'board_1',
                center: { x: 0, y: 0 },
                width: 50.8,
                height: 25.4,
                thickness: 1.6
            },
            {
                type: 'source_component',
                source_component_id: 'source_u1',
                name: 'U1',
                ftype: 'simple_chip'
            },
            {
                type: 'pcb_component',
                pcb_component_id: 'pcb_u1',
                source_component_id: 'source_u1',
                center: { x: 10.16, y: 5.08 },
                layer,
                rotation: 30,
                width: 7,
                height: 3,
                ...part
            },
            {
                type: 'cad_component',
                cad_component_id: 'cad_u1',
                pcb_component_id: 'pcb_u1',
                source_component_id: 'source_u1',
                position: {
                    x: 10.16,
                    y: 5.08,
                    z: layer === 'top' ? 0.8 : -0.8
                },
                rotation: { x: 0, y: layer === 'top' ? 0 : 180, z: 30 },
                model_wrl_url: 'wedge.wrl',
                model_unit_to_mm_scale_factor: 2.54
            }
        ],
        { modelUrlResolver: () => Fixtures.wedgeModel() }
    )
}

test('scenes that count y down are not exported as their mirror image', async () => {
    for (const coordinateSystem of [undefined, 'gerber-3d-y-up']) {
        const { meshes } = await Fixtures.export(
            Fixtures.scene({ coordinateSystem })
        )

        assert.deepEqual(center(named(meshes, 'pad-top-1')), [-800, 400])
        for (const mesh of meshes) assert.ok(Fixtures.volume(mesh) > 0)
    }
})

test('scenes that count y up keep their positions', async () => {
    for (const fields of [
        { coordinateSystem: 'kicad-3d-y-up' },
        { coordinateSystem: 'circuitjson-mm' },
        { yAxis: 'up' }
    ]) {
        const { meshes } = await Fixtures.export(Fixtures.scene(fields))

        assert.deepEqual(center(named(meshes, 'pad-top-1')), [-800, -400])
        for (const mesh of meshes) assert.ok(Fixtures.volume(mesh) > 0)
    }
})

test('models move with the board and keep their own shape', async () => {
    for (const mountSide of ['top', 'bottom']) {
        const scene = Fixtures.scene({
            externalPlacements: [
                {
                    designator: 'U1',
                    mountSide,
                    rotationDeg: 30,
                    positionMil: { x: 500, y: -200, z: 30 },
                    modelTransform: Fixtures.wedgeTransform(),
                    externalModel: Fixtures.wedgeModel()
                }
            ]
        })
        const { meshes } = await Fixtures.export(scene)
        const model = named(meshes, 'component-U1')

        assert.ok(Fixtures.volume(model) > 0, mountSide)
        assert.deepEqual(
            Fixtures.distinct(model.vertices),
            Fixtures.distinct(await Fixtures.shownVertices(scene)),
            mountSide
        )
        assert.ok(
            Fixtures.distinct(model.vertices).some((vertex) =>
                vertex.startsWith('500 200 ')
            ),
            mountSide
        )
    }
})

test('the source of CircuitJSON rows tells how they count', async () => {
    // The corner of the wedge stands on the part, its long edge shows the turn.
    for (const [software, y] of [
        ['KiCad', -200],
        ['Altium Designer', -200],
        ['another program', 200],
        [undefined, 200]
    ]) {
        const { meshes } = await Fixtures.export(circuitJsonScene(software))
        const model = named(meshes, 'component-U1')
        const corners = Fixtures.distinct(model.vertices).map((vertex) =>
            vertex.split(' ').slice(0, 2).join(' ')
        )

        assert.ok(corners.includes(`400 ${y}`), `${software}: ${corners}`)
        assert.ok(corners.includes(`660 ${y + 150}`), `${software}: ${corners}`)
        assert.ok(Fixtures.volume(model) > 0)
    }
})

test('view and export agree on parts of KiCad boards on both sides', async () => {
    for (const layer of ['top', 'bottom']) {
        const scene = circuitJsonScene('KiCad', { layer })
        const { meshes } = await Fixtures.export(scene)

        assert.deepEqual(
            Fixtures.distinct(named(meshes, 'component-U1').vertices),
            Fixtures.distinct(await Fixtures.shownVertices(scene)),
            layer
        )
    }
})

test('generated bodies turn in the sense of their rows', async () => {
    const component = {
        designator: 'R1',
        mountSide: 'top',
        rotationDeg: 30,
        positionMil: { x: 100, y: 50, z: 50 },
        body: { sizeMil: { width: 200, depth: 20, height: 20 } },
        renderFallbackBody: true
    }
    for (const [componentRotation, sign] of [
        [undefined, -1],
        ['cw', -1],
        ['ccw', 1]
    ]) {
        const { meshes } = await Fixtures.export(
            Fixtures.scene({ components: [component], componentRotation })
        )
        const { vertices } = named(meshes, 'component-R1-body')
        const right = vertices.reduce((best, vertex) =>
            vertex[0] > best[0] ? vertex : best
        )

        assert.equal(Math.sign(right[1] + 50), sign, componentRotation)
    }
})

test('prisms point outwards whichever way their outline runs', () => {
    const outline = [
        [0, 0],
        [100, 0],
        [100, 50],
        [0, 50]
    ]
    const hole = [
        [20, 20],
        [40, 20],
        [40, 40],
        [20, 40]
    ]
    for (const outer of [outline, [...outline].reverse()]) {
        for (const inner of [hole, [...hole].reverse()]) {
            const solid = PcbAssemblyMeshUtils.prism('solid', outer, 0, 10)
            const drilled = PcbAssemblyMeshUtils.prismWithHoles(
                'drilled',
                outer,
                [inner],
                0,
                10
            )

            assert.equal(Math.round(Fixtures.volume(solid)), 50000)
            assert.equal(Math.round(Fixtures.volume(drilled)), 46000)
        }
    }
})

test('stitched parts of archives are not mirrored', async () => {
    const loader = new PcbAssemblyModelMeshLoader({ stepLoader: {} })
    const part = {
        designator: 'U1',
        mountSide: 'top',
        rotationDeg: 0,
        positionMil: { x: 500, y: 300, z: 30 }
    }
    const { archiveBytes } = await PcbModelArchiveExporter.buildArchive({
        sceneDescription: Fixtures.scene({
            staticBodyPlacements: [
                {
                    ...part,
                    geometry: {
                        kind: 'extruded-polygon',
                        heightMil: 40,
                        // The body lies towards higher y, below its origin.
                        verticesMil: [
                            { x: 0, y: 100 },
                            { x: 50, y: 100 },
                            { x: 50, y: 200 },
                            { x: 0, y: 200 }
                        ]
                    }
                }
            ],
            externalPlacements: [
                {
                    ...part,
                    modelTransform: Fixtures.wedgeTransform(),
                    externalModel: Fixtures.wedgeModel()
                }
            ]
        }),
        modelMeshLoader: (placement) => loader.loadPlacement(placement)
    })
    const files = unzipSync(archiveBytes)
    const name = Object.keys(files).find((path) =>
        path.startsWith('stitched-components/')
    )
    const points = [
        ...new TextDecoder()
            .decode(files[name])
            .matchAll(/CARTESIAN_POINT\('[^']*',\(([^)]*)\)\)/gu)
    ].map((match) =>
        match[1].split(',').map((value) => Number(value) / MIL_TO_MM)
    )
    // STEP files of the assembly export have the height on their second axis.
    const depths = points.map((point) => Math.round(-point[2]))

    assert.equal(Math.min(...depths), -200)
    assert.equal(Math.max(...depths), 100)
})
