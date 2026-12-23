import assert from 'node:assert/strict'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import * as THREE from 'three'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryTransfer } from '../src/PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dGeometryWorkerClient } from '../src/PcbScene3dGeometryWorkerClient.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'

const { material, meshes } = MeshFixtures

/**
 * Builds a mesh that is drawn at many places.
 * @param {number} count Number of places.
 * @returns {any}
 */
function createInstances(count) {
    const mesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(6, 4, 1),
        material(0xcc9933),
        count + 5
    )
    const place = new THREE.Matrix4()
    for (let index = 0; index < count; index += 1) {
        mesh.setMatrixAt(
            index,
            place
                .makeRotationZ(index * 0.7)
                .setPosition(index * 10, -index, index / 3)
        )
    }
    mesh.count = count
    mesh.name = 'pads'
    mesh.renderOrder = 3
    mesh.position.set(1, 2, 3)
    return mesh
}

/**
 * Sends an object tree through the same copy as a message between threads.
 * @param {any} root Object tree.
 * @returns {any}
 */
function send(root) {
    const { payload, transferables } =
        PcbScene3dGeometryTransfer.serialize(root)
    return PcbScene3dGeometryTransfer.deserialize(
        THREE,
        structuredClone(payload, { transfer: transferables })
    )
}

/**
 * Creates a board with rows of equal pads and vias.
 * @returns {object}
 */
function createScene() {
    const places = Array.from({ length: 40 }, (_, index) => ({
        x: (index % 10) * 60 - 270,
        y: Math.floor(index / 10) * 60 - 90
    }))
    return {
        sourceFormat: 'kicad',
        coordinateSystem: 'board',
        board: {
            widthMil: 700,
            heightMil: 400,
            thicknessMil: 62,
            centerX: 0,
            centerY: 0,
            segments: []
        },
        detail: {
            pads: places.map(({ x, y }) => ({
                x,
                y,
                holeDiameter: 20,
                plated: true,
                sizeTopX: 36,
                sizeTopY: 36,
                sizeBottomX: 36,
                sizeBottomY: 36,
                shapeTop: 1,
                shapeBottom: 1
            })),
            vias: places.map(({ x, y }) => ({
                x: x + 30,
                y: y + 30,
                diameter: 20,
                holeDiameter: 10
            })),
            silkscreen: {}
        }
    }
}

/**
 * Creates a worker that answers nothing and keeps its messages.
 * @returns {{ messages: object[], isTerminated: boolean, worker: object }}
 */
function createSilentWorker() {
    const record = { messages: [], isTerminated: false }
    record.worker = {
        addEventListener() {},
        postMessage: (message) => record.messages.push(message),
        terminate() {
            record.isTerminated = true
        }
    }
    return record
}

test('instances arrive at the same places', () => {
    const source = createInstances(30)
    const places = source.instanceMatrix.array.slice()
    const received = send(new THREE.Group().add(source)).children[0]
    assert.ok(received.isInstancedMesh)
    assert.equal(received.count, 30)
    assert.deepEqual(received.instanceMatrix.array, places)
    assert.equal(received.instanceMatrix.itemSize, 16)
    assert.equal(received.name, 'pads')
    assert.equal(received.renderOrder, 3)
    assert.deepEqual(received.position.toArray(), [1, 2, 3])

    // A ray finds a single one of them.
    received.parent.updateMatrixWorld(true)
    const [hit] = new THREE.Raycaster(
        new THREE.Vector3(71, -5, 100),
        new THREE.Vector3(0, 0, -1)
    ).intersectObject(received)
    assert.equal(hit.instanceId, 7)
})

test('instances that differ in more than their places are not sent', () => {
    const colorful = createInstances(3)
    colorful.setColorAt(0, new THREE.Color(0xff0000))
    assert.throws(
        () => PcbScene3dGeometryTransfer.serialize(colorful),
        /places only/
    )
})

test('instances are released with their geometry and material', () => {
    const mesh = createInstances(3)
    const released = []
    for (const resource of [mesh, mesh.geometry, mesh.material]) {
        resource.addEventListener('dispose', () => released.push(resource))
    }
    PcbScene3dGeometryTransfer.dispose(new THREE.Group().add(mesh))
    assert.deepEqual(
        new Set(released),
        new Set([mesh, mesh.geometry, mesh.material])
    )
})

test('pads and vias of a worker are the same instances as without one', async () => {
    const scene = createScene()
    const client = new PcbScene3dGeometryWorkerClient({
        workerFactory: () => {
            const worker = new Worker(
                new URL(
                    './support/PcbScene3dGeometryWorkerThread.mjs',
                    import.meta.url
                )
            )
            return {
                addEventListener: (type, listener) =>
                    worker.on(type, (data) =>
                        listener(type === 'message' ? { data } : data)
                    ),
                postMessage: (data) => worker.postMessage(data),
                terminate: () => worker.terminate()
            }
        },
        threeModuleUrl: import.meta.resolve('three')
    })
    const describe = (root) =>
        meshes(root).map((mesh) => ({
            name: mesh.name,
            count: mesh.count,
            places: mesh.instanceMatrix && [...mesh.instanceMatrix.array],
            positions: [...mesh.geometry.attributes.position.array]
        }))
    try {
        // The second stage is built of the scene that the worker already has.
        for (const kind of ['board', 'copper']) {
            const expected = PcbScene3dGeneratedGeometryBuilder.build(
                THREE,
                kind,
                scene
            )
            const actual = await client.build(THREE, kind, scene)
            assert.deepEqual(describe(actual), describe(expected))
            assert.ok(
                meshes(actual).some((mesh) => mesh.count === 40),
                kind
            )
        }
    } finally {
        client.dispose()
    }
})

test('a worker gets each scene only once', async () => {
    const record = createSilentWorker()
    const client = new PcbScene3dGeometryWorkerClient({
        workerFactory: () => record.worker
    })
    const [first, second] = [createScene(), createScene()]
    assert.equal(client.isRunning, false)
    const builds = [
        client.build(THREE, 'board', first),
        client.build(THREE, 'copper', first),
        client.build(THREE, 'board', second)
    ]
    assert.equal(client.isRunning, true)
    assert.deepEqual(
        record.messages.map(({ kind, sceneDescription }) => [
            kind,
            Boolean(sceneDescription)
        ]),
        [
            ['board', true],
            ['copper', false],
            ['board', true]
        ]
    )
    client.dispose()
    assert.equal(client.isRunning, false)
    assert.equal(record.isTerminated, true)
    for (const build of builds) {
        await assert.rejects(build, { name: 'AbortError' })
    }
})

test('nothing runs beside the caller when workers are not available', async () => {
    const client = new PcbScene3dGeometryWorkerClient({ workerFactory: null })
    const board = await client.build(THREE, 'board', createScene())
    assert.ok(board.children.length > 0)
    assert.equal(client.isRunning, false)
})

test('a worker gets no artwork apart from the fills that hide copper', () => {
    const scene = createScene()
    const fills = [{ x1: 0, y1: 0, x2: 50, y2: 20 }]
    const embeddedFonts = [{ name: 'Example', payload: new Uint8Array(9) }]
    scene.components = [{ designator: 'U1' }]
    scene.externalPlacements = [{ designator: 'U1' }]
    scene.boardAssemblyModel = { payload: new Uint8Array(9) }
    scene.texts = [{ value: 'MARK', layer: 'F.Mask' }]
    Object.assign(scene.detail, {
        silkscreen: {
            top: { fills, tracks: [{}], texts: [{}], drillCutouts: [[]] },
            bottom: { arcs: [{}] }
        },
        paste: { top: { fills } },
        embeddedFonts
    })
    const { detail, ...input } =
        PcbScene3dGeneratedGeometryBuilder.workerInput(scene)
    assert.deepEqual(input, {
        board: scene.board,
        texts: scene.texts,
        sourceFormat: 'kicad',
        coordinateSystem: 'board',
        boardAssemblyModel: true
    })
    assert.deepEqual(detail, {
        pads: scene.detail.pads,
        vias: scene.detail.vias,
        silkscreen: { top: { fills }, bottom: { fills: undefined } }
    })
    // The scene itself keeps everything.
    assert.equal(scene.detail.embeddedFonts, embeddedFonts)
})
