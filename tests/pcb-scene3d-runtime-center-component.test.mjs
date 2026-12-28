import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { PcbScene3dController } from '../src/PcbScene3dController.mjs'
import { PcbScene3dRuntime } from '../src/PcbScene3dRuntime.mjs'
import { PcbScene3dSurfaceStack } from '../src/PcbScene3dSurfaceStack.mjs'

/**
 * Creates one chip on the top side of the board.
 * @param {string} designator Component designator.
 * @param {number} x Horizontal position.
 * @param {number} y Vertical position.
 * @returns {object}
 */
function createChip(designator, x, y) {
    return {
        designator,
        mountSide: 'top',
        rotationDeg: 0,
        positionMil: { x, y, z: 46 },
        boardPositionMil: { x, y, z: 46 },
        body: {
            family: 'chip',
            sizeMil: { width: 60, depth: 40, height: 30 }
        }
    }
}

const SCENE = {
    board: {
        widthMil: 2400,
        heightMil: 1600,
        centerX: 0,
        centerY: 0,
        thicknessMil: 62,
        segments: []
    },
    components: [createChip('R1', 700, 400), createChip('R2', -900, -300)],
    detail: { silkscreen: {}, tracks: [], arcs: [], pads: [], vias: [] },
    externalPlacements: []
}

/**
 * Canvas stand-in with everything the real OrbitControls ask for.
 */
class FakeCanvas extends EventTarget {
    style = {}
    clientWidth = 960
    clientHeight = 560
    ownerDocument = new EventTarget()

    /** @returns {EventTarget} */
    getRootNode() {
        return this.ownerDocument
    }

    /** @returns {{ left: number, top: number, width: number, height: number }} */
    getBoundingClientRect() {
        return { left: 0, top: 0, width: 960, height: 560 }
    }

    /** @returns {void} */
    remove() {}
}

/**
 * Renderer stand-in without WebGL.
 */
class FakeRenderer {
    domElement = new FakeCanvas()

    /** @returns {void} */
    setPixelRatio() {}

    /** @returns {void} */
    setSize() {}

    /** @returns {void} */
    render() {}

    /** @returns {void} */
    dispose() {}
}

/**
 * Runs one test with the real Three.js camera, scene and controls.
 * @param {(view: { runtime: PcbScene3dRuntime, controls: any, runFrame: () => void, settle: () => Promise<void> }) => Promise<void>} run Test body.
 * @param {object} [scene] Scene description.
 * @param {object} [viewport] Mutable viewport size for fitting and resizing.
 * @returns {Promise<void>}
 */
async function withRuntime(run, scene = SCENE, viewport = null) {
    const { window: originalWindow, document: originalDocument } = globalThis
    let frames = []
    let time = 0
    let controls = null

    globalThis.window = Object.assign(new EventTarget(), {
        devicePixelRatio: 1,
        requestAnimationFrame: (callback) => frames.push(callback),
        cancelAnimationFrame: () => {}
    })
    globalThis.document = {}
    const runFrame = () => {
        time += 40
        frames.splice(0).forEach((frame) => frame(time))
    }
    const settle = async () => {
        for (let round = 0; round < 40; round += 1) {
            runFrame()
            await new Promise((resolve) => setImmediate(resolve))
        }
    }
    const runtime = new PcbScene3dRuntime(
        {
            getBoundingClientRect: () =>
                viewport ?? { width: 960, height: 560 },
            replaceChildren() {}
        },
        scene,
        {
            fitToView: Boolean(viewport),
            geometryWorkerOptions: { workerFactory: null },
            loadRuntimeModules: async () => ({
                THREE: { ...THREE, WebGLRenderer: FakeRenderer },
                OrbitControls: class extends OrbitControls {
                    /** @param {any} camera @param {any} canvas */
                    constructor(camera, canvas) {
                        super(camera, canvas)
                        controls = this
                    }
                }
            })
        }
    )

    try {
        await settle()
        runtime.setToggle('fallback-bodies', true)
        await run({ runtime, controls, runFrame, settle })
    } finally {
        runtime.dispose()
        globalThis.window = originalWindow
        globalThis.document = originalDocument
    }
}

/**
 * Measures how far a scene point lies from the middle of the view.
 * @param {any} camera Three.js camera.
 * @param {[number, number, number]} point World position.
 * @returns {number}
 */
function distanceFromMiddle(camera, point) {
    camera.updateMatrixWorld(true)
    const { x, y } = new THREE.Vector3(...point).project(camera)
    return Math.hypot(x, y)
}

// Middle of the bodies. The scene mirrors the vertical axis.
const R1 = [700, -400, 46]
const R2 = [-900, 300, 46]

/**
 * Quantize the depth of a world point as in a 24-bit WebGL depth buffer.
 * @param {THREE.PerspectiveCamera} camera Active view.
 * @param {THREE.Vector3} point World position.
 * @returns {number} Depth code.
 */
function depthCode(camera, point) {
    const z = point.clone().project(camera).z
    assert.ok(z > -1 && z < 1, 'point lies between the clipping planes')
    return Math.round(((z + 1) / 2) * (2 ** 24 - 1))
}

test('Zooming out keeps the mask in front of the substrate on both sides', async () => {
    await withRuntime(async ({ controls, runtime, settle }) => {
        const camera = controls.object
        const direction = camera.position.clone().normalize()
        for (const sign of [1, -1]) {
            for (const distance of [12000, controls.maxDistance]) {
                camera.position.copy(direction).multiplyScalar(distance)
                camera.position.z *= sign
                controls.update()
                await settle()
                camera.updateMatrixWorld()
                // Sample two surfaces along the same ray near the far corner.
                const core = new THREE.Vector3(-1100, 700, sign * 31)
                const ray = camera.position.clone().sub(core)
                const mask = core
                    .clone()
                    .addScaledVector(
                        ray,
                        PcbScene3dSurfaceStack.mask / Math.abs(ray.z)
                    )
                assert.ok(
                    depthCode(camera, core) - depthCode(camera, mask) >= 8
                )
            }
        }

        for (const preset of ['top', 'bottom']) {
            runtime.setPreset(preset)
            assert.ok(camera.isOrthographicCamera)
            assert.equal(camera.near, 10)
        }
        runtime.setPreset('isometric')
        assert.ok(camera.near > 10)
        camera.position.set(0, 0, controls.minDistance)
        controls.update()
        await settle()
        camera.updateMatrixWorld()
        depthCode(camera, new THREE.Vector3(0, 0, 31))
        assert.ok(camera.near < controls.minDistance - 61)
    })
})

test('A component moved toward the eye stays in front of the near plane', async () => {
    await withRuntime(async ({ controls, runtime, settle }) => {
        const camera = controls.object
        controls.target.set(700, -400, 0)
        camera.position.set(700, -400, 1000)
        controls.update()
        await settle()
        const originalNear = camera.near
        assert.ok(originalNear > 100)

        runtime.setComponentAdjustment('R1', { offsetMil: { z: 880 } })
        camera.updateMatrixWorld()
        depthCode(camera, new THREE.Vector3(700, -400, 941))

        runtime.setComponentHidden('R1', true)
        assert.equal(camera.near, originalNear)
        runtime.setComponentHidden('R1', false)
        depthCode(camera, new THREE.Vector3(700, -400, 941))

        runtime.setComponentAdjustment('R1', { offsetMil: { z: 0 } })
        assert.equal(camera.near, originalNear)
    })
})

test('The selected component glides to the middle at the same zoom', async () => {
    await withRuntime(async ({ runtime, controls, runFrame, settle }) => {
        const camera = controls.object
        camera.position.multiplyScalar(0.4)
        controls.update()
        const height = camera.position.z

        for (const [designator, position] of [
            ['R1', R1],
            ['R2', R2]
        ]) {
            const start = camera.position.clone()
            runtime.setSelectedDesignator(designator)
            assert.ok(camera.position.equals(start))

            runtime.centerSelectedComponent()
            runFrame()
            runFrame()
            assert.ok(!camera.position.equals(start))
            assert.ok(distanceFromMiddle(camera, position) > 0.05)

            await settle()
            assert.ok(distanceFromMiddle(camera, position) < 1e-6)
            assert.ok(Math.abs(camera.position.z - height) < 1e-6)
        }

        const rest = camera.position.clone()
        runtime.setSelectedDesignator('')
        runtime.centerSelectedComponent()
        await settle()
        assert.ok(camera.position.equals(rest))
    })
})

test('Dragging, zooming and presets take over from the component position', async () => {
    await withRuntime(async ({ runtime, controls, runFrame, settle }) => {
        const camera = controls.object
        const startGlide = (designator) => {
            runtime.setSelectedDesignator(designator)
            runtime.centerSelectedComponent()
            runFrame()
            runFrame()
        }

        startGlide('R1')
        controls.dispatchEvent({ type: 'start' })
        assert.ok(distanceFromMiddle(camera, R1) < 1e-6)
        const rest = camera.position.clone()
        await settle()
        assert.ok(camera.position.equals(rest))

        startGlide('R2')
        runtime.setPreset('top')
        assert.ok(distanceFromMiddle(camera, R2) < 1e-6)

        const { zoom, projectionMatrix } = camera
        const scale = projectionMatrix.elements[0]
        startGlide('R1')
        await settle()
        assert.ok(distanceFromMiddle(camera, R1) < 1e-6)
        assert.equal(camera.zoom, zoom)
        assert.equal(camera.projectionMatrix.elements[0], scale)

        startGlide('R2')
        runtime.dispose()
        assert.doesNotThrow(runFrame)
    })
})

test('Top and bottom show the same place of the board', async () => {
    await withRuntime(async ({ runtime, controls, settle }) => {
        const camera = controls.object
        const pan = (x, y) => {
            camera.position.add({ x, y, z: 0 })
            controls.target.add({ x, y, z: 0 })
            controls.update()
        }

        runtime.setPreset('top')
        pan(700, -400)
        assert.ok(distanceFromMiddle(camera, R1) < 1e-6)
        const { elements } = camera.projectionMatrix
        const scale = elements[0]
        const keepsScale = () => Math.abs(elements[0] / scale - 1) < 1e-9

        // The scene mirrors the other axis when it is seen from below.
        runtime.setPreset('bottom')
        assert.ok(distanceFromMiddle(camera, [-700, 400, 46]) < 1e-6)
        assert.ok(keepsScale())

        runtime.setPreset('bottom')
        assert.ok(distanceFromMiddle(camera, [-700, 400, 46]) < 1e-6)

        pan(50, -30)
        runtime.setPreset('top')
        assert.ok(distanceFromMiddle(camera, [650, -370, 46]) < 1e-6)
        assert.ok(keepsScale())

        // A component in the middle of the isometric view stays there, also
        // where the view still glides.
        runtime.setPreset('isometric')
        runtime.setSelectedDesignator('R2')
        runtime.centerSelectedComponent()
        runtime.setPreset('bottom')
        await settle()
        assert.ok(distanceFromMiddle(camera, [900, -300, 46]) < 1e-6)

        runtime.setPreset('isometric')
        assert.ok(distanceFromMiddle(camera, [0, 0, 0]) < 1e-6)
    })
})

test('Scenes that are not mirrored keep the camera target between presets', async () => {
    await withRuntime(
        async ({ runtime, controls }) => {
            runtime.setPreset('top')
            controls.object.position.add({ x: 300, y: 200, z: 0 })
            controls.target.add({ x: 300, y: 200, z: 0 })
            controls.update()

            runtime.setPreset('bottom')
            assert.ok(distanceFromMiddle(controls.object, [300, 200, 0]) < 1e-6)
        },
        { ...SCENE, coordinateSystem: 'kicad-3d-y-up' }
    )
})

test('The controller centers host selections, not its own 3D picks', () => {
    const calls = []
    let pick = null
    const controller = new PcbScene3dController(
        { closest: () => null },
        {},
        {
            buildScene: () => SCENE,
            createRuntime: (_viewportNode, _scene, hooks) => {
                pick = hooks.setSelection
                return {
                    setSelectedDesignator: (key) => calls.push(key),
                    centerSelectedComponent: () => calls.push('center'),
                    dispose() {}
                }
            },
            onComponentSelectionChange: ({ componentKey }) =>
                controller.setSelectedComponent(componentKey, { center: true })
        }
    )
    const take = () => calls.splice(0)

    controller.setSelectedComponent('R1', { center: true })
    assert.deepEqual(take(), ['R1', 'center'])

    // Hosts pass the selection again whenever they render.
    controller.setSelectedComponent('R1', { center: true })
    assert.deepEqual(take(), ['R1'])

    pick({ designator: 'R2', sourceType: 'component' })
    assert.deepEqual(take(), ['R2'])

    controller.setSelectedComponent('R1')
    assert.deepEqual(take(), ['R1'])
    controller.dispose()
})

test('Fitted presets follow the viewport until a gesture or keyboard zoom takes over', async () => {
    const viewport = { width: 360, height: 640 }
    const resize = (width) => {
        viewport.width = width
        window.dispatchEvent(new Event('resize'))
    }
    await withRuntime(
        async ({ runtime, controls }) => {
            const camera = controls.object
            const reach = () => {
                camera.updateMatrixWorld()
                const edge = new THREE.Vector3(1200, 800, 0).project(camera)
                return Math.max(Math.abs(edge.x), Math.abs(edge.y))
            }
            const fitted = () =>
                assert.ok(Math.abs(reach() - 0.9) < 1e-5, String(reach()))
            const original = camera.zoom
            assert.notEqual(original, 1)
            resize(360)
            assert.ok(Math.abs(original - camera.zoom) < 1e-6)
            runtime.setPreset('top')
            fitted()
            resize(1400)
            fitted()
            runtime.zoomBy(1.25)
            assert.ok(Math.abs(reach() - 1.125) < 1e-5)
            const manual = camera.zoom
            resize(320)
            assert.equal(camera.zoom, manual)
            runtime.setPreset('bottom')
            assert.equal(camera.zoom, manual)
            runtime.setPreset('bottom', { fit: true })
            fitted()
            controls.dispatchEvent({ type: 'start' })
            camera.position.x += 300
            controls.target.x += 300
            controls.update()
            const zoom = camera.zoom
            resize(1400)
            assert.equal(camera.zoom, zoom)
            assert.equal(controls.target.x, 300)
            runtime.setPreset('top', { fit: true })
            assert.equal(controls.target.x, 0)
            fitted()
            resize(360)
            fitted()
            runtime.setPreset('isometric')
            assert.ok(Math.abs(original - camera.zoom) < 1e-6)
        },
        SCENE,
        viewport
    )
})
