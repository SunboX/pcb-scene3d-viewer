import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonCadModelAssetResolver } from '../src/scene3d.mjs'
import { CircuitJsonModelPathRelocation } from '../src/CircuitJsonModelPathRelocation.mjs'

/**
 * Builds one session companion asset with a project-relative path.
 * @param {string} relativePath Project-relative asset path.
 * @returns {{ name: string, relativePath: string, file: Uint8Array, format: string }}
 */
function companion(relativePath) {
    return {
        name: relativePath.split('/').pop(),
        relativePath,
        file: new Uint8Array([0x53, 0x54, 0x45, 0x50]),
        format: 'step'
    }
}

/**
 * Resolves one authored model path against session companions.
 * @param {string} authoredPath Authored project-relative model path.
 * @param {object[]} sessionAssets Session companion assets.
 * @returns {unknown}
 */
function resolve(authoredPath, sessionAssets) {
    const options = CircuitJsonCadModelAssetResolver.withSessionAssetResolver({
        sessionAssets
    })
    return options.modelUrlResolver(authoredPath, {
        format: 'step',
        cadComponent: {
            model_asset: {
                project_relative_path: authoredPath,
                url: authoredPath
            }
        }
    })
}

test('CircuitJsonModelPathRelocation keeps the longest tail and the nearest enclosing directory first', () => {
    assert.deepEqual(
        CircuitJsonModelPathRelocation.candidates('root/copy/models/a.step'),
        [
            'copy/models/a.step',
            'root/models/a.step',
            'models/a.step',
            'root/copy/a.step',
            'root/a.step',
            'a.step'
        ]
    )
})

test('CircuitJsonModelPathRelocation never relocates URLs, absolute or traversing paths', () => {
    assert.deepEqual(
        CircuitJsonModelPathRelocation.candidates(
            'https://assets.invalid/models/a.step'
        ),
        []
    )
    assert.deepEqual(
        CircuitJsonModelPathRelocation.candidates('/models/a.step'),
        []
    )
    assert.deepEqual(
        CircuitJsonModelPathRelocation.candidates('root/../models/a.step'),
        []
    )
})

test('CircuitJsonCadModelAssetResolver finds models kept in an enclosing project directory', () => {
    const projectModel = companion('demo/board/models/parts/body.step')
    const resolved = resolve(
        'demo/board/snapshots/copy-01/models/parts/body.step',
        [companion('demo/board/other/body.step'), projectModel]
    )

    assert.equal(resolved, projectModel)
})

test('CircuitJsonCadModelAssetResolver prefers exact model paths over relocations', () => {
    const exactModel = companion('demo/snapshots/copy-01/models/body.step')
    const resolved = resolve('demo/snapshots/copy-01/models/body.step', [
        companion('demo/models/body.step'),
        exactModel
    ])

    assert.equal(resolved, exactModel)
})

test('CircuitJsonCadModelAssetResolver never picks an ambiguous relocation target', () => {
    const resolved = resolve('demo/snapshots/copy-01/models/body.step', [
        companion('demo/models/body.step'),
        { ...companion('demo/models/body.step'), file: new Uint8Array([9]) }
    ])

    assert.equal(resolved, null)
})

test('CircuitJsonCadModelAssetResolver leaves unresolvable models to the caller', () => {
    const options = CircuitJsonCadModelAssetResolver.withSessionAssetResolver({
        sessionAssets: [companion('demo/models/other.step')],
        modelUrlResolver: (url) => ({ fallback: url })
    })

    assert.deepEqual(
        options.modelUrlResolver('demo/copy/models/body.step', {
            format: 'step'
        }),
        { fallback: 'demo/copy/models/body.step' }
    )
})
