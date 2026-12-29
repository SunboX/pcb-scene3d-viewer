import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dGeometryWorkerClient } from '../src/PcbScene3dGeometryWorkerClient.mjs'
import { PcbScene3dNetHighlight } from '../src/PcbScene3dNetHighlight.mjs'
import { PcbScene3dNetHighlightPass } from '../src/PcbScene3dNetHighlightPass.mjs'
import { createDeferred } from './support/PcbScene3dRuntimeDeferredModelsHarness.mjs'

/** One tented via and copper with similar names on opposite faces. */
function board() {
    return {
        sourceFormat: 'kicad',
        board: {
            centerX: 100,
            centerY: 50,
            widthMil: 400,
            heightMil: 200,
            thicknessMil: 62
        },
        detail: {
            polygons: [
                {
                    netName: 'A',
                    layerId: 1,
                    points: [
                        { x: 0, y: 0 },
                        { x: 260, y: 0 },
                        { x: 0, y: 250 }
                    ]
                }
            ],
            tracks: [
                {
                    netName: 'A',
                    x1: 50,
                    y1: 50,
                    x2: 100,
                    y2: 50,
                    width: 10,
                    layerId: 1
                },
                {
                    selectionNetName: 'A',
                    x1: 100,
                    y1: 50,
                    x2: 150,
                    y2: 50,
                    width: 10,
                    layerId: 32
                },
                {
                    netName: 'a',
                    x1: 200,
                    y1: 50,
                    x2: 270,
                    y2: 50,
                    width: 10,
                    layerId: 1
                }
            ],
            vias: [
                {
                    netName: 'A',
                    x: 100,
                    y: 50,
                    diameter: 20,
                    holeDiameter: 10,
                    isTentingTop: true,
                    isTentingBottom: true
                }
            ]
        }
    }
}

/** Record the same targets, cameras and draw order that WebGL receives. */
function viewport() {
    return {
        autoClear: true,
        draws: [],
        target: null,
        domElement: { width: 800, height: 600, isConnected: true },
        /** @returns {number} Device pixels per CSS pixel. */
        getPixelRatio() {
            return 2
        },
        /** @returns {object|null} Current render target. */
        getRenderTarget() {
            return this.target
        },
        /** @param {object|null} target Offscreen mask or main buffer. */
        setRenderTarget(target) {
            this.target = target
        },
        /** @param {any} object Rendered scene or quad. @param {any} camera View camera. */
        render(object, camera) {
            object.updateMatrixWorld()
            this.draws.push({
                object,
                camera,
                target: this.target,
                clear: this.autoClear
            })
        }
    }
}

test('Both faces and the tented barrel move with the board while the rim stays in screen pixels', async (t) => {
    const { promise, resolve } = createDeferred()
    const highlight = new PcbScene3dNetHighlight(resolve, {
        workerFactory: null
    })
    t.after(() => highlight.dispose())
    const scene = board()
    const before = structuredClone(scene)
    const renderer = viewport()
    const camera = new THREE.PerspectiveCamera()
    const root = new THREE.Group()
    const draw = (visible = true) =>
        highlight.render(THREE, renderer, camera, root, scene, visible)
    draw()
    highlight.select('missing')
    draw()
    assert.equal(renderer.draws.length, 0)
    highlight.select('A')
    draw()
    await promise
    draw(false)
    assert.equal(renderer.draws.length, 0)
    draw()
    const [mask, veil, selected] = renderer.draws
    assert.ok(mask.target.isWebGLRenderTarget)
    assert.deepEqual(
        [veil.target, selected.target, veil.clear, selected.clear],
        [null, null, false, false]
    )
    assert.equal(selected.camera, camera)
    assert.equal(renderer.autoClear, true)
    assert.equal(selected.object.material.stencilFunc, THREE.EqualStencilFunc)
    assert.equal(selected.object.material.stencilRef, 0)
    assert.equal(veil.object.material.stencilWrite, false)
    const uniforms = selected.object.material.uniforms
    assert.equal(uniforms.opacity.value, 0.4)
    assert.equal(
        uniforms.core.value.getHex(THREE.LinearSRGBColorSpace),
        0x00dcff
    )
    assert.deepEqual(uniforms.pixel.value.toArray(), [2 / 800, 2 / 600])
    const bounds = new THREE.Box3().setFromObject(mask.object)
    assert.ok(bounds.min.x < -49 && bounds.max.x > 49 && bounds.max.x < 60)
    const reaches = []
    mask.object.traverse((mesh) => {
        if (!mesh.isMesh) return
        const box = new THREE.Box3().setFromObject(mesh)
        if (box.min.z < -30 && box.max.z > 30) reaches.push(mesh)
    })
    assert.ok(reaches.length)
    root.matrixWorld.makeRotationY(Math.PI)
    renderer.domElement.width = 1200
    draw()
    assert.equal(renderer.draws[3].object, mask.object)
    assert.deepEqual(mask.object.matrixWorld, root.matrixWorld)
    assert.equal(mask.target.width, 1200)
    assert.equal(uniforms.pixel.value.x, 2 / 1200)
    let freed = false
    mask.target.addEventListener('dispose', () => {
        freed = true
    })
    highlight.select('')
    assert.ok(freed)
    draw()
    assert.equal(renderer.draws.length, 6)
    assert.deepEqual(scene, before)
})

test('Visible parts clip the core and its rim, while the board can cover parts behind it', (t) => {
    const pass = new PcbScene3dNetHighlightPass(
        THREE,
        new THREE.Group(),
        () => {}
    )
    t.after(() => pass.dispose())
    const groups = new Map()
    const meshes = []
    for (const kind of [
        'board',
        'copper',
        'external-models',
        'static-bodies',
        'fallback-bodies'
    ]) {
        const mesh = new THREE.Mesh()
        groups.set(kind, new THREE.Group().add(mesh))
        meshes.push(mesh)
    }
    const assembly = new THREE.Mesh()
    assembly.userData.scene3dPlacementType = 'board-assembly'
    const hidden = new THREE.Mesh()
    hidden.visible = false
    groups.get('external-models').add(assembly, hidden)
    const renderer = viewport()
    renderer.render = () => {
        for (const [index, mesh] of meshes.entries()) {
            assert.equal(mesh.material.stencilWrite, true)
            assert.equal(mesh.material.stencilZPass, THREE.ReplaceStencilOp)
            assert.equal(mesh.material.stencilRef, index < 2 ? 0 : 1)
        }
        assert.equal(assembly.material.stencilRef, 0)
        assert.equal(hidden.material.stencilWrite, false)
    }
    pass.drawScene(
        renderer,
        new THREE.Scene(),
        new THREE.OrthographicCamera(),
        groups
    )
    for (const mesh of meshes) {
        assert.equal(mesh.material.stencilWrite, false)
        assert.equal(mesh.material.stencilZPass, THREE.KeepStencilOp)
        assert.equal(mesh.material.stencilRef, 0)
    }
})

test('A late worker result cannot replace the next selected net or dim a cleared board', async (t) => {
    const results = []
    const redraws = []
    const highlight = new PcbScene3dNetHighlight(() => redraws.push(true))
    t.after(() => highlight.dispose())
    t.mock.method(PcbScene3dGeometryWorkerClient.prototype, 'build', () => {
        const work = createDeferred()
        results.push(work)
        return work.promise
    })
    for (const name of ['A', 'a', '']) {
        highlight.select(name)
        highlight.render(THREE, viewport(), {}, {}, board(), true)
    }
    assert.equal(results.length, 2)
    let freed = 0
    for (const job of results.reverse()) {
        const mesh = new THREE.Mesh()
        mesh.geometry.addEventListener('dispose', () => freed++)
        job.resolve(new THREE.Group().add(mesh))
        await job.promise
    }
    assert.equal(freed, 2)
    assert.deepEqual(redraws, [])
})
