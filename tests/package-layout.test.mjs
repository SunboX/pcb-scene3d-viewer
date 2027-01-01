import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import test from 'node:test'

const root = new URL('../', import.meta.url)

/**
 * Checks whether a project-relative file exists.
 * @param {string} relativePath Project-relative file path.
 * @returns {Promise<boolean>}
 */
async function exists(relativePath) {
    try {
        await access(new URL(relativePath, root), constants.F_OK)
        return true
    } catch {
        return false
    }
}

test('required project files exist', async () => {
    const required = [
        'README.md',
        'AGENTS.md',
        'COMMERCIAL-LICENSE.md',
        'CONTRIBUTING.md',
        'package.json',
        'LICENSE',
        'LICENSES/AGPL-3.0-or-later.txt',
        'LICENSES/CC-BY-SA-4.0.txt',
        'LICENSES/LicenseRef-PolyForm-Noncommercial-1.0.0.txt',
        'REUSE.toml',
        'NOTICE.md',
        'docs/api.md',
        'docs/circuitjson.md',
        'docs/model-format.md',
        'docs/release-notes-v1.2.0.md',
        'docs/release-notes-v1.2.1.md',
        'docs/release-notes-v1.3.0.md',
        'docs/release-notes-v1.3.1.md',
        'docs/release-notes-v1.3.2.md',
        'docs/release-notes-v1.3.3.md',
        'docs/release-notes-v1.3.10.md',
        'docs/release-notes-v1.3.11.md',
        'docs/release-notes-v1.3.12.md',
        'docs/release-notes-v1.3.14.md',
        'docs/release-notes-v1.3.15.md',
        'docs/release-notes-v1.3.16.md',
        'docs/release-notes-v1.3.17.md',
        'docs/release-notes-v1.3.18.md',
        'docs/release-notes-v1.3.19.md',
        'docs/release-notes-v1.3.20.md',
        'docs/release-notes-v1.3.21.md',
        'docs/release-notes-v1.3.22.md',
        'docs/testing.md',
        'spec/library-scope.md',
        'scripts/benchmark-context-model-assets.mjs',
        'src/index.mjs',
        'src/scene3d.mjs',
        'src/CircuitJsonCadModelAssetResolver.mjs',
        'src/PcbScene3dCircuitJsonInput.mjs',
        'src/PcbScene3dCircuitJsonModelAsset.mjs',
        'src/PcbScene3dDescriptorSafeRecord.mjs',
        'src/PcbScene3dController.mjs',
        'src/PcbScene3dRuntime.mjs',
        'src/PcbScene3dExternalModels.mjs',
        'src/PcbScene3dFacetedModelGroupBuilder.mjs',
        'src/PcbModelArchiveSourceBundle.mjs',
        'src/PcbScene3dModelContent.mjs',
        'src/PcbScene3dModelFetchPolicy.mjs',
        'src/PcbScene3dModelIdentity.mjs',
        'src/PcbScene3dStepImporterLoader.mjs',
        'src/PcbScene3dStepLoader.mjs',
        'src/PcbScene3dShellRenderer.mjs',
        'src/styles/scene3d.css'
    ]

    for (const relativePath of required) {
        assert.equal(
            await exists(relativePath),
            true,
            'Missing file: ' + relativePath
        )
    }
})

test('package exports public entrypoints', async () => {
    const raw = await readFile(new URL('package.json', root), 'utf8')
    const pkg = JSON.parse(raw)

    assert.equal(pkg.name, 'pcb-scene3d-viewer')
    assert.equal(pkg.version, '2.2.33')
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.24.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.25.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.26.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.27.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.28.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.29.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.30.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.32.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.33.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.23.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.22.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.21.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.19.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.18.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.17.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.16.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.15.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.14.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.13.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.12.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.11.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.10.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.9.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.7.md'))
    assert.ok(pkg.files.includes('docs/release-notes-v2.2.6.md'))
    assert.equal(pkg.dependencies.three, '0.188.0')
    assert.equal(pkg.type, 'module')
    assert.equal(pkg.exports['.'], './src/index.mjs')
    assert.equal(pkg.exports['./scene3d'], './src/scene3d.mjs')
    assert.equal(
        pkg.exports['./styles/scene3d.css'],
        './src/styles/scene3d.css'
    )
    assert.equal(
        pkg.repository.url,
        'git+https://github.com/SunboX/pcb-scene3d-viewer.git'
    )
    assert.equal(pkg.dependencies['circuitjson-toolkit'], '^1.4.20')
    assert.equal(pkg.dependencies.trislate, '^1.3.0')
    assert.equal(pkg.dependencies.earcut, '3.0.2')
    assert.equal(pkg.files.includes('docs/circuitjson.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.2.0.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.2.1.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.2.2.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.0.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.1.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.2.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.3.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.10.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.11.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.12.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.14.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.15.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.16.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.17.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.18.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.19.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.20.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.21.md'), true)
    assert.equal(pkg.files.includes('docs/release-notes-v1.3.22.md'), true)
    assert.equal(pkg.files.includes('REUSE.toml'), true)
    assert.equal(pkg.scripts.test, 'node --test')
    assert.equal(
        pkg.scripts['benchmark:context-assets'],
        'node scripts/benchmark-context-model-assets.mjs'
    )
})

/**
 * The workflow publishes without anyone confirming it, so a release has to pass
 * the tests first, and nothing may be published from a branch.
 * npm compares the repository address with the repository of the workflow.
 */
test('releases reach npm only tested and only from a version tag', async () => {
    const pkg = JSON.parse(
        await readFile(new URL('package.json', root), 'utf8')
    )
    const workflow = await readFile(
        new URL('.github/workflows/publish.yml', root),
        'utf8'
    )
    const [testPart, publishPart] = workflow.split(/^ {4}publish:$/m)

    assert.equal(
        pkg.repository.url,
        'git+https://github.com/SunboX/pcb-scene3d-viewer.git'
    )
    assert.match(testPart, /^ {4}release:\n {8}types: \[published\]$/m)
    assert.match(testPart, /^ {4}cancel-in-progress: false\n {4}queue: max$/m)
    assert.match(testPart, /^ {14}run: npm test$/m)
    assert.doesNotMatch(testPart, /id-token/)
    assert.match(publishPart, /^ {8}needs: test$/m)
    assert.match(publishPart, /^ {8}if: github\.ref_type == 'tag'$/m)
    assert.match(publishPart, /^ {12}id-token: write$/m)
    assert.match(
        publishPart,
        /const expected = 'v' \+ pkg\.version.*process\.exit\(1\)/
    )
    assert.match(publishPart, /^ {18}fetch-depth: 0$/m)
    assert.match(
        publishPart,
        /!= "\$\(git tag --list 'v\*' --sort=-version:refname \| head -n 1\)" \]; then\n {22}OPTIONS=\(--tag older\)$/m
    )
    assert.match(
        publishPart,
        /^ {18}if ! npm publish "\$\{OPTIONS\[@\]\}"; then$/m
    )
    assert.doesNotMatch(workflow, /secrets\./)
})
