import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dController } from '../src/PcbScene3dController.mjs'
import { PcbScene3dShellRenderer } from '../src/PcbScene3dShellRenderer.mjs'
import { PcbScene3dTextBinding } from '../src/PcbScene3dTextBinding.mjs'
import { MarkupElement } from './helpers/MarkupTree.mjs'

const DOCUMENT_MODEL = {
    pcb: {
        boardOutline: { widthMil: 1200, heightMil: 800 },
        components: [{ designator: 'U1' }]
    },
    bom: [{ quantity: 1 }]
}

const SCENE_DESCRIPTION = {
    components: [
        {
            designator: 'U1',
            value: '10k',
            mountSide: 'top',
            rotationDeg: 0,
            positionMil: { x: 0, y: 0, z: 0 }
        }
    ],
    externalPlacements: []
}

/**
 * Creates a translation lookup whose language can be changed. Every text is
 * the message key behind the name of the language.
 * @param {string} language First language.
 * @returns {{ language: string, translate: (key: string) => string }}
 */
function createLanguage(language) {
    const lookup = {
        language,
        translate: (key) => '<' + lookup.language + '> "' + key + '"'
    }
    return lookup
}

/**
 * Renders the shell and mounts a controller with a runtime stand-in.
 * @param {{ translate: (key: string) => string }} lookup Translation lookup.
 * @param {object} [options] More controller options.
 * @returns {{ root: MarkupElement, controller: PcbScene3dController, hooks: any, calls: any[] }}
 */
function mount(lookup, options = {}) {
    const root = MarkupElement.parse(
        PcbScene3dShellRenderer.render(DOCUMENT_MODEL, lookup.translate)
    )
    const calls = []
    let hooks = null
    const controller = new PcbScene3dController(
        root.querySelector('[data-scene-3d-viewport]'),
        DOCUMENT_MODEL,
        {
            rootNode: root,
            translate: lookup.translate,
            sceneDescription: SCENE_DESCRIPTION,
            createRuntime: (_viewport, _description, runtimeHooks) => {
                calls.push('mount')
                hooks = runtimeHooks
                return {
                    setPreset: (name) => calls.push('preset ' + name),
                    setToggle: () => {},
                    setSelectedDesignator: () => {},
                    dispose: () => {}
                }
            },
            ...options
        }
    )
    return { root, controller, hooks, calls }
}

test('every text of the shell follows a change of the language', () => {
    const lookup = createLanguage('de')
    const root = MarkupElement.parse(
        PcbScene3dShellRenderer.render(DOCUMENT_MODEL, lookup.translate)
    )
    lookup.language = 'fr'
    PcbScene3dTextBinding.refresh(root, lookup.translate)
    // The controller writes the inspector.
    root.querySelector('.scene-3d__selection').innerHTML = ''

    const expected = MarkupElement.parse(
        PcbScene3dShellRenderer.render(DOCUMENT_MODEL, lookup.translate)
    )
    expected.querySelector('.scene-3d__selection').innerHTML = ''
    assert.deepEqual(root.readTexts(), expected.readTexts())
    assert.equal(root.querySelectorAll('[data-scene-3d-toggle]').length, 3)
})

test('the mounted view changes its language without a new scene', () => {
    const lookup = createLanguage('de')
    const { root, controller, hooks, calls } = mount(lookup)
    const host = new MarkupElement('div')
    controller.setAdjustmentHost(host)
    controller.setSelectedComponent('U1')
    hooks.setDiagnostics([])
    const toggle = root.querySelector('[data-scene-3d-toggle="copper"]')
    toggle.checked = false

    lookup.language = 'fr'
    controller.refreshTexts()

    const texts = [...root.readTexts(), ...host.readTexts()]
    assert.deepEqual(
        texts.filter((text) => text.includes('<de>')),
        []
    )
    assert.ok(texts.includes('<fr> "scene3d.pointerHint"'))
    assert.ok(texts.includes('<fr> "scene3d.value"'))
    assert.ok(texts.includes('10k'))
    assert.deepEqual(calls, ['mount'])
    assert.equal(root.querySelector('[data-scene-3d-toggle="copper"]'), toggle)
    assert.equal(toggle.checked, false)
})

test('the hint of the runtime changes its language, a finished message stays', () => {
    const lookup = createLanguage('de')
    const { root, controller, hooks } = mount(lookup)
    const node = root.querySelector('.scene-3d__diagnostics')

    hooks.setDiagnostics([lookup.translate('scene3d.pointerHint')])
    lookup.language = 'fr'
    controller.refreshTexts()
    assert.equal(node.textContent, '<fr> "scene3d.pointerHint"')

    hooks.setDiagnostics(['part-1.step is missing.', 'part-2.step is missing.'])
    lookup.language = 'de'
    controller.refreshTexts()
    assert.equal(
        node.textContent,
        'part-1.step is missing. part-2.step is missing.'
    )
})

test('the result of a download changes its language and keeps its numbers', async () => {
    const lookup = createLanguage('de')
    let result = {
        archiveName: 'board-models.zip',
        archiveBytes: new Uint8Array([1]),
        exportedEntries: [{}, {}],
        skippedEntries: [{}]
    }
    const { root, controller } = mount(lookup, {
        exportArchive: async () => {
            if (result instanceof Error) throw result
            return result
        },
        downloadArchive: () => {}
    })
    const node = root.querySelector('.scene-3d__diagnostics')
    const download = async () => {
        lookup.language = 'de'
        await root.querySelector('[data-scene-3d-export]').dispatch('click')
        const before = node.textContent
        lookup.language = 'fr'
        controller.refreshTexts()
        assert.equal(node.textContent, before.replaceAll('<de>', '<fr>'))
        return node.textContent.replaceAll(/<fr> "scene3d\.(\w+)"/gu, '$1')
    }

    assert.equal(
        await download(),
        'downloaded 2 modelFiles to board-models.zip. skipped 1 unresolved entry.'
    )
    result = { ...result, exportedEntries: [{}], skippedEntries: [] }
    assert.equal(
        await download(),
        'downloaded 1 modelFile to board-models.zip.'
    )
    result = { ...result, exportedEntries: [] }
    assert.equal(await download(), 'noModelsForExport')
    result = new Error('disk is full')
    assert.equal(await download(), 'exportFailed disk is full')
})

test('hosts can bind texts of their own, and unchanged texts are not written', () => {
    const label = MarkupElement.parse(
        '<label title="alt"' +
            PcbScene3dTextBinding.attribute({
                text: 'host.name',
                title: 'host.hint'
            }) +
            '><input type="checkbox" />alt</label>'
    )
    const root = new MarkupElement('div')
    root.childNodes.push(label)
    const writes = []
    const setAttribute = label.setAttribute.bind(label)
    label.setAttribute = (name, value) => {
        writes.push(name)
        setAttribute(name, value)
    }

    PcbScene3dTextBinding.refresh(root, (key) => 'neu ' + key)
    PcbScene3dTextBinding.refresh(root, (key) => 'neu ' + key)

    assert.deepEqual(root.readTexts(), ['title=neu host.hint', 'neu host.name'])
    assert.equal(label.childNodes[0].tagName, 'input')
    assert.deepEqual(writes, ['title'])
})

test('a disposed view and a missing node are left alone', () => {
    const { controller, hooks } = mount(createLanguage('de'))
    controller.dispose()
    assert.doesNotThrow(() => controller.refreshTexts())
    assert.doesNotThrow(() => hooks.setDiagnostics(['late message']))
    assert.doesNotThrow(() => PcbScene3dTextBinding.refresh(null, String))
})
