import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dCameraGlide } from '../src/PcbScene3dCameraGlide.mjs'
import { PcbScene3dCameraRig } from '../src/PcbScene3dCameraRig.mjs'
import { PcbScene3dComponentBounds } from '../src/PcbScene3dComponentBounds.mjs'

const SCENE = { board: { widthMil: 4000, heightMil: 3000 } }
const LIMITS = { minDistance: 140, maxDistance: 60000 }

/**
 * Builds a camera with one preset and moves it like a user would.
 * @param {string} preset Camera preset.
 * @param {{ radius?: number, pan?: [number, number, number] }} [view] Distance to the target and pan offset.
 * @returns {{ camera: THREE.PerspectiveCamera, controls: any }}
 */
function createView(preset, { radius = 1200, pan = [0, 0, 0] } = {}) {
    const camera = new THREE.PerspectiveCamera(38, 1.6, 10, 200000)
    const controls = {
        ...LIMITS,
        target: new THREE.Vector3(),
        update: () => camera.lookAt(controls.target)
    }
    PcbScene3dCameraRig.applyPreset(camera, controls, preset, SCENE)
    camera.position.setLength(radius)
    const offset = new THREE.Vector3(...pan)
    camera.position.add(offset)
    controls.target.add(offset)
    return { camera, controls }
}

/**
 * Centers one component in a view.
 * @param {{ camera: any, controls: any }} view Current view.
 * @param {{ center: { x: number, y: number, z: number }, radius: number }} component Component bounds.
 * @returns {void}
 */
function center({ camera, controls }, component) {
    const pose = PcbScene3dCameraRig.resolveCenteredPose(
        { position: camera.position, target: controls.target },
        component,
        camera,
        controls
    )
    camera.position.copy(pose.position)
    controls.target.copy(pose.target)
    controls.update()
    camera.updateMatrixWorld(true)
}

/**
 * Projects one world point to screen coordinates from -1 to 1.
 * @param {any} camera Three.js camera.
 * @param {{ x: number, y: number, z: number }} point World point.
 * @returns {THREE.Vector3}
 */
function project(camera, point) {
    camera.updateMatrixWorld(true)
    return new THREE.Vector3(point.x, point.y, point.z).project(camera)
}

/**
 * Asserts that a component lies in the middle of the view.
 * @param {any} camera Three.js camera.
 * @param {{ center: { x: number, y: number, z: number } }} component Component bounds.
 * @returns {void}
 */
function assertCentered(camera, component) {
    const point = project(camera, component.center)
    assert.ok(Math.abs(point.x) < 1e-6, 'x ' + point.x)
    assert.ok(Math.abs(point.y) < 1e-6, 'y ' + point.y)
}

test('A component moves to the middle without a change of direction or height', () => {
    // Panning in screen space moves the target off the board as well.
    for (const pan of [
        [0, 0, 0],
        [700, -400, 500],
        [-300, 200, -260]
    ]) {
        const view = createView('isometric', { pan })
        const height = view.camera.position.z
        const direction = view.camera.getWorldDirection(new THREE.Vector3())

        for (const component of [
            { center: { x: 900, y: -650, z: 45 }, radius: 40 },
            { center: { x: -1500, y: 1200, z: 80 }, radius: 90 },
            { center: { x: 200, y: 300, z: -45 }, radius: 40 }
        ]) {
            center(view, component)
            assertCentered(view.camera, component)
            assert.ok(Math.abs(view.camera.position.z - height) < 1e-6)
            assert.ok(
                view.camera
                    .getWorldDirection(new THREE.Vector3())
                    .distanceTo(direction) < 1e-6
            )
            assert.deepEqual(
                { ...view.controls.target },
                { ...component.center }
            )
        }
    }
})

test('Top and bottom views keep their scale and the distance to the target', () => {
    for (const preset of ['top', 'bottom']) {
        const view = createView(preset, { pan: [500, 100, 0] })
        const span = () =>
            project(view.camera, { x: 100, y: 0, z: 0 }).x -
            project(view.camera, { x: 0, y: 0, z: 0 }).x
        const before = span()
        const component = { center: { x: 900, y: -650, z: 45 }, radius: 40 }

        center(view, component)

        assertCentered(view.camera, component)
        assert.ok(Math.abs(span() - before) < 1e-9)
        assert.ok(
            Math.abs(
                view.camera.position.distanceTo(view.controls.target) - 1200
            ) < 1e-6
        )
    }
})

test('An edge-on view keeps the distance to the orbit target', () => {
    const view = createView('isometric')
    view.camera.position.set(1200 * Math.cos(0.07), 0, 1200 * Math.sin(0.07))
    view.controls.update()
    const component = { center: { x: 900, y: -650, z: 75 }, radius: 40 }

    center(view, component)

    assertCentered(view.camera, component)
    assert.ok(
        Math.abs(view.camera.position.distanceTo(view.controls.target) - 1200) <
            1e-6
    )
})

test('The camera stays outside of a large component', () => {
    const view = createView('isometric', { radius: 160 })
    const component = { center: { x: 900, y: -650, z: 260 }, radius: 420 }

    center(view, component)

    assertCentered(view.camera, component)
    assert.ok(
        Math.abs(view.camera.position.distanceTo(view.controls.target) - 430) <
            1e-6
    )
})

/**
 * Builds a box whose origin lies in one of its corners.
 * @param {[number, number, number]} position Position of the origin.
 * @param {[number, number, number]} size Box size.
 * @returns {THREE.Group}
 */
function createBody(position, size) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size))
    mesh.position.set(size[0] / 2, size[1] / 2, size[2] / 2)
    const root = new THREE.Group()
    root.position.set(...position)
    root.add(mesh)
    return root
}

test('Component bounds measure the drawn body in the mirrored view', () => {
    const scene = new THREE.Group()
    scene.scale.set(1, -1, 1)
    const models = new THREE.Group()
    const standIns = new THREE.Group()
    const marker = createBody([90, 190, 40], [10, 10, 0])
    const model = createBody([100, 200, 30], [60, 40, 20])
    const standIn = createBody([500, 500, 30], [10, 10, 10])
    models.add(model)
    standIns.add(standIn)
    scene.add(models, standIns, marker)
    standIns.visible = false

    const resolve = (roots) =>
        PcbScene3dComponentBounds.resolve(THREE, roots, marker)

    const bounds = resolve(new Set([model, standIn]))
    assert.deepEqual(bounds.center, { x: 130, y: -220, z: 40 })
    assert.ok(Math.abs(bounds.radius - Math.hypot(60, 40, 20) / 2) < 1e-9)

    // Without a drawn body the marker on the board shows the component.
    models.visible = false
    assert.deepEqual(resolve([model]).center, { x: 95, y: -195, z: 40 })
    assert.deepEqual(resolve(undefined).center, { x: 95, y: -195, z: 40 })

    // A hidden component has no marker either, but still has a place.
    marker.clear()
    assert.deepEqual(resolve([model]).center, { x: 130, y: -220, z: 40 })
    assert.equal(resolve([]), null)
    assert.equal(PcbScene3dComponentBounds.resolve({}, [model]), null)
})

/**
 * Runs a callback with a fake browser window.
 * @param {object} host Window stand-in.
 * @param {() => void} run Test body.
 * @returns {void}
 */
function withWindow(host, run) {
    const original = globalThis.window
    globalThis.window = host
    try {
        run()
    } finally {
        globalThis.window = original
    }
}

/**
 * Creates a glide with a camera, controls and queued animation frames.
 * @param {object} [host] Extra window members.
 * @returns {{ camera: any, controls: any, glide: PcbScene3dCameraGlide, host: object, step: (time: number) => void, pending: () => number }}
 */
function createGlide(host = {}) {
    const camera = { position: new THREE.Vector3(0, 0, 1000) }
    const controls = { target: new THREE.Vector3(), updates: 0 }
    controls.update = () => controls.updates++
    let frames = []
    return {
        camera,
        controls,
        glide: new PcbScene3dCameraGlide(camera, controls),
        host: {
            requestAnimationFrame: (callback) => frames.push(callback),
            cancelAnimationFrame: () => (frames = []),
            ...host
        },
        step: (time) => frames.splice(0).forEach((frame) => frame(time)),
        pending: () => frames.length
    }
}

const POSE = {
    position: { x: 400, y: 0, z: 1000 },
    target: { x: 400, y: 0, z: 0 }
}

test('The camera glides in a straight line and rests in the new pose', () => {
    const { camera, controls, glide, host, step, pending } = createGlide()
    withWindow(host, () => {
        glide.moveTo(POSE)
        assert.equal(camera.position.x, 0)
        assert.deepEqual(glide.restingPose, POSE)

        const path = [5000, 5100, 5200].map((time) => {
            step(time)
            assert.equal(camera.position.x, controls.target.x)
            assert.equal(camera.position.z, 1000)
            return camera.position.x
        })
        assert.equal(path[0], 0)
        assert.ok(path[1] > 0 && path[2] > path[1] && path[2] < 400)

        step(5300)
        assert.equal(camera.position.x, 400)
        assert.equal(controls.target.x, 400)
        assert.equal(pending(), 0)
    })
})

test('A glide can be finished early or stopped', () => {
    const { camera, controls, glide, host, step, pending } = createGlide()
    withWindow(host, () => {
        glide.moveTo(POSE)
        step(0)
        step(50)
        glide.finish()
        assert.equal(camera.position.x, 400)
        assert.equal(pending(), 0)

        const { updates } = controls
        glide.finish()
        assert.equal(controls.updates, updates)

        glide.moveTo({ position: { x: 0, y: 0, z: 1000 }, target: POSE.target })
        glide.cancel()
        assert.equal(camera.position.x, 400)
        assert.equal(pending(), 0)
    })
})

test('The view changes at once where motion is not wanted or not possible', () => {
    for (const host of [
        { matchMedia: () => ({ matches: true }) },
        { requestAnimationFrame: undefined }
    ]) {
        const view = createGlide(host)
        withWindow(view.host, () => {
            view.glide.moveTo(POSE)
            assert.equal(view.camera.position.x, 400)
            assert.equal(view.pending(), 0)
        })
    }
})
