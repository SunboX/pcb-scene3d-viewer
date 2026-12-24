import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dGeometryStages } from '../src/PcbScene3dGeometryStages.mjs'

const THREE = { name: 'three' }
const SCENE = { board: { widthMil: 100 } }

/**
 * Creates a geometry client whose stages are ready as soon as it is their turn.
 * @param {boolean} isRunning Whether a worker computes beside the page.
 * @param {(kind: string) => object} [compute] Result of a stage.
 * @returns {{ isRunning: boolean, requests: object[], build: Function }}
 */
function createClient(isRunning, compute = (kind) => ({ kind })) {
    const requests = []
    return {
        isRunning,
        requests,
        build: async (turn, kind, scene, onProgress) => {
            requests.push({ kind, scene, onProgress })
            const geometry = compute(kind)
            return { ...geometry, THREE: await turn }
        }
    }
}

/** @returns {{ observer: (stage: string) => string }} Progress that names its observers. */
const createProgress = () => ({ observer: (stage) => 'observer of ' + stage })

/**
 * Tells whether a promise settles without anything else happening.
 * @param {Promise<any>} promise Promise.
 * @returns {Promise<boolean>}
 */
async function isSettled(promise) {
    let settled = false
    promise.then(
        () => (settled = true),
        () => (settled = true)
    )
    await new Promise((resolve) => setImmediate(resolve))
    return settled
}

test('a worker gets the board and the copper right at the start', async () => {
    const client = createClient(true)
    const stages = new PcbScene3dGeometryStages(client, SCENE, createProgress())

    assert.deepEqual(client.requests, [
        { kind: 'board', scene: SCENE, onProgress: 'observer of board' },
        { kind: 'copper', scene: SCENE, onProgress: 'observer of copper' }
    ])
    assert.equal(stages.isStarted('copper'), true)
    assert.equal(await isSettled(stages.get('board')), false)

    stages.allow('board', THREE)
    assert.deepEqual(await stages.get('board'), { kind: 'board', THREE })
    assert.equal(await isSettled(stages.get('copper')), false)

    stages.allow('copper', THREE)
    assert.deepEqual(await stages.get('copper'), { kind: 'copper', THREE })
    assert.equal(client.requests.length, 2)
})

test('without a worker the copper starts when it is needed', async () => {
    const client = createClient(false)
    const stages = new PcbScene3dGeometryStages(client, SCENE, createProgress())
    const kinds = () => client.requests.map(({ kind }) => kind)

    assert.deepEqual(kinds(), ['board'])
    stages.allow('copper', THREE)
    assert.equal(stages.isStarted('copper'), false)
    assert.deepEqual(await stages.get('copper'), { kind: 'copper', THREE })
    assert.deepEqual(kinds(), ['board', 'copper'])
})

test('a stage that fails ahead tells whoever needs it', async (t) => {
    const unhandled = t.mock.fn()
    process.on('unhandledRejection', unhandled)
    try {
        const stages = new PcbScene3dGeometryStages(
            createClient(true, (kind) => {
                if (kind === 'copper') throw new Error('Out of copper.')
                return { kind }
            }),
            SCENE,
            createProgress()
        )
        await new Promise((resolve) => setImmediate(resolve))
        await assert.rejects(stages.get('copper'), /Out of copper\./)
        assert.equal(unhandled.mock.callCount(), 0)
    } finally {
        process.off('unhandledRejection', unhandled)
    }
})
