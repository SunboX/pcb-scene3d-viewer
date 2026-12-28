import { PcbScene3dInteractionHints } from './PcbScene3dInteractionHints.mjs'
import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'

/**
 * Resolves camera presets and basic rig state for the PCB 3D scene.
 */
export class PcbScene3dCameraRig {
    static #INSPECTION_PROJECTION_STATE_KEY = 'scene3dInspectionProjection'

    /** Minimum clearance in mil for close inspection and component centering. */
    static get minimumNear() {
        return 10
    }

    #bounds = null
    #autoFit = false

    /**
     * Configures orbit and inspection controls around the board origin.
     * @param {any} controls OrbitControls instance.
     * @param {number} radius Initial orbit radius.
     */
    static configure(controls, radius) {
        controls.enableDamping = false
        controls.screenSpacePanning = true
        controls.minDistance = 140
        controls.maxDistance = radius * 8
        controls.target.set(0, 0, 0)
    }

    /**
     * Restore the board center for a fitted preset. A normal face change
     * during inspection keeps the user's target and magnification instead.
     * @param {any} THREE Three.js namespace.
     * @param {any} camera Runtime camera.
     * @param {any} controls Orbit controls.
     * @param {object} scene Normalized scene.
     * @param {string} preset View name.
     * @param {boolean} fit Start automatic fitting.
     */
    setView(THREE, camera, controls, scene, preset, fit) {
        if (fit) this.#autoFit = true
        // A preset may arrive before the first frame and its camera.
        if (!camera) return
        PcbScene3dInteractionHints.configureControls(controls, THREE, preset)
        PcbScene3dCameraRig.applyPreset(
            camera,
            controls,
            preset,
            scene,
            this.#autoFit
        )
    }

    /** Do not undo a gesture or a request to center a particular part. */
    stopFitting() {
        this.#autoFit = false
    }

    /**
     * Set a bounded magnification without changing the orbit target.
     * @param {any} camera Runtime camera.
     * @param {number} factor Positive zoom multiplier.
     */
    static magnify(camera, factor) {
        camera.zoom = Math.max(0.06, Math.min(12, camera.zoom * factor))
        camera.updateProjectionMatrix()
    }

    /**
     * Project each visible mesh separately. One world-space box would
     * include empty corners above the board around tall connectors.
     * @param {any} camera Runtime camera.
     * @param {any} root Board and component placements.
     */
    fitView(camera, root) {
        if (!this.#autoFit || !this.#bounds) return
        camera.updateMatrixWorld()
        const projection = camera.projectionMatrix
            .clone()
            .multiply(camera.matrixWorldInverse)
        const matrix = projection.clone()
        const box = this.#bounds.clone()
        let reach = 0
        this.#visitBounds(root, (object, bounds) => {
            if (!object.isMesh || bounds.isEmpty()) return
            matrix.multiplyMatrices(projection, object.matrixWorld)
            box.copy(bounds).applyMatrix4(matrix)
            reach = Math.max(
                reach,
                -box.min.x,
                box.max.x,
                -box.min.y,
                box.max.y
            )
        })
        if (Number.isFinite(reach) && reach > 0) {
            // Reserve five percent on each side for the shadow.
            PcbScene3dCameraRig.magnify(camera, 0.9 / reach)
        }
    }

    /**
     * Creates the runtime camera and its reusable world-space bounds.
     * @param {any} THREE Three.js namespace.
     * @param {number} aspect Viewport width divided by height.
     * @param {number} radius Initial orbit radius in mil.
     * @returns {any} Perspective camera.
     */
    createCamera(THREE, aspect, radius) {
        this.#bounds = THREE.Box3 ? new THREE.Box3() : null
        const camera = new THREE.PerspectiveCamera(
            PcbScene3dCameraRig.resolveFieldOfView(aspect),
            aspect,
            PcbScene3dCameraRig.minimumNear,
            Math.max(radius * 30, 25000)
        )
        camera.up.set(0, 0, 1)
        return camera
    }

    /** Geometry or its placement changed since the previous frame. */
    invalidateBounds() {
        this.#bounds?.makeEmpty()
    }

    /**
     * Hidden models and replaced fallback bodies must not consume depth
     * precision. Visit parents first so each world transform is current.
     * @param {any} root Board and component placements.
     * @param {(object: any, box: any) => void} visit Read each local bounding box.
     */
    #visitBounds(root, visit) {
        root.traverseVisible((object) => {
            object.updateWorldMatrix(false, false)
            if (!object.geometry) return
            // Instanced meshes have a box for the entire set of instances.
            const source = 'boundingBox' in object ? object : object.geometry
            if (!source.boundingBox) source.computeBoundingBox()
            visit(object, source.boundingBox)
        })
    }

    /**
     * Cache the bounds used by the near plane while orbiting.
     * @param {any} root Board and component placements.
     */
    #measureVisibleBounds(root) {
        const box = this.#bounds.clone()
        this.#visitBounds(root, (object, bounds) => {
            box.copy(bounds).applyMatrix4(object.matrixWorld)
            this.#bounds.union(box)
        })
    }

    /**
     * Keep sub-mil surfaces distinct as perspective depth precision falls
     * with the square of the viewing distance. Orbiting reuses the same box.
     * @param {any} camera Runtime camera.
     * @param {any} root Board and all component placements.
     */
    fitDepth(camera, root) {
        if (!this.#bounds) return
        let near = PcbScene3dCameraRig.minimumNear
        if (camera.isPerspectiveCamera) {
            if (this.#bounds.isEmpty()) this.#measureVisibleBounds(root)
            const gap = this.#bounds.distanceToPoint(camera.position)
            if (Number.isFinite(gap)) {
                // Every corner of the near plane must fit inside the empty
                // space around the eye, even after panning or a narrow resize.
                const matrix = camera.projectionMatrix.elements
                const corner = Math.hypot(1, 1 / matrix[0], 1 / matrix[5])
                near = Math.max(near, Math.min(gap / corner, camera.far) / 2)
            }
        }
        if (camera.near !== near) {
            camera.near = near
            camera.updateProjectionMatrix()
        }
    }

    /** Vertical share of the view direction below which the board is seen edge-on. */
    static #EDGE_ON_SLOPE = 0.25

    /** Vertical field of view in degrees, as long as the view is wide enough. */
    static #FIELD_OF_VIEW = 38

    /** Width to height from which a square board fits with all of its corners. */
    static #FULL_WIDTH_ASPECT = 1.2

    /**
     * Resolves the vertical field of view for the proportions of a view. A
     * view narrower than a board keeps the horizontal field and sees more
     * above and below instead, so the board is not cut off at its sides.
     * @param {number} aspect Width to height of the view.
     * @returns {number} Field of view in degrees.
     */
    static resolveFieldOfView(aspect) {
        const widening =
            aspect > 0
                ? Math.max(PcbScene3dCameraRig.#FULL_WIDTH_ASPECT / aspect, 1)
                : 1
        const halfHeight =
            Math.tan((PcbScene3dCameraRig.#FIELD_OF_VIEW * Math.PI) / 360) *
            widening

        return (Math.atan(halfHeight) * 360) / Math.PI
    }

    /**
     * Fits a camera to the proportions of its view.
     * @param {{ aspect?: number, fov?: number, updateProjectionMatrix?: () => void }} camera Three.js camera.
     * @param {number} aspect Width to height of the view.
     * @returns {void}
     */
    static applyAspect(camera, aspect) {
        camera.aspect = aspect
        camera.fov = PcbScene3dCameraRig.resolveFieldOfView(aspect)
        camera.updateProjectionMatrix?.()
    }

    /**
     * Resolves the initial camera radius from the board size.
     * @param {{ board?: { widthMil?: number, heightMil?: number }, sourceFormat?: string }} sceneDescription
     * @returns {number}
     */
    static resolveInitialRadius(sceneDescription) {
        const width = Number(sceneDescription?.board?.widthMil || 0)
        const height = Number(sceneDescription?.board?.heightMil || 0)
        return Math.max(width, height, 800) * 1.9
    }

    /**
     * Resolves one named camera preset into a z-up camera pose.
     * @param {string} preset
     * @param {{ board?: { widthMil?: number, heightMil?: number }, sourceFormat?: string }} sceneDescription
     * @param {{ radius?: number, target?: { x?: number, y?: number, z?: number } }} [options]
     * @returns {{ radius: number, target: { x: number, y: number, z: number }, up: { x: number, y: number, z: number }, position: { x: number, y: number, z: number } }}
     */
    static resolvePreset(preset, sceneDescription, options = {}) {
        const normalizedPreset = String(preset || 'isometric').toLowerCase()
        const radius =
            Number(options.radius) ||
            PcbScene3dCameraRig.resolveInitialRadius(sceneDescription)
        const target = {
            x: Number(options.target?.x || 0),
            y: Number(options.target?.y || 0),
            z: Number(options.target?.z || 0)
        }

        if (normalizedPreset === 'top') {
            return {
                radius,
                target,
                up: { x: 0, y: 1, z: 0 },
                position: {
                    x: target.x,
                    y: target.y,
                    z: target.z + radius
                }
            }
        }

        if (normalizedPreset === 'bottom') {
            return {
                radius,
                target,
                up: PcbScene3dCameraRig.#bottomUpVector(sceneDescription),
                position: {
                    x: target.x,
                    y: target.y,
                    z: target.z - radius
                }
            }
        }

        const theta = -Math.PI / 4
        const phi = Math.PI / 3.3

        return {
            radius,
            target,
            up: { x: 0, y: 0, z: 1 },
            position: PcbScene3dCameraRig.#resolvePosition(
                theta,
                phi,
                radius,
                target
            )
        }
    }

    /**
     * Applies one preset to a Three camera and optional OrbitControls instance.
     * @param {{ position?: { set?: (x: number, y: number, z: number) => void }, up?: { set?: (x: number, y: number, z: number) => void }, lookAt?: (x: number, y: number, z: number) => void, updateProjectionMatrix?: () => void }} camera
     * @param {{ target?: { x?: number, y?: number, z?: number, set?: (x: number, y: number, z: number) => void }, update?: () => void }} [controls]
     * @param {string} preset
     * @param {{ board?: { widthMil?: number, heightMil?: number }, sourceFormat?: string }} sceneDescription
     * @param {boolean} [reset] Use the board origin and initial orbit radius in side views too.
     * @returns {{ radius: number, target: { x: number, y: number, z: number }, up: { x: number, y: number, z: number }, position: { x: number, y: number, z: number } }}
     */
    static applyPreset(
        camera,
        controls,
        preset,
        sceneDescription,
        reset = false
    ) {
        const normalizedPreset = String(preset || 'isometric').toLowerCase()
        const resetsView =
            reset ||
            normalizedPreset === 'isometric' ||
            normalizedPreset === 'reset'
        const pose = PcbScene3dCameraRig.resolvePreset(
            normalizedPreset,
            sceneDescription,
            {
                radius: resetsView
                    ? PcbScene3dCameraRig.resolveInitialRadius(sceneDescription)
                    : PcbScene3dCameraRig.#resolveCurrentRadius(
                          camera,
                          controls
                      ),
                target: resetsView
                    ? { x: 0, y: 0, z: 0 }
                    : PcbScene3dCameraRig.#resolveCurrentTarget(controls)
            }
        )

        camera?.up?.set?.(pose.up.x, pose.up.y, pose.up.z)
        controls?.target?.set?.(pose.target.x, pose.target.y, pose.target.z)
        camera?.position?.set?.(
            pose.position.x,
            pose.position.y,
            pose.position.z
        )
        camera?.lookAt?.(pose.target.x, pose.target.y, pose.target.z)
        controls?.update?.()
        camera?.updateProjectionMatrix?.()
        if (normalizedPreset === 'top' || normalizedPreset === 'bottom') {
            PcbScene3dCameraRig.#applyInspectionProjection(
                camera,
                controls,
                pose
            )
        } else {
            PcbScene3dCameraRig.#restoreProjection(camera, controls)
        }

        return pose
    }

    /**
     * Moves the camera along when another preset mirrors the scene, so that
     * the same place of the board stays in the middle of the view.
     * @param {{ position?: { x: number, y: number, z: number, set?: (x: number, y: number, z: number) => void } } | null} camera Three.js camera.
     * @param {{ target?: { x: number, y: number, z: number, set?: (x: number, y: number, z: number) => void } } | null} controls OrbitControls-like instance.
     * @param {{ x: number, y: number, z: number }} from Scene scale so far.
     * @param {{ x: number, y: number, z: number }} to Scene scale from now on.
     * @returns {void}
     */
    static followViewScale(camera, controls, from, to) {
        // Both points move, so distance and zoom stay as they are.
        ;[camera?.position, controls?.target].forEach((point) =>
            point?.set?.(
                (point.x * to.x) / from.x,
                (point.y * to.y) / from.y,
                (point.z * to.z) / from.z
            )
        )
    }

    /**
     * Resolves the pose that shows one component in the middle of the view,
     * from the same direction and with the same zoom.
     * @param {{ position: { x: number, y: number, z: number }, target: { x: number, y: number, z: number } }} pose Current pose.
     * @param {{ center: { x: number, y: number, z: number }, radius: number }} component Component bounds in world coordinates.
     * @param {{ near?: number, isOrthographicCamera?: boolean }} camera Three.js camera.
     * @param {{ minDistance?: number, maxDistance?: number }} controls OrbitControls-like instance.
     * @returns {{ position: { x: number, y: number, z: number }, target: { x: number, y: number, z: number } }}
     */
    static resolveCenteredPose(pose, component, camera, controls) {
        const { center, radius } = component
        const offset = {
            x: pose.target.x - pose.position.x,
            y: pose.target.y - pose.position.y,
            z: pose.target.z - pose.position.z
        }
        const targetDistance = Math.max(
            Math.hypot(offset.x, offset.y, offset.z),
            1
        )
        const direction = {
            x: offset.x / targetDistance,
            y: offset.y / targetDistance,
            z: offset.z / targetDistance
        }
        // The camera must stay outside of the component and within the zoom
        // range of the controls, which would move it otherwise.
        const distance = Math.min(
            Math.max(
                PcbScene3dCameraRig.#slideDistance(
                    pose.position,
                    direction,
                    center,
                    camera
                ) ?? targetDistance,
                radius + Number(camera?.near || 0),
                Number(controls?.minDistance || 0)
            ),
            Number(controls?.maxDistance || Infinity)
        )

        return {
            position: {
                x: center.x - direction.x * distance,
                y: center.y - direction.y * distance,
                z: center.z - direction.z * distance
            },
            target: { ...center }
        }
    }

    /**
     * Resolves the distance to the component after the camera slid parallel to
     * the board. The height above the board decides how large the board
     * appears, while the orbit target may lie off the board after panning.
     * @param {{ x: number, y: number, z: number }} position Camera position.
     * @param {{ x: number, y: number, z: number }} direction View direction.
     * @param {{ x: number, y: number, z: number }} center Component center.
     * @param {{ isOrthographicCamera?: boolean }} camera Three.js camera.
     * @returns {number | null} Null where the distance to the target decides.
     */
    static #slideDistance(position, direction, center, camera) {
        const looksAtBoard = position.z * direction.z < 0
        const isEdgeOn =
            Math.abs(direction.z) < PcbScene3dCameraRig.#EDGE_ON_SLOPE

        // Without perspective the distance does not change the size.
        return camera?.isOrthographicCamera || !looksAtBoard || isEdgeOn
            ? null
            : (center.z - position.z) / direction.z
    }

    /**
     * Resolves one camera position from spherical coordinates in a z-up world.
     * @param {number} theta
     * @param {number} phi
     * @param {number} radius
     * @param {{ x: number, y: number, z: number }} target
     * @returns {{ x: number, y: number, z: number }}
     */
    static #resolvePosition(theta, phi, radius, target) {
        const sinPhi = Math.sin(phi)

        return {
            x: target.x + radius * sinPhi * Math.cos(theta),
            y: target.y + radius * sinPhi * Math.sin(theta),
            z: target.z + radius * Math.cos(phi)
        }
    }

    /**
     * Resolves the current camera radius from the camera-target distance.
     * @param {{ position?: { x?: number, y?: number, z?: number } }} [camera]
     * @param {{ target?: { x?: number, y?: number, z?: number } }} [controls]
     * @returns {number}
     */
    static #resolveCurrentRadius(camera, controls) {
        const position = camera?.position || {}
        const target = controls?.target || {}

        return Math.max(
            Math.hypot(
                Number(position.x || 0) - Number(target.x || 0),
                Number(position.y || 0) - Number(target.y || 0),
                Number(position.z || 0) - Number(target.z || 0)
            ),
            1
        )
    }

    /**
     * Resolves the current controls target into a plain object.
     * @param {{ target?: { x?: number, y?: number, z?: number } }} [controls]
     * @returns {{ x: number, y: number, z: number }}
     */
    static #resolveCurrentTarget(controls) {
        return {
            x: Number(controls?.target?.x || 0),
            y: Number(controls?.target?.y || 0),
            z: Number(controls?.target?.z || 0)
        }
    }

    /**
     * Replaces perspective projection with orthographic projection for
     * top/bottom inspection views.
     * @param {object} camera Three.js perspective camera.
     * @param {object} controls OrbitControls-like instance.
     * @param {object} pose Resolved camera pose.
     * @returns {void}
     */
    static #applyInspectionProjection(camera, controls, pose) {
        if (!camera || !pose?.target || !pose?.radius) {
            return
        }

        const state = PcbScene3dCameraRig.#captureProjectionState(
            camera,
            controls
        )

        state.active = true
        state.radius = Math.max(Number(pose.radius || 0), 1)
        PcbScene3dCameraRig.#applyOrthographicProjection(camera, state)
        controls?.update?.()
    }

    /**
     * Captures the first unmodified projection settings for a camera.
     * @param {object} camera Three.js camera.
     * @param {object} controls OrbitControls-like instance.
     * @returns {object}
     */
    static #captureProjectionState(camera, controls) {
        const userData = PcbScene3dCameraRig.#userData(camera)
        const stateKey = PcbScene3dCameraRig.#INSPECTION_PROJECTION_STATE_KEY

        if (!userData[stateKey]) {
            userData[stateKey] = {
                active: false,
                radius: 0,
                originalUpdateProjectionMatrix:
                    camera.updateProjectionMatrix?.bind?.(camera) || null,
                isPerspectiveCamera: camera.isPerspectiveCamera,
                isOrthographicCamera: camera.isOrthographicCamera,
                left: camera.left,
                right: camera.right,
                top: camera.top,
                bottom: camera.bottom,
                zoom: Number(camera?.zoom || 1),
                near: Number(camera?.near || 0),
                far: Number(camera?.far || 0),
                maxDistance: Number(controls?.maxDistance || 0)
            }
            PcbScene3dCameraRig.#patchCameraProjectionUpdater(camera)
        }

        return userData[stateKey]
    }

    /**
     * Patches projection updates so orthographic inspection survives resizes.
     * @param {object} camera Three.js camera.
     * @returns {void}
     */
    static #patchCameraProjectionUpdater(camera) {
        const state =
            camera.userData[
                PcbScene3dCameraRig.#INSPECTION_PROJECTION_STATE_KEY
            ]

        if (!state?.originalUpdateProjectionMatrix) {
            return
        }

        camera.updateProjectionMatrix = () => {
            state.originalUpdateProjectionMatrix()
            if (state.active) {
                PcbScene3dCameraRig.#applyOrthographicProjection(camera, state)
            }
        }
    }

    /**
     * Applies an orthographic projection matrix to the existing camera.
     * @param {object} camera Three.js camera.
     * @param {object} state Captured camera state.
     * @returns {void}
     */
    static #applyOrthographicProjection(camera, state) {
        const zoom = Math.max(Number(camera.zoom || 1), 0.0001)
        // The field of view follows the proportions of the view, so the height
        // is resolved anew after each resize.
        const fieldOfView = Number(
            camera.fov || PcbScene3dCameraRig.#FIELD_OF_VIEW
        )
        const height = Math.max(
            2 * state.radius * Math.tan((fieldOfView * Math.PI) / 360),
            1
        )
        const width = height * Math.max(Number(camera.aspect || 1), 0.0001)
        const left = -width / 2
        const right = width / 2
        const top = height / 2
        const bottom = -height / 2
        // Keep camera bounds unzoomed for OrbitControls pan math; apply zoom
        // only to the projection matrix so dragging stays cursor-locked.
        const projectedLeft = left / zoom
        const projectedRight = right / zoom
        const projectedTop = top / zoom
        const projectedBottom = bottom / zoom

        camera.left = left
        camera.right = right
        camera.top = top
        camera.bottom = bottom
        camera.isPerspectiveCamera = false
        camera.isOrthographicCamera = true
        camera.projectionMatrix?.makeOrthographic?.(
            projectedLeft,
            projectedRight,
            projectedTop,
            projectedBottom,
            camera.near,
            camera.far
        )
        camera.projectionMatrixInverse
            ?.copy?.(camera.projectionMatrix)
            ?.invert?.()
    }

    /**
     * Restores perspective settings after leaving top/bottom inspection views.
     * @param {object} camera Three.js camera.
     * @param {object} controls OrbitControls-like instance.
     * @returns {void}
     */
    static #restoreProjection(camera, controls) {
        const state =
            camera?.userData?.[
                PcbScene3dCameraRig.#INSPECTION_PROJECTION_STATE_KEY
            ]

        if (!state) {
            return
        }

        if ('zoom' in camera) {
            camera.zoom = state.zoom
        }
        if ('near' in camera && state.near > 0) {
            camera.near = state.near
        }
        if ('far' in camera && state.far > 0) {
            camera.far = state.far
        }
        camera.isPerspectiveCamera = state.isPerspectiveCamera
        camera.isOrthographicCamera = state.isOrthographicCamera
        camera.left = state.left
        camera.right = state.right
        camera.top = state.top
        camera.bottom = state.bottom
        if (controls && 'maxDistance' in controls && state.maxDistance > 0) {
            controls.maxDistance = state.maxDistance
        }
        state.active = false
        controls?.update?.()
        camera.updateProjectionMatrix?.()
    }

    /**
     * Ensures a mutable user-data object exists on the camera.
     * @param {object} camera Three.js camera.
     * @returns {object}
     */
    static #userData(camera) {
        if (!camera.userData) {
            camera.userData = {}
        }

        return camera.userData
    }

    /**
     * Resolves screen-up for bottom views from the scene coordinate contract.
     * @param {{ yAxis?: string, coordinateSystem?: string }} sceneDescription Scene metadata.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #bottomUpVector(sceneDescription) {
        const { ySign } = PcbAssemblySceneFrame.resolve(sceneDescription)

        return { x: 0, y: ySign, z: 0 }
    }
}
