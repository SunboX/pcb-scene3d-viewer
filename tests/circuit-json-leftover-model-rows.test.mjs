import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonCadModelAssetResolver,
    CircuitJsonLeftoverModelRows,
    PcbScene3dCircuitJsonAdapter
} from '../src/scene3d.mjs'

/**
 * Builds a board with one part and its model rows.
 * @param {string[]} references Model references of the part, in file order.
 * @returns {object[]}
 */
function board(references) {
    return [
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 0, y: 0 },
            width: 20,
            height: 20,
            thickness: 1.6
        },
        {
            type: 'source_component',
            source_component_id: 'source',
            name: 'X1'
        },
        {
            type: 'pcb_component',
            pcb_component_id: 'part',
            source_component_id: 'source',
            center: { x: 1, y: 2 },
            width: 4,
            height: 4,
            layer: 'top',
            rotation: 0
        },
        ...references.map((reference, index) => ({
            type: 'cad_component',
            cad_component_id: `row-${index}`,
            pcb_component_id: 'part',
            source_component_id: 'source',
            position: { x: 1, y: 2, z: 0.8 },
            model_offset: { x: index, y: 0, z: 0 },
            model_step_url: reference,
            model_asset: {
                project_relative_path: reference,
                url: reference,
                mimetype: 'model/step'
            }
        }))
    ]
}

/**
 * Builds one file as the sessions of a host describe it.
 * @param {string} relativePath Place of the file in the project.
 * @returns {object}
 */
function file(relativePath) {
    return {
        name: relativePath.split('/').at(-1),
        relativePath,
        format: 'step',
        data: new Uint8Array([1])
    }
}

/**
 * Tells which model references of the part get a file.
 * @param {string[]} references Model references of the part.
 * @param {object[]} sessionAssets Files of the session.
 * @returns {string[]}
 */
function shown(references, sessionAssets) {
    return PcbScene3dCircuitJsonAdapter.build(board(references), {
        sessionAssets
    })
        .externalPlacements.filter((placement) => placement.externalModel.data)
        .map((placement) => placement.externalModel.sourceUrl)
}

test('a part shows a model once when an old row names the same file without its folder', () => {
    const files = [file('models/header/fake-header.step')]
    const old = 'fake-header.step'
    const current = 'models/header/fake-header.step'

    assert.deepEqual(shown([old, current], files), [current])
    assert.deepEqual(shown([current, old], files), [current])
})

test('an old row that only shares a file name does not add a second model', () => {
    const files = [
        file('archive/fake-switch-old.step'),
        file('models/fake-switch.step')
    ]

    assert.deepEqual(
        shown(['fake-switch-old.step', 'models/fake-switch.step'], files),
        ['models/fake-switch.step']
    )
})

test('a file name alone still finds the model of a part without a better row', () => {
    const files = [file('models/header/fake-header.step')]

    assert.deepEqual(shown(['fake-header.step'], files), ['fake-header.step'])
    assert.deepEqual(
        shown(['fake-header.step', 'models/missing.step'], files),
        ['fake-header.step']
    )
})

test('a single opened file belongs to the row that names a folder', () => {
    const files = [file('fake-header.step')]
    const old = 'fake-header.step'
    const current = 'models/header/fake-header.step'

    assert.deepEqual(shown([old, current], files), [current])
    assert.deepEqual(shown([current, old], files), [current])
})

test('a file beside the board belongs to the row that points there', () => {
    const files = [file('project/fake-header.step')]

    assert.deepEqual(
        shown(
            ['project/models/fake-header.step', 'project/fake-header.step'],
            files
        ),
        ['project/fake-header.step']
    )
})

test('a board in a sub-folder of its project shows moved models once', () => {
    const files = [file('project/models/fake-header.step')]
    const old = 'project/backup/fake-header.step'
    const current = 'project/backup/models/fake-header.step'

    assert.deepEqual(shown([old, current], files), [current])
})

test('parts keep all models that lie where their rows point', () => {
    const files = [
        file('fake-cap.step'),
        file('models/fake-body.step'),
        file('models/fake-header.step')
    ]

    assert.deepEqual(shown(['fake-cap.step', 'models/fake-body.step'], files), [
        'fake-cap.step',
        'models/fake-body.step'
    ])
    // One file can stand in several places of a part.
    assert.deepEqual(
        shown(['models/fake-header.step', 'models/fake-header.step'], files),
        ['models/fake-header.step', 'models/fake-header.step']
    )
    // So does a file that several library names stand for.
    const library = {
        ...file('downloads/fake-body.step'),
        aliases: ['${LIB_A}/fake-body.wrl', '${LIB_B}/fake-body.step']
    }
    assert.deepEqual(
        shown(['${LIB_A}/fake-body.wrl', '${LIB_B}/fake-body.step'], [library]),
        ['${LIB_A}/fake-body.wrl', '${LIB_B}/fake-body.step']
    )
})

test('separately opened files of one part stay together', () => {
    const files = [file('fake-cap.step'), file('fake-body.step')]
    const references = ['fake-cap.step', 'models/fake-body.step']

    assert.deepEqual(shown(references, files), references)
})

test('an old model row leaves the part itself as it is', () => {
    const files = [file('models/fake-header.step')]
    const current = 'models/fake-header.step'
    const components = (references) =>
        PcbScene3dCircuitJsonAdapter.build(board(references), {
            sessionAssets: files
        }).components

    assert.deepEqual(components(['fake-header.step', current]), [
        ...components([current])
    ])
    assert.deepEqual(components([current, 'fake-header.step']), [
        ...components([current])
    ])
})

test('files that only have a name are known by it', () => {
    const files = [
        { name: 'models/fake-header.step', data: new Uint8Array([1]) }
    ]

    assert.deepEqual(
        shown(['fake-header.step', 'models/fake-header.step'], files),
        ['models/fake-header.step']
    )
})

test('rows of different parts do not replace each other', () => {
    const rows = board(['fake-header.step', 'models/fake-header.step'])
    rows.push({
        ...rows.find((row) => row.type === 'pcb_component'),
        pcb_component_id: 'other-part',
        center: { x: 5, y: 5 }
    })
    rows.find((row) => row.cad_component_id === 'row-0').pcb_component_id =
        'other-part'

    const { externalPlacements } = PcbScene3dCircuitJsonAdapter.build(rows, {
        sessionAssets: [file('models/fake-header.step')]
    })
    assert.equal(externalPlacements.length, 2)
    assert.ok(
        externalPlacements.every(({ externalModel }) => externalModel.data)
    )
})

test('a row can name the place of its file beside a download address', () => {
    const rows = board(['fake-header.step', 'models/fake-header.step'])
    rows.at(-1).model_step_url = 'https://models.invalid/a1b2'

    const { externalPlacements } = PcbScene3dCircuitJsonAdapter.build(rows, {
        sessionAssets: [file('models/fake-header.step')]
    })
    assert.deepEqual(
        externalPlacements.map(({ externalModel }) => externalModel.sourceUrl),
        ['https://models.invalid/a1b2']
    )
})

test('hosts can find the rows that a scene leaves out', () => {
    const rows = board([
        'fake-header.step',
        'models/fake-header.step',
        'missing.step'
    ]).filter((row) => row.type === 'cad_component')
    const matcher = (sessionAssets, documentAssets) =>
        CircuitJsonCadModelAssetResolver.withSessionAssetResolver(
            { sessionAssets },
            documentAssets
        ).modelRowMatcher
    const files = [file('models/fake-header.step')]

    for (const findModel of [matcher(files), matcher([], files)]) {
        assert.deepEqual(
            [...CircuitJsonLeftoverModelRows.find(rows, findModel)],
            [rows[0]]
        )
    }
    // Without files, nothing tells the rows apart.
    assert.equal(CircuitJsonLeftoverModelRows.find(rows, matcher([])).size, 0)
    assert.equal(CircuitJsonLeftoverModelRows.find(rows).size, 0)
})
