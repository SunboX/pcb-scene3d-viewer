import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { PcbAssemblyColor } from '../src/PcbAssemblyColor.mjs'
import { PcbAssemblyModelMeshLoader } from '../src/PcbAssemblyModelMeshLoader.mjs'
import { PcbModelArchiveExporter } from '../src/PcbModelArchiveExporter.mjs'
import { PcbScene3dModelMaterialFiles } from '../src/PcbScene3dModelMaterialFiles.mjs'

const RED = [0.8, 0.1, 0.2]
const GREEN = [0.1, 0.7, 0.3]

/**
 * Creates a made-up material file as a session holds it.
 * @param {string} path Path in the project.
 * @param {number[]} color Display color of the material `body`.
 * @param {object} [fields] Further fields.
 * @returns {object}
 */
function materialFile(path, color, fields = {}) {
    return {
        name: path.split('/').at(-1),
        relativePath: path,
        format: 'mtl',
        file: new TextEncoder().encode(`newmtl body\nKd ${color.join(' ')}\n`),
        ...fields
    }
}

/**
 * Creates a made-up OBJ model with one triangle.
 * @param {string} path Path in the project.
 * @param {string} statement Statement that names the material file.
 * @returns {object}
 */
function objModel(path, statement) {
    return {
        name: path.split('/').at(-1),
        relativePath: path,
        format: 'obj',
        file: new TextEncoder().encode(
            `${statement}\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl body\nf 1 2 3\n`
        )
    }
}

/**
 * Reads the color of a model after a scene got the files of its session.
 * @param {object} externalModel OBJ model.
 * @param {object[]} sessionAssets Files of the session.
 * @returns {Promise<number[] | undefined>} Linear color, or undefined for the default gray.
 */
async function colorOf(externalModel, sessionAssets) {
    const scene = PcbScene3dModelMaterialFiles.attach(
        { externalPlacements: [{ designator: 'U1', externalModel }] },
        sessionAssets
    )
    const meshes = await new PcbAssemblyModelMeshLoader().loadPlacement(
        scene.externalPlacements[0]
    )

    assert.equal(meshes.length, 1)
    return meshes[0].color
}

/**
 * Returns the linear mesh color of a display color.
 * @param {number[]} color Display color.
 * @returns {number[]}
 */
function linear(color) {
    return [...PcbAssemblyColor.fromDisplay(color), 1]
}

test('OBJ models take the material file beside them among files of one name', async () => {
    const files = [
        materialFile('board/first/body.mtl', RED),
        materialFile('board/second/body.mtl', GREEN)
    ]

    assert.deepEqual(
        await colorOf(objModel('board/first/a.obj', 'mtllib body.mtl'), files),
        linear(RED)
    )
    assert.deepEqual(
        await colorOf(objModel('board/second/b.obj', 'mtllib body.mtl'), files),
        linear(GREEN)
    )
})

test('OBJ models follow the folders of the mtllib statement', async () => {
    const files = [
        materialFile('models/body.mtl', RED),
        materialFile('models/colors/body.mtl', GREEN),
        materialFile('shared/body.mtl', GREEN)
    ]

    for (const reference of [
        'colors/body.mtl',
        './colors/body.mtl',
        'colors\\body.mtl',
        '../shared/body.mtl'
    ]) {
        assert.deepEqual(
            await colorOf(
                objModel('models/a.obj', 'mtllib ' + reference),
                files
            ),
            linear(GREEN),
            reference
        )
    }
})

test('OBJ models stay gray without their own material file', async () => {
    const model = objModel('models/a.obj', 'mtllib body.mtl')

    assert.equal(await colorOf(model, []), undefined)
    for (const file of [
        materialFile('other/body.mtl', RED),
        materialFile('body.mtl', RED),
        materialFile('models/other.mtl', RED),
        materialFile('models/body.mtl', RED, { file: new Uint8Array() }),
        materialFile('models/body.mtl', RED, {
            file: {
                arrayBuffer: async () => {
                    throw new Error('The file is gone.')
                }
            }
        })
    ]) {
        assert.equal(await colorOf(model, [file]), undefined)
    }
})

test('OBJ models find material files named by foreign or lost folders', async () => {
    const beside = [
        materialFile('models/body.mtl', RED),
        materialFile('other/body.mtl', GREEN)
    ]
    for (const reference of [
        '/home/maker/parts/body.mtl',
        'C:\\parts\\body.mtl',
        '../../parts/body.mtl'
    ]) {
        assert.deepEqual(
            await colorOf(
                objModel('models/a.obj', 'mtllib ' + reference),
                beside
            ),
            linear(RED),
            reference
        )
    }

    // Files that were chosen one by one have no folders.
    assert.deepEqual(
        await colorOf(objModel('a.obj', 'mtllib colors/body.mtl'), [
            materialFile('body.mtl', RED)
        ]),
        linear(RED)
    )
})

test('OBJ models read names with spaces, quotes, lists, and another case', async () => {
    const files = [
        materialFile('my colors.mtl', RED),
        materialFile('one.mtl', GREEN, {
            file: new TextEncoder().encode('newmtl unused\nKd 1 1 1\n')
        }),
        materialFile('two.mtl', GREEN)
    ]

    for (const [statement, color] of [
        ['mtllib my colors.mtl', RED],
        ['mtllib "my colors.mtl"', RED],
        ['mtllib\tMy Colors.MTL', RED],
        ['mtllib one.mtl two.mtl', GREEN]
    ]) {
        assert.deepEqual(
            await colorOf(objModel('a.obj', statement), files),
            linear(color),
            statement
        )
    }
})

test('OBJ models choose no file when only the case tells several apart', async () => {
    const model = objModel('a.obj', 'mtllib BODY.mtl')
    const files = [
        materialFile('body.mtl', RED),
        materialFile('Body.mtl', GREEN)
    ]

    assert.equal(await colorOf(model, files), undefined)
    assert.deepEqual(
        await colorOf(model, [...files, materialFile('BODY.mtl', GREEN)]),
        linear(GREEN)
    )
})

test('OBJ models read material files that hold their text as data', async () => {
    const model = {
        ...objModel('models/a.obj', 'mtllib body.mtl'),
        resources: [
            { uri: 'body.mtl', data: `newmtl body\nKd ${RED.join(' ')}\n` }
        ]
    }

    assert.deepEqual(await colorOf(model, []), linear(RED))
})

test('scenes get material files at every OBJ model and nowhere else', () => {
    const obj = objModel('a.obj', 'mtllib a.mtl')
    const step = { name: 'b.step', relativePath: 'b.step', format: 'step' }
    const file = materialFile('a.mtl', RED)
    const scene = {
        boardAssemblyModel: obj,
        components: [{ externalModel: obj }, { externalModel: null }],
        externalPlacements: [{ externalModel: step }]
    }
    const result = PcbScene3dModelMaterialFiles.attach(scene, [file, step])

    assert.deepEqual(result.boardAssemblyModel.relatedFiles, [file])
    assert.deepEqual(result.components[0].externalModel.relatedFiles, [file])
    assert.equal(result.components[1], scene.components[1])
    assert.equal(result.externalPlacements, scene.externalPlacements)
    assert.equal(obj.relatedFiles, undefined)
    assert.equal(PcbScene3dModelMaterialFiles.attach(scene, [step]), scene)
    assert.equal(PcbScene3dModelMaterialFiles.attach(null, [file]), null)
})

test('model archives hold only the material files that a model names', async () => {
    const scene = PcbScene3dModelMaterialFiles.attach(
        {
            externalPlacements: [
                {
                    designator: 'U1',
                    externalModel: objModel(
                        'models/a.obj',
                        'mtllib colors/body.mtl'
                    )
                }
            ]
        },
        [
            materialFile('other/colors/body.mtl', GREEN),
            materialFile('models/colors/body.mtl', RED)
        ]
    )
    const { archiveBytes, skippedEntries } =
        await PcbModelArchiveExporter.buildArchive({
            sceneDescription: scene,
            includeStitchedComponents: false
        })
    const files = unzipSync(archiveBytes)
    const materials = Object.keys(files).filter((name) => name.endsWith('.mtl'))

    assert.deepEqual(skippedEntries, [])
    assert.equal(materials.length, 1)
    assert.match(materials[0], /\/colors\/body\.mtl$/u)
    assert.match(strFromU8(files[materials[0]]), /Kd 0\.8 0\.1 0\.2/u)
})
