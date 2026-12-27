import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import { PcbScene3dExternalModelGroupLoader } from '../src/PcbScene3dExternalModelGroupLoader.mjs'
import { PcbScene3dGitLfsPointer } from '../src/PcbScene3dGitLfsPointer.mjs'
import {
    PcbAssemblyModelMeshLoader,
    PcbScene3dStepLoader
} from '../src/scene3d.mjs'

const POINTER = [
    'version https://git-lfs.github.com/spec/v1',
    'oid sha256:' + 'a1'.repeat(32),
    'size 40960',
    ''
].join('\n')
const REASON =
    'This file is a Git LFS pointer, not a 3D model. It stands for 40960 ' +
    'bytes kept by Git LFS; fetch them with "git lfs pull" and open the ' +
    'project again.'
const FORMATS = [
    'step',
    'stp',
    'wrl',
    'vrml',
    'stl',
    'obj',
    'gltf',
    'glb',
    '3mf'
]

/**
 * Builds a STEP loader whose importer must not be asked.
 * @returns {PcbScene3dStepLoader} STEP loader.
 */
function createStepLoader() {
    return new PcbScene3dStepLoader({
        stepWorkerFactory: null,
        importerLoader: async () => assert.fail('The importer got a pointer.')
    })
}

/**
 * Returns the failure of one attempt.
 * @param {() => Promise<unknown>} attempt Attempt that has to fail.
 * @returns {Promise<string>} Message of the failure.
 */
async function failureOf(attempt) {
    try {
        await attempt()
    } catch (error) {
        return error.message
    }
    return assert.fail('The pointer was accepted.')
}

/**
 * Builds the ways in which a host hands a file over.
 * @param {string} text File text.
 * @returns {object[]} Content fields of a model.
 */
function createContents(text) {
    const bytes = new TextEncoder().encode(text)
    return [
        { payloadText: text },
        { payloadBytes: bytes },
        { data: bytes },
        { file: new Blob([bytes]) }
    ]
}

for (const format of FORMATS) {
    const name = 'body.' + format
    const prefix = ['step', 'stp'].includes(format)
        ? 'STEP'
        : format.toUpperCase()
    const expected = prefix + ' import failed for ' + name + ': ' + REASON

    test(`The 3D view names a Git LFS pointer in place of a .${format} model`, async () => {
        for (const content of createContents(POINTER)) {
            assert.equal(
                await failureOf(() =>
                    PcbScene3dExternalModelGroupLoader.load(
                        THREE,
                        { name, format, ...content },
                        createStepLoader(),
                        '',
                        {
                            createModelLoader: () => ({
                                parse: () =>
                                    assert.fail('The loader got a pointer.')
                            })
                        }
                    )
                ),
                expected
            )
        }
    })

    test(`The export names a Git LFS pointer in place of a .${format} model`, async () => {
        for (const content of createContents(POINTER)) {
            assert.equal(
                await failureOf(() =>
                    new PcbAssemblyModelMeshLoader({
                        stepLoader: createStepLoader()
                    }).loadPlacement({
                        externalModel: { name, format, ...content }
                    })
                ),
                expected
            )
        }
    })
}

test('A fetched Git LFS pointer is named as well', async () => {
    for (const format of ['step', 'wrl', 'stl', '3mf']) {
        const message = await failureOf(() =>
            PcbScene3dExternalModelGroupLoader.load(
                THREE,
                {
                    name: 'body.' + format,
                    format,
                    resolvedUrl: 'https://models.example.invalid/body.' + format
                },
                createStepLoader(),
                '',
                { fetch: async () => new Response(POINTER) }
            )
        )
        assert.ok(message.endsWith(REASON), message)
    }
})

test('Files that only resemble a Git LFS pointer are not rejected', () => {
    const others = [
        '',
        'ISO-10303-21;\nEND-ISO-10303-21;\n',
        '#VRML V2.0 utf8\nGroup {}\n',
        'size 40960\n',
        POINTER.replace('version', 'note'),
        POINTER.replace(/^oid.*\n/mu, ''),
        POINTER.replace(/^size.*\n/mu, ''),
        '# ' + POINTER,
        POINTER + '#'.repeat(1024)
    ]
    for (const text of others) {
        assert.doesNotThrow(() => PcbScene3dGitLfsPointer.assertContent(text))
        assert.doesNotThrow(() =>
            PcbScene3dGitLfsPointer.assertContent(
                new TextEncoder().encode(text)
            )
        )
    }
})

test('A pointer of a checkout with other line ends is recognized', () => {
    assert.throws(
        () =>
            PcbScene3dGitLfsPointer.assertContent(
                POINTER.replaceAll('\n', '\r\n')
            ),
        { message: REASON }
    )
})

test('Large models are not read to look for a pointer', async () => {
    const file = {
        size: 1025,
        arrayBuffer: () => assert.fail('The file was read.')
    }
    await PcbScene3dGitLfsPointer.assertModel({ format: 'wrl', file })
    await PcbScene3dGitLfsPointer.assertModel({ format: 'wrl' })
    await PcbScene3dGitLfsPointer.assertModel(null)
})
