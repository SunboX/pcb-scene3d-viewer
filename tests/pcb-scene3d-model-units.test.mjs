import assert from 'node:assert/strict'
import test from 'node:test'

import { unzipSync } from 'fflate'
import * as THREE from 'three'
import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js'

import { PcbAssemblyGeometryBuilder } from '../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { PcbModelArchiveExporter } from '../src/PcbModelArchiveExporter.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'

const MM_TO_MIL = 1000 / 25.4
const VRML_UNIT_MM = 2.54
const BODY_MM = [11, 6, 2]
const MODEL_COLOR = [0.123, 0.456, 0.789]
const FACES = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7]
]

/**
 * Lists the corners of the made-up body, which stands on its origin.
 * @param {number} unitMm Millimeters of one model unit.
 * @returns {number[][]}
 */
function corners(unitMm) {
    const [x, y, z] = BODY_MM.map((size) => size / unitMm)
    return [0, z].flatMap((height) => [
        [-x / 2, -y / 2, height],
        [x / 2, -y / 2, height],
        [x / 2, y / 2, height],
        [-x / 2, y / 2, height]
    ])
}

/**
 * Writes the made-up body as model text.
 * @param {'wrl' | 'obj' | 'stl'} format Model format.
 * @param {number} [unitMm] Millimeters of one model unit.
 * @returns {string}
 */
function bodyText(format, unitMm = 1) {
    const points = corners(unitMm)
    if (format === 'wrl') {
        return (
            '#VRML V2.0 utf8\nShape { geometry IndexedFaceSet { coord ' +
            `Coordinate { point [ ${points
                .map((point) => point.join(' '))
                .join(', ')} ] } coordIndex [ ${FACES.map(
                (face) => face.join(', ') + ', -1'
            ).join(', ')} ] } }\n`
        )
    }
    if (format === 'obj') {
        return [
            ...points.map((point) => 'v ' + point.join(' ')),
            ...FACES.map((face) => 'f ' + face.map((i) => i + 1).join(' '))
        ].join('\n')
    }
    return [
        'solid body',
        ...FACES.flatMap(([a, b, c, d]) => [
            [a, b, c],
            [a, c, d]
        ]).map(
            (triangle) =>
                'facet normal 0 0 1\nouter loop\n' +
                triangle
                    .map((index) => 'vertex ' + points[index].join(' ') + '\n')
                    .join('') +
                'endloop\nendfacet'
        ),
        'endsolid body'
    ].join('\n')
}

/**
 * Builds the scene of a made-up board with one model.
 * @param {object} cad Fields of the CAD component.
 * @param {object} model Model that is loaded for the reference.
 * @returns {object}
 */
function sceneWithModel(cad, model) {
    return PcbScene3dCircuitJsonAdapter.build(
        [
            {
                type: 'pcb_board',
                pcb_board_id: 'board_1',
                center: { x: 0, y: 0 },
                width: 40,
                height: 30,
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
                center: { x: 0, y: 0 },
                layer: 'top',
                rotation: 0,
                width: 11,
                height: 6
            },
            {
                type: 'cad_component',
                cad_component_id: 'cad_u1',
                pcb_component_id: 'pcb_u1',
                source_component_id: 'source_u1',
                position: { x: 0, y: 0, z: 0.8 },
                ...cad
            }
        ],
        { modelUrlResolver: () => model }
    )
}

/**
 * Measures the millimeters between the outermost points.
 * @param {number[][]} points Points in mils.
 * @returns {number[]}
 */
function sizeMm(points) {
    return [0, 1, 2].map((axis) => {
        const values = points.map((point) => point[axis])
        const size = (Math.max(...values) - Math.min(...values)) / MM_TO_MIL
        return Number(size.toFixed(3))
    })
}

/**
 * Loads the model of a scene as the 3D view does and measures it.
 * @param {object} sceneDescription Scene description.
 * @returns {Promise<number[]>}
 */
async function sizeInView(sceneDescription) {
    const externalModelsGroup = new THREE.Group()
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription,
        externalModelsGroup,
        modelLoaderOptions: { createVrmlLoader: () => new VRMLLoader() }
    })
    assert.deepEqual(diagnostics, [])
    externalModelsGroup.updateMatrixWorld(true)
    const bounds = new THREE.Box3().setFromObject(externalModelsGroup)
    return sizeMm([bounds.min.toArray(), bounds.max.toArray()])
}

/**
 * Builds the exported assembly of a scene and measures its model.
 * @param {object} sceneDescription Scene description.
 * @returns {Promise<number[]>}
 */
async function sizeInAssembly(sceneDescription) {
    const loader = new PcbAssemblyModelMeshLoader({ stepLoader: {} })
    const { meshes } = await PcbAssemblyGeometryBuilder.build(
        sceneDescription,
        {
            modelMeshLoader: async (placement) =>
                (await loader.loadPlacement(placement)).map((mesh) => ({
                    ...mesh,
                    color: MODEL_COLOR
                }))
        }
    )
    const modelMeshes = meshes.filter(
        (mesh) => String(mesh.color) === String(MODEL_COLOR)
    )
    assert.ok(modelMeshes.length)
    return sizeMm(modelMeshes.flatMap((mesh) => mesh.vertices))
}

const CASES = [
    {
        title: 'VRML in tenths of an inch',
        cad: {
            model_wrl_url: 'body.wrl',
            model_unit_to_mm_scale_factor: VRML_UNIT_MM
        },
        model: { payloadText: bodyText('wrl', VRML_UNIT_MM) }
    },
    {
        title: 'VRML known as an asset only',
        cad: {
            model_asset: {
                project_relative_path: 'body.vrml',
                url: 'body.vrml',
                mimetype: 'model/vrml'
            },
            model_unit_to_mm_scale_factor: VRML_UNIT_MM
        },
        model: { format: 'vrml', payloadText: bodyText('wrl', VRML_UNIT_MM) }
    },
    {
        title: 'VRML without a stated unit in millimeters',
        cad: { model_wrl_url: 'body.wrl' },
        model: { payloadText: bodyText('wrl') }
    },
    {
        title: 'VRML with a scale of its own',
        cad: {
            model_wrl_url: 'body.wrl',
            model_scale: { x: 0.5, y: 1, z: 2 },
            model_unit_to_mm_scale_factor: VRML_UNIT_MM
        },
        model: { payloadText: bodyText('wrl', VRML_UNIT_MM) },
        size: [5.5, 6, 4]
    },
    {
        title: 'OBJ in millimeters',
        cad: { model_obj_url: 'body.obj', model_unit_to_mm_scale_factor: 1 },
        model: { payloadText: bodyText('obj') }
    },
    {
        title: 'OBJ in another stated unit',
        cad: { model_obj_url: 'body.obj', model_unit_to_mm_scale_factor: 25.4 },
        model: { payloadText: bodyText('obj', 25.4) }
    },
    {
        title: 'STL in millimeters',
        cad: { model_stl_url: 'body.stl' },
        model: { payloadText: bodyText('stl') }
    },
    {
        title: 'a model in millimeters that stands in for VRML',
        cad: {
            model_wrl_url: 'body.wrl',
            model_unit_to_mm_scale_factor: VRML_UNIT_MM
        },
        model: { format: 'obj', payloadText: bodyText('obj') }
    },
    {
        title: 'VRML of a part library that stands in for STEP',
        cad: { model_step_url: 'body.step', model_unit_to_mm_scale_factor: 1 },
        model: { format: 'wrl', payloadText: bodyText('wrl', VRML_UNIT_MM) }
    }
]

for (const { title, cad, model, size = BODY_MM } of CASES) {
    test(`models have their true size in view and assembly: ${title}`, async () => {
        const scene = sceneWithModel(cad, model)

        assert.deepEqual(await sizeInView(scene), size)
        assert.deepEqual(await sizeInAssembly(scene), size)
    })
}

test('formats that state their unit keep the scale they had', () => {
    for (const [field, format] of [
        ['model_step_url', 'step'],
        ['model_stp_url', 'stp'],
        ['model_3mf_url', '3mf'],
        ['model_obj_url', 'obj'],
        ['model_stl_url', 'stl']
    ]) {
        const [{ modelTransform }] = sceneWithModel(
            { [field]: 'body.' + format, model_unit_to_mm_scale_factor: 2 },
            { format }
        ).externalPlacements

        assert.deepEqual(modelTransform.scale, { x: 2, y: 2, z: 2 }, field)
        assert.equal(
            sceneWithModel({ [field]: 'body.' + format }, { format })
                .externalPlacements[0].modelTransform,
            null,
            field
        )
    }
})

test('glTF files count in the unit of their row, which is millimeters', () => {
    for (const [cad, scale] of [
        [{}, 0.001],
        [{ model_unit_to_mm_scale_factor: 1 }, 0.001],
        [{ model_unit_to_mm_scale_factor: 1000 }, 1]
    ]) {
        for (const [field, format] of [
            ['model_glb_url', 'glb'],
            ['model_gltf_url', 'gltf'],
            ['model_glb_url', 'gltf']
        ]) {
            const [{ modelTransform }] = sceneWithModel(
                { [field]: 'body.glb', ...cad },
                { format }
            ).externalPlacements

            assert.equal(modelTransform?.scale.x ?? 1, scale, field)
        }
    }
})

test('a glTF file that stands in for another format counts in meters', () => {
    const [{ modelTransform }] = sceneWithModel(
        { model_step_url: 'body.step', model_unit_to_mm_scale_factor: 1 },
        { format: 'glb' }
    ).externalPlacements

    assert.equal(modelTransform?.scale.x ?? 1, 1)
})

test('the board side of a glTF row is told in the axes of the loaded model', () => {
    for (const [stated, loaded] of [
        ['y+', 'z+'],
        ['z+', 'y-'],
        ['z-', 'y+'],
        ['y-', 'z-'],
        ['x+', 'x+']
    ]) {
        const [{ modelTransform }] = sceneWithModel(
            {
                model_glb_url: 'body.glb',
                model_board_normal_direction: stated
            },
            { format: 'glb' }
        ).externalPlacements

        assert.equal(modelTransform.boardNormalDirection, loaded, stated)
    }
})

test('part archives hold VRML files unchanged and stitched parts in true size', async () => {
    const payloadText = bodyText('wrl', VRML_UNIT_MM)
    const loader = new PcbAssemblyModelMeshLoader({ stepLoader: {} })
    const scene = sceneWithModel(
        {
            model_wrl_url: 'body.wrl',
            model_unit_to_mm_scale_factor: VRML_UNIT_MM
        },
        { payloadText }
    )
    // Only parts with several bodies are stitched together.
    scene.externalPlacements.push({ ...scene.externalPlacements[0] })
    const { archiveBytes } = await PcbModelArchiveExporter.buildArchive({
        sceneDescription: scene,
        modelMeshLoader: (placement) => loader.loadPlacement(placement)
    })
    const entries = Object.entries(unzipSync(archiveBytes)).map(
        ([path, bytes]) => [path, new TextDecoder().decode(bytes)]
    )
    const raw = entries.find(([path]) => path.endsWith('.wrl'))
    const stitched = entries.find(([path]) => path.endsWith('.step'))
    const points = [
        ...stitched[1].matchAll(/CARTESIAN_POINT\('[^']*',\(([^)]*)\)\)/gu)
    ].map((match) => match[1].split(',').map((v) => Number(v) * MM_TO_MIL))

    assert.equal(raw[1], payloadText)
    assert.deepEqual(
        sizeMm(points).sort((a, b) => a - b),
        [2, 6, 11]
    )
})
