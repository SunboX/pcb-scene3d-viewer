import { PcbScene3dInkSupport } from './PcbScene3dInkSupport.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dCameraGlide } from './PcbScene3dCameraGlide.mjs'
import { PcbScene3dCameraRig } from './PcbScene3dCameraRig.mjs'
import { PcbScene3dComponentVisibility } from './PcbScene3dComponentVisibility.mjs'
import { PcbScene3dComponentAdjustmentRegistry } from './PcbScene3dComponentAdjustmentRegistry.mjs'
import { PcbScene3dComponentBounds } from './PcbScene3dComponentBounds.mjs'
import { PcbScene3dComponentPicker } from './PcbScene3dComponentPicker.mjs'
import { PcbScene3dComponentPointer } from './PcbScene3dComponentPointer.mjs'
import { PcbScene3dCompanionBasePlacementAdjuster } from './PcbScene3dCompanionBasePlacementAdjuster.mjs'
import { PcbScene3dCopperOutlineTextFactory } from './PcbScene3dCopperOutlineTextFactory.mjs'
import { PcbScene3dDetailCoordinateNormalizer } from './PcbScene3dDetailCoordinateNormalizer.mjs'
import { PcbScene3dDeferredModelFinalizer } from './PcbScene3dDeferredModelFinalizer.mjs'
import { PcbScene3dGeneratedGeometryBuilder } from './PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dGeometryStages } from './PcbScene3dGeometryStages.mjs'
import { PcbScene3dGeometryTransfer } from './PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dGeometryWorkerClient } from './PcbScene3dGeometryWorkerClient.mjs'
import { PcbScene3dExternalCompanionFallback } from './PcbScene3dExternalCompanionFallback.mjs'
import { PcbScene3dExternalModels } from './PcbScene3dExternalModels.mjs'
import { PcbScene3dFallbackBodyFactory } from './PcbScene3dFallbackBodyFactory.mjs'
import { PcbScene3dFallbackVisibility } from './PcbScene3dFallbackVisibility.mjs'
import { PcbScene3dInteractionHints } from './PcbScene3dInteractionHints.mjs'
import { PcbScene3dLoadProgress } from './PcbScene3dLoadProgress.mjs'
import { PcbScene3dModelMeshJoiner } from './PcbScene3dModelMeshJoiner.mjs'
import { PcbScene3dModelSearchPlacement } from './PcbScene3dModelSearchPlacement.mjs'
import { PcbScene3dNetHighlight } from './PcbScene3dNetHighlight.mjs'
import { PcbScene3dPresetState } from './PcbScene3dPresetState.mjs'
import { PcbScene3dRenderModel } from './PcbScene3dRenderModel.mjs'
import { PcbScene3dRenderScheduler } from './PcbScene3dRenderScheduler.mjs'
import { PcbScene3dRuntimeBoardMeshes } from './PcbScene3dRuntimeBoardMeshes.mjs'
import { PcbScene3dRuntimeHelpers } from './PcbScene3dRuntimeHelpers.mjs'
import { PcbScene3dRuntimeModules } from './PcbScene3dRuntimeModules.mjs'
import { PcbScene3dRuntimeSurfaceArtworkLoader } from './PcbScene3dRuntimeSurfaceArtworkLoader.mjs'
import { PcbScene3dSelectionMarkerOverlay } from './PcbScene3dSelectionMarkerOverlay.mjs'
import { PcbScene3dSelectionSource } from './PcbScene3dSelectionSource.mjs'
import { PcbScene3dSelectionStyler } from './PcbScene3dSelectionStyler.mjs'
import { PcbScene3dSolderLayer } from './PcbScene3dSolderLayer.mjs'
import { PcbScene3dStaticBodyFactory } from './PcbScene3dStaticBodyFactory.mjs'
import { PcbScene3dStudioLighting } from './PcbScene3dStudioLighting.mjs'
import { PcbScene3dTriangleBlocks } from './PcbScene3dTriangleBlocks.mjs'
import { PcbScene3dViewportResize } from './PcbScene3dViewportResize.mjs'
import { PcbScene3dViewScale } from './PcbScene3dViewScale.mjs'
import { PcbScene3dVisibilityGraph } from './PcbScene3dVisibilityGraph.mjs'
const SELECTION_HIGHLIGHT_COLOR = 0x14c5e6
/**
 * Browser-side Three.js runtime for the interactive PCB 3D viewport.
 */
export class PcbScene3dRuntime {
    #viewportNode
    #sceneDescription
    #placementSceneDescription
    #hooks
    #toggles
    #groups
    #listeners
    #three
    #renderer
    #lighting
    #solder
    #scene
    #camera = null
    #cameraRig = new PcbScene3dCameraRig()
    #orbitControlsClass = null
    #controls = null
    #cameraGlide = null
    #resizeObserver = null
    #rootGroup
    #viewOrientationGroup
    #componentPointer
    #selectionRoots
    #hiddenComponentDesignators
    #componentAdjustmentRegistry
    #fallbackBodyRoots
    #loadedExternalModelDesignators
    #modelSearchExternalModelRoots
    #selectionMarkerOverlay
    #netHighlight
    #hasLoadedBoardAssemblyModel
    #selectedDesignator
    #initialRadius
    #presetState
    #isDisposed
    #readyPromise
    #resolveReadyPromise
    #hasSettledReady
    #progress
    #renderScheduler
    #visibilityGraph
    #geometryWorker
    /** @type {PcbScene3dGeometryStages | null} */
    #stages = null
    /**
     * @param {HTMLElement} viewportNode
     * @param {any} sceneDescription Scene description or CircuitJSON model.
     * @param {{ setDiagnostics?: (messages: string[]) => void, setSelection?: (selection: any | null) => void, onSelectedModelsChanged?: () => void, loadRuntimeModules?: () => Promise<{ THREE: any, OrbitControls: any }>, translate?: ((key: string) => string) | null, onProgress?: (row: { stage: string, completed?: number, total?: number, overall: number, model?: string, background?: boolean }) => void, modelLoaderOptions?: object, geometryWorkerOptions?: object, fitToView?: boolean }} [hooks]
     */
    constructor(viewportNode, sceneDescription, hooks = {}) {
        const renderModel = PcbScene3dRenderModel.normalize(sceneDescription)
        this.#viewportNode = viewportNode
        this.#sceneDescription = renderModel
        this.#placementSceneDescription =
            PcbScene3dCompanionBasePlacementAdjuster.adjust(renderModel)
        this.#hooks = hooks
        this.#netHighlight = new PcbScene3dNetHighlight(
            () => this.#render(),
            hooks.geometryWorkerOptions
        )
        this.#toggles = PcbScene3dVisibilityGraph.defaults()
        this.#groups = new Map()
        this.#listeners = []
        this.#three = null
        this.#renderer = null
        this.#scene = null
        this.#rootGroup = null
        this.#viewOrientationGroup = null
        this.#componentPointer = null
        this.#selectionRoots = new Map()
        this.#hiddenComponentDesignators = new Set()
        this.#componentAdjustmentRegistry =
            new PcbScene3dComponentAdjustmentRegistry(() => this.#three)
        this.#fallbackBodyRoots = new Map()
        this.#loadedExternalModelDesignators = new Set()
        this.#modelSearchExternalModelRoots = new Set()
        this.#selectionMarkerOverlay = null
        this.#hasLoadedBoardAssemblyModel = false
        this.#selectedDesignator = ''
        this.#initialRadius =
            PcbScene3dCameraRig.resolveInitialRadius(renderModel)
        this.#presetState = new PcbScene3dPresetState()
        this.#isDisposed = false
        this.#hasSettledReady = false
        this.#progress = new PcbScene3dLoadProgress(
            hooks.onProgress,
            renderModel,
            hooks.modelLoaderOptions
        )
        this.#renderScheduler = new PcbScene3dRenderScheduler(() => {
            if (!this.#isDisposed) {
                this.#render()
            }
        })
        this.#visibilityGraph = new PcbScene3dVisibilityGraph()
        this.#geometryWorker = new PcbScene3dGeometryWorkerClient(
            hooks.geometryWorkerOptions
        )
        this.#resolveReadyPromise = null
        this.#readyPromise = new Promise((resolve) => {
            this.#resolveReadyPromise = resolve
        })
        this.#hooks.setDiagnostics?.([
            PcbScene3dInteractionHints.resolveDefaultMessage(
                globalThis.window,
                this.#hooks.translate || null
            )
        ])
        this.#initialize()
    }
    /** @param {string} preset @param {{fit?: boolean}} [options] Recenter and refit even when inspecting a face. */
    setPreset(preset, options = {}) {
        this.#cameraGlide?.finish()
        const view = this.#presetState.set(preset)
        this.#applyViewScale(view)
        const reset = view === 'isometric' || view === 'reset'
        this.#setView(view, options.fit || (reset && this.#hooks.fitToView))
        this.#render(true)
    }
    /** @param {number} factor Positive zoom multiplier, e.g. for keyboard input. */
    zoomBy(factor) {
        if (!this.#camera || !(factor > 0) || !Number.isFinite(factor)) return
        this.#cameraRig.stopFitting()
        PcbScene3dCameraRig.magnify(this.#camera, factor)
        this.#render()
    }
    /** @param {string} view @param {boolean} [fit] */
    #setView(view, fit = false) {
        this.#cameraRig.setView(
            this.#three,
            this.#camera,
            this.#controls,
            this.#sceneDescription,
            view,
            fit
        )
    }
    /** @param {string} toggleName @param {boolean} enabled */
    setToggle(toggleName, enabled) {
        this.setToggles({ [toggleName]: enabled })
    }
    /** @param {Record<string,boolean>} changes Layer switches to apply in one frame. */
    setToggles(changes) {
        const paths = PcbScene3dVisibilityGraph.updateToggles(
            this.#toggles,
            changes
        )
        if (!paths.length || !this.#renderer) return
        this.#applyToggleVisibility(paths)
        this.#render(
            paths.some(
                ([, key]) =>
                    this.#toggles[key] && key !== 'solder' && key !== 'copper'
            )
        )
    }
    /** @param {string} designator */
    setSelectedDesignator(designator) {
        this.#setSelectedDesignator(designator)
    }
    /** @param {string} netName Net to highlight, or an empty string to clear it. */
    setSelectedNet(netName) {
        if (!this.#isDisposed && this.#netHighlight.select(netName))
            this.#render()
    }
    /**
     * Moves the selected component to the middle of the view. The direction
     * and the zoom stay.
     * @returns {void}
     */
    centerSelectedComponent() {
        const bounds = PcbScene3dComponentBounds.resolve(
            this.#three,
            this.#selectionRoots.get(this.#selectedDesignator),
            this.#groups.get('selection-marker')
        )
        if (!bounds || !this.#cameraGlide) {
            return
        }
        this.#cameraRig.stopFitting()
        this.#cameraGlide.moveTo(
            PcbScene3dCameraRig.resolveCenteredPose(
                this.#cameraGlide.restingPose,
                bounds,
                {
                    near: PcbScene3dCameraRig.minimumNear,
                    isOrthographicCamera: this.#camera.isOrthographicCamera
                },
                this.#controls
            )
        )
    }
    /** @param {string} designator @param {boolean} hidden */
    setComponentHidden(designator, hidden) {
        const changed = PcbScene3dComponentVisibility.setHidden(
            this.#hiddenComponentDesignators,
            designator,
            hidden
        )
        if (changed) this.#refreshComponents()
    }
    /** @param {string} key Component key. @returns {Array<{index:number,name:string,hidden:boolean}>} */
    getComponentModels(key) {
        return PcbScene3dComponentVisibility.models(
            this.#selectionRoots.get(key)
        )
    }
    /** @param {string} key Component key. @param {number} index Loaded placement. @param {boolean} hidden Hide flag. */
    setModelHidden(key, index, hidden) {
        const roots = this.#selectionRoots.get(key)
        if (PcbScene3dComponentVisibility.setModelHidden(roots, index, hidden))
            this.#refreshComponents()
    }
    /** Re-evaluate the selected and hidden roots together with their solder and shadows. */
    #refreshComponents() {
        this.#applyToggleVisibility([['componentRevision']])
        this.#updateSelectionMarker()
        this.#render()
    }
    /** @param {string} designator @returns {boolean} */
    isComponentHidden(designator) {
        return PcbScene3dComponentVisibility.isHidden(
            this.#hiddenComponentDesignators,
            designator
        )
    }
    /** @param {string} designator @returns {string} As what it is drawn, empty without a body. */
    getComponentSourceType(designator) {
        return PcbScene3dSelectionSource.resolve(
            this.#selectionRoots.get(designator)
        )
    }
    /**
     * Applies a live model-local adjustment to one component.
     * @param {string} designator Component designator.
     * @param {{ scale?: { x?: number, y?: number, z?: number }, rotationDeg?: { x?: number, y?: number, z?: number }, offsetMil?: { x?: number, y?: number, z?: number } }} adjustment Transform adjustment.
     * @returns {void}
     */
    setComponentAdjustment(designator, adjustment) {
        if (this.#componentAdjustmentRegistry.set(designator, adjustment)) {
            this.#cameraRig.invalidateBounds()
            this.#lighting?.invalidate()
            this.#solder?.invalidate()
            this.#render()
        }
    }
    /**
     * Resolves when the runtime has completed its initial async
     * initialization and deferred scene settlement.
     * @returns {Promise<void>}
     */
    whenReady() {
        return this.#readyPromise
    }
    /** @returns {void} */
    dispose() {
        this.#isDisposed = true
        this.#geometryWorker.dispose()
        this.#stages = null
        ;['board', 'copper'].forEach((kind) =>
            PcbScene3dGeometryTransfer.dispose(this.#groups.get(kind))
        )
        this.#renderScheduler.cancel()
        this.#componentPointer?.dispose()
        this.#cameraGlide?.cancel()
        this.#listeners.forEach(({ node, type, listener }) => {
            node.removeEventListener?.(type, listener)
        })
        this.#listeners = []
        this.#controls?.dispose?.()
        this.#resizeObserver?.disconnect?.()
        this.#lighting?.dispose()
        this.#lighting = null
        this.#solder = null
        this.#netHighlight.dispose()
        this.#renderer?.dispose?.()
        if (this.#renderer?.domElement?.remove) {
            this.#renderer.domElement.remove()
        }
        this.#viewportNode = null
        this.#sceneDescription = null
        this.#renderer = null
        this.#scene = null
        this.#camera = null
        this.#orbitControlsClass = null
        this.#controls = null
        this.#cameraGlide = null
        this.#resizeObserver = null
        this.#rootGroup = null
        this.#viewOrientationGroup = null
        this.#componentPointer = null
        this.#selectionRoots.clear()
        this.#hiddenComponentDesignators.clear()
        this.#componentAdjustmentRegistry.clear()
        this.#visibilityGraph.clear()
        this.#fallbackBodyRoots.clear()
        this.#loadedExternalModelDesignators.clear()
        this.#modelSearchExternalModelRoots.clear()
        this.#selectionMarkerOverlay = null
        this.#hasLoadedBoardAssemblyModel = false
        this.#selectedDesignator = ''
        this.#groups.clear()
        this.#settleReady()
    }
    /**
     * Initializes the async Three.js scene.
     * @returns {Promise<void>}
     */
    async #initialize() {
        if (
            typeof window === 'undefined' ||
            typeof document === 'undefined' ||
            !this.#viewportNode
        ) {
            this.#settleReady()
            return
        }
        try {
            this.#progress.start('board')
            // A worker computes the geometry while the view is set up here.
            this.#stages = new PcbScene3dGeometryStages(
                this.#geometryWorker,
                this.#sceneDescription,
                this.#progress
            )
            const { THREE, OrbitControls } =
                (await this.#hooks.loadRuntimeModules?.()) ||
                (await PcbScene3dRuntimeModules.load())
            this.#three = THREE
            this.#orbitControlsClass = OrbitControls
            if (this.#isDisposed || !this.#viewportNode) return
            this.#createRenderer()
            this.#createSceneGraph()
            this.#createControls()
            this.#bindSelectionInteraction()
            this.#applyToggleVisibility()
            this.#render(true)
            this.#stages.allow('board', THREE)
            await this.#loadGeneratedGeometry('board')
            if (this.#isDisposed) return
            // Copper of a worker joins the scene by itself in its turn.
            const copper = this.#stages.isStarted('copper')
                ? this.#loadGeneratedGeometry('copper')
                : null
            copper?.catch(() => {})
            this.#render()
            const success = await this.#loadDeferredDetail(copper)
            this.#settleReady()
            if (!this.#isDisposed)
                this.#progress.start(success === false ? 'error' : 'complete')
        } catch (error) {
            if (this.#isDisposed) return
            this.#hooks.setDiagnostics?.([
                '3D preview could not start: ' +
                    String(error?.message || error || 'Unknown error.')
            ])
            this.#settleReady()
            this.#progress.start('error')
        }
    }
    /** Creates the Three.js renderer, camera, and scene. */
    #createRenderer() {
        const THREE = this.#three
        const size = PcbScene3dViewportResize.resolveSize(this.#viewportNode)
        this.#renderer = PcbScene3dRuntimeHelpers.createRenderer(THREE, size)
        this.#scene = new THREE.Scene()
        this.#camera = this.#cameraRig.createCamera(
            THREE,
            size.width / size.height,
            this.#initialRadius
        )
        this.#viewportNode?.replaceChildren(this.#renderer.domElement)
    }
    /**
     * Creates the initial board shell, fallback bodies, and placeholder detail
     * groups used by the deferred loading stages.
     * @returns {void}
     */
    #createSceneGraph() {
        const THREE = this.#three
        const board = this.#sceneDescription.board
        this.#viewOrientationGroup = new THREE.Group()
        this.#scene.add(this.#viewOrientationGroup)
        this.#rootGroup = new THREE.Group()
        this.#viewOrientationGroup.add(this.#rootGroup)
        this.#applyViewScale(this.#presetState.get())
        this.#lighting = new PcbScene3dStudioLighting(
            THREE,
            this.#scene,
            this.#renderer,
            board
        )
        // Shows a board at once, until the one with all drills is computed.
        const boardGroup = PcbScene3dGeneratedGeometryBuilder.buildPlainBoard(
            THREE,
            this.#sceneDescription
        )
        this.#lighting.register(boardGroup)
        this.#groups.set('board', boardGroup)
        PcbScene3dRuntimeBoardMeshes.applyBoardFaceSide(
            this.#three,
            boardGroup,
            this.#presetState.get(),
            this.#sceneDescription
        )
        this.#rootGroup.add(boardGroup)
        ;['silkscreen', 'paste', 'copper'].forEach((groupName) => {
            const group = new THREE.Group()
            this.#groups.set(groupName, group)
            this.#rootGroup.add(group)
        })
        this.#solder = new PcbScene3dSolderLayer(this.#groups.get('copper'))
        const fallbackBodiesGroup = new THREE.Group()
        const staticBodiesGroup = new THREE.Group()
        const externalModelsGroup = new THREE.Group()
        const selectionMarkerGroup = new THREE.Group()
        const companionBases = PcbScene3dExternalCompanionFallback.findKept(
            this.#sceneDescription
        )
        this.#sceneDescription.components.forEach((component) => {
            if (component?.renderFallbackBody === false) {
                return
            }
            const isCompanionBase = companionBases.has(component)
            const fallbackBody = PcbScene3dFallbackBodyFactory.build(
                THREE,
                component,
                {
                    companionBase: isCompanionBase,
                    sceneDescription: this.#sceneDescription
                }
            )
            if (isCompanionBase) {
                fallbackBody.rootGroup.userData.scene3dFallbackExternalCompanion = true
            }
            fallbackBodiesGroup.add(fallbackBody.rootGroup)
            const componentKey = PcbScene3dComponentKey.of(component)
            PcbScene3dFallbackVisibility.registerFallbackRoot(
                this.#fallbackBodyRoots,
                componentKey,
                fallbackBody.rootGroup
            )
            this.#registerSelectionRoot(componentKey, fallbackBody.rootGroup)
            this.#componentAdjustmentRegistry.register(
                componentKey,
                fallbackBody.adjustmentGroup
            )
        })
        const staticBodies = PcbScene3dStaticBodyFactory.buildMany(
            THREE,
            this.#placementSceneDescription.staticBodyPlacements,
            this.#placementSceneDescription
        )
        this.#solder.registerStatic(
            THREE,
            this.#placementSceneDescription,
            staticBodies,
            this.#fallbackBodyRoots
        )
        staticBodies.forEach((staticBody) => {
            const selectionKey =
                PcbScene3dStaticBodyFactory.resolveSelectionKey(
                    staticBody.placement
                )
            staticBodiesGroup.add(staticBody.rootGroup)
            ;[
                PcbScene3dComponentKey.of(staticBody.placement),
                selectionKey
            ].forEach((designator) =>
                PcbScene3dFallbackVisibility.markDesignatorRepresented(
                    this.#loadedExternalModelDesignators,
                    designator
                )
            )
            this.#registerSelectionRoot(selectionKey, staticBody.rootGroup)
            this.#componentAdjustmentRegistry.register(
                selectionKey,
                staticBody.adjustmentGroup
            )
        })
        this.#groups.set('fallback-bodies', fallbackBodiesGroup)
        this.#groups.set('static-bodies', staticBodiesGroup)
        this.#groups.set('external-models', externalModelsGroup)
        this.#groups.set('selection-marker', selectionMarkerGroup)
        this.#selectionMarkerOverlay = new PcbScene3dSelectionMarkerOverlay(
            selectionMarkerGroup
        )
        this.#lighting.register(fallbackBodiesGroup, true)
        this.#lighting.register(staticBodiesGroup, true)
        this.#rootGroup.add(fallbackBodiesGroup)
        this.#rootGroup.add(staticBodiesGroup)
        this.#rootGroup.add(externalModelsGroup)
        this.#rootGroup.add(selectionMarkerGroup)
        this.#updateSelectionMarker()
    }
    /**
     * Applies the active preset's scene-scale transform.
     * @param {string} preset
     * @returns {void}
     */
    #applyViewScale(preset) {
        if (!this.#viewOrientationGroup) return
        this.#cameraRig.invalidateBounds()
        const scale = PcbScene3dRuntime.resolveViewScale(
            preset,
            this.#sceneDescription
        )
        const sceneScale = this.#viewOrientationGroup.scale
        if (this.#controls) {
            PcbScene3dCameraRig.followViewScale(
                this.#camera,
                this.#controls,
                sceneScale,
                scale
            )
        }
        if (sceneScale.x !== scale.x || sceneScale.y !== scale.y) {
            this.#lighting?.invalidate()
        }
        sceneScale.set(scale.x, scale.y, scale.z)
        PcbScene3dRuntimeBoardMeshes.applyBoardFaceSide(
            this.#three,
            this.#groups.get('board'),
            preset,
            this.#sceneDescription
        )
        ;['silkscreen', 'paste', 'copper', 'external-models'].forEach(
            (groupName) =>
                PcbScene3dExternalModels.applyViewCompensation(
                    this.#groups.get(groupName),
                    scale
                )
        )
    }
    /**
     * Loads silkscreen, copper, and external model detail after the initial
     * shell render and keeps readiness pending until settlement completes.
     * @param {Promise<any> | null} copper Copper that already loads.
     * @returns {Promise<void>}
     */
    async #loadDeferredDetail(copper) {
        let externalModels = null
        let hasDeferredStageFailure = false
        try {
            await PcbScene3dRuntimeHelpers.yieldToNextFrame(globalThis)
            if (this.#isDisposed) return
            externalModels = new PcbScene3dDeferredModelFinalizer(
                this.#loadExternalModels(),
                {
                    isDisposed: () => this.#isDisposed,
                    onSuccess: (diagnostics) => {
                        if (!hasDeferredStageFailure && diagnostics.length) {
                            this.#hooks.setDiagnostics?.(diagnostics)
                        }
                        this.#applyViewScale(this.#presetState.get())
                        this.#render(true)
                    },
                    onError: (error) => {
                        this.#hooks.setDiagnostics?.([
                            'Deferred 3D detail could not finish loading: ' +
                                String(
                                    error?.message || error || 'Unknown error.'
                                )
                        ])
                        this.#render()
                    }
                }
            )
            this.#progress.start('artwork')
            await this.#loadDeferredSurfaceArtwork().finally(() =>
                this.#stages?.allow('copper', this.#three)
            )
            this.#render()
            await PcbScene3dRuntimeHelpers.yieldToNextFrame(globalThis)
            if (this.#isDisposed) return
            this.#progress.start('copper')
            const metal = await (copper ??
                this.#loadGeneratedGeometry('copper'))
            if (this.#isDisposed) return
            this.#lighting.attachPours(this.#groups, metal)
            await PcbScene3dInkSupport.fit(
                this.#three,
                this.#groups,
                metal,
                this.#sceneDescription.board,
                () => !this.#isDisposed
            )
            if (this.#isDisposed) return
            this.#geometryWorker.dispose()
            this.#applyToggleVisibility()
            this.#render()
            this.#settleReady()
            this.#progress.waitForModels()
            await PcbScene3dRuntimeHelpers.yieldToNextFrame(globalThis)
            if (this.#isDisposed) return
            await externalModels.release()
        } catch (error) {
            if (this.#isDisposed) return
            hasDeferredStageFailure = true
            this.#hooks.setDiagnostics?.([
                'Deferred 3D detail could not finish loading: ' +
                    String(error?.message || error || 'Unknown error.')
            ])
            this.#render()
            this.#settleReady()
            await externalModels
                ?.release({ reportError: false })
                .catch(() => {})
            return false
        }
    }
    /** Builds and attaches surface artwork detail once after the first frame. */
    async #loadDeferredSurfaceArtwork() {
        const didLoad = await PcbScene3dRuntimeSurfaceArtworkLoader.loadAll({
            three: this.#three,
            groups: this.#groups,
            sceneDescription: this.#sceneDescription,
            normalizePoint: PcbScene3dDetailCoordinateNormalizer.create(
                this.#sceneDescription
            ),
            shouldContinue: () => !this.#isDisposed,
            onProgress: this.#progress.observer('artwork')
        })
        if (didLoad) {
            this.#applyViewScale(this.#presetState.get())
        }
    }

    /**
     * Attaches exact worker-built geometry only while its runtime is alive.
     * @param {'board' | 'copper'} kind Generated detail stage.
     * @returns {Promise<any>} Generated geometry without parts or solder.
     */
    async #loadGeneratedGeometry(kind) {
        const group = this.#groups.get(kind)
        if (!group || this.#isDisposed) return
        const detailGroup = await this.#stages.get(kind)
        if (kind === 'copper' && !this.#isDisposed) {
            const texts = await PcbScene3dCopperOutlineTextFactory.load(
                this.#three,
                this.#sceneDescription
            )
            if (texts.children.length) detailGroup.add(texts)
        }
        if (this.#isDisposed) {
            PcbScene3dGeometryTransfer.dispose(detailGroup)
            return
        }
        if (detailGroup.children.length) {
            this.#lighting.register(detailGroup)
            if (kind === 'board') {
                PcbScene3dGeometryTransfer.dispose(group)
                group.clear()
                // Components are picked by rays that also look at the board.
                PcbScene3dTriangleBlocks.attach(detailGroup)
                group.add(...[...detailGroup.children])
            } else group.add(detailGroup)
            this.#applyViewScale(this.#presetState.get())
            this.#applyToggleVisibility()
        }
        return detailGroup
    }
    /**
     * Attempts to load any resolved external 3D models.
     * @returns {Promise<string[]>}
     */
    async #loadExternalModels() {
        const externalModelsGroup = this.#groups.get('external-models')
        if (!externalModelsGroup) return []

        const meshJoiner = new PcbScene3dModelMeshJoiner()
        return PcbScene3dExternalModels.loadIntoScene({
            three: this.#three,
            sceneDescription: this.#placementSceneDescription,
            externalModelsGroup,
            modelLoaderOptions: this.#hooks.modelLoaderOptions,
            modelViewScale: PcbScene3dRuntime.resolveViewScale(
                this.#presetState.get(),
                this.#sceneDescription
            ),
            isDisposed: () => this.#isDisposed,
            onProgress: (completed, total, details) => {
                if (!this.#isDisposed)
                    this.#progress.countModels(completed, total, details)
            },
            onPlacementGroup: (placement, placementGroup, solder) => {
                const componentKey = PcbScene3dComponentKey.of(placement)
                meshJoiner.join(this.#three, placementGroup)
                this.#lighting.register(placementGroup, true)
                PcbScene3dExternalModels.applyViewCompensation(
                    placementGroup,
                    PcbScene3dRuntime.resolveViewScale(
                        this.#presetState.get(),
                        this.#sceneDescription
                    )
                )
                PcbScene3dComponentVisibility.registerModel(
                    placementGroup,
                    placement.externalModel
                )
                this.#registerSelectionRoot(componentKey, placementGroup)
                if (componentKey && componentKey === this.#selectedDesignator)
                    this.#hooks.onSelectedModelsChanged?.()
                const targets = this.#componentAdjustmentRegistry.registerRoot(
                    componentKey,
                    placementGroup
                )
                this.#solder.register(placementGroup, targets, solder)
                PcbScene3dModelSearchPlacement.registerRoot(
                    placement,
                    placementGroup,
                    this.#modelSearchExternalModelRoots
                )
                if (
                    String(placement?.sourceType || '').toLowerCase() ===
                    'board-assembly'
                ) {
                    this.#hasLoadedBoardAssemblyModel = true
                } else {
                    PcbScene3dFallbackVisibility.markExternalModelLoaded(
                        this.#loadedExternalModelDesignators,
                        componentKey
                    )
                }
                this.#applyToggleVisibility()
                // Shows the component now, not only when all models are there.
                this.#renderScheduler.schedule()
            }
        })
    }
    /**
     * Creates and configures orbit/pan/zoom controls using Three's standard
     * OrbitControls implementation in the same z-up world as the PCB scene.
     * @returns {void}
     */
    #createControls() {
        if (!this.#camera || !this.#renderer || !this.#orbitControlsClass) {
            return
        }
        const domElement = this.#renderer.domElement
        if (!domElement) {
            return
        }
        this.#controls = new this.#orbitControlsClass(this.#camera, domElement)
        PcbScene3dCameraRig.configure(this.#controls, this.#initialRadius)
        this.#setView(this.#presetState.get(), this.#hooks.fitToView)
        this.#bindListener(this.#controls, 'change', () => {
            this.#renderScheduler.schedule()
        })
        this.#cameraGlide = new PcbScene3dCameraGlide(
            this.#camera,
            this.#controls
        )
        this.#bindListener(this.#controls, 'start', () => {
            this.#cameraRig.stopFitting()
            this.#cameraGlide?.finish()
        })
        this.#bindListener(domElement, 'contextmenu', (event) => {
            event.preventDefault?.()
        })
        this.#bindListener(window, 'resize', () => this.#handleResize())
        this.#resizeObserver = PcbScene3dViewportResize.observe(
            globalThis,
            this.#viewportNode,
            () => this.#handleResize()
        )
    }
    /** @returns {void} */
    #bindSelectionInteraction() {
        if (!this.#renderer || !this.#camera || !this.#three) {
            return
        }
        const picker = new PcbScene3dComponentPicker(this.#three)
        const domElement = this.#renderer.domElement
        this.#componentPointer = new PcbScene3dComponentPointer(domElement, {
            pick: (position) =>
                picker.pick(position, {
                    domElement,
                    camera: this.#camera,
                    boardGroup: this.#groups.get('board'),
                    componentGroups: [
                        this.#groups.get('external-models'),
                        this.#groups.get('static-bodies'),
                        this.#groups.get('fallback-bodies')
                    ]
                }),
            select: (selection) => {
                this.#setSelectedDesignator(selection?.designator)
                this.#hooks.setSelection?.(selection)
            }
        })
    }

    /** @returns {void} */
    #handleResize() {
        if (!this.#renderer || !this.#camera) {
            return
        }

        const size = PcbScene3dViewportResize.resolveSize(this.#viewportNode)
        this.#renderer.setSize(size.width, size.height, false)
        PcbScene3dCameraRig.applyAspect(this.#camera, size.width / size.height)
        this.#controls?.update?.()
        this.#render(true)
    }

    /** @param {PropertyKey[][] | null} [changedPaths] @returns {void} */
    #applyToggleVisibility(changedPaths = null) {
        this.#cameraRig.invalidateBounds()
        this.#lighting?.invalidate()
        if (changedPaths) this.#solder?.invalidate()
        this.#visibilityGraph.apply(
            {
                groups: this.#groups,
                toggles: this.#toggles,
                fallbackBodyRoots: this.#fallbackBodyRoots,
                loadedExternalModelDesignators:
                    this.#loadedExternalModelDesignators,
                modelSearchExternalModelRoots:
                    this.#modelSearchExternalModelRoots,
                hasLoadedBoardAssemblyModel: this.#hasLoadedBoardAssemblyModel,
                selectionRoots: this.#selectionRoots,
                selectedDesignator: this.#selectedDesignator,
                hiddenDesignators: this.#hiddenComponentDesignators
            },
            changedPaths
        )
    }

    /** Rebuilds the flat selected-component marker overlay. */
    #updateSelectionMarker() {
        this.#selectionMarkerOverlay?.update(
            this.#three,
            this.#sceneDescription,
            this.#selectedDesignator,
            this.isComponentHidden(this.#selectedDesignator),
            PcbScene3dDetailCoordinateNormalizer.create(this.#sceneDescription),
            { color: SELECTION_HIGHLIGHT_COLOR }
        )
    }

    /** @param {boolean} [fit] Recalculate the framing if no user input has taken over. */
    #render(fit = false) {
        if (!this.#renderer || !this.#scene || !this.#camera) {
            return
        }

        this.#lighting.prepare(this.#camera)
        this.#solder.prepare(
            this.#hiddenComponentDesignators,
            (this.#toggles['external-models'] &&
                !this.#hasLoadedBoardAssemblyModel) ||
                this.#groups.get('fallback-bodies').visible,
            this.#toggles.solder
        )
        if (fit)
            this.#cameraRig.fitView(this.#camera, this.#viewOrientationGroup)
        this.#cameraRig.fitDepth(this.#camera, this.#viewOrientationGroup)
        this.#netHighlight.drawScene(
            this.#renderer,
            this.#scene,
            this.#camera,
            this.#groups,
            this.#toggles.copper
        )
        this.#netHighlight.render(
            this.#three,
            this.#renderer,
            this.#camera,
            this.#rootGroup,
            this.#sceneDescription,
            this.#toggles.copper
        )
        this.#componentPointer?.refresh()
    }

    /** Settles the runtime-ready promise exactly once. */
    #settleReady() {
        if (this.#hasSettledReady) {
            return
        }
        this.#hasSettledReady = true
        this.#resolveReadyPromise?.()
        this.#resolveReadyPromise = null
    }

    /**
     * Binds one runtime event listener for cleanup.
     * @param {EventTarget} node
     * @param {string} type
     * @param {(event: any) => void} listener
     * @returns {void}
     */
    #bindListener(node, type, listener) {
        node.addEventListener?.(type, listener, { passive: false })
        this.#listeners.push({ node, type, listener })
    }

    /** @param {string} designator @param {any} rootObject */
    #registerSelectionRoot(designator, rootObject) {
        PcbScene3dSelectionStyler.registerSelectionRoot(
            this.#selectionRoots,
            designator,
            rootObject
        )

        if (String(designator || '').trim() === this.#selectedDesignator) {
            // A newly loaded selected variant can also hide earlier siblings.
            if (rootObject.userData?.scene3dVariantGroupKey)
                this.#solder?.invalidate()
            PcbScene3dSelectionStyler.applySelection(
                this.#selectionRoots,
                '',
                this.#selectedDesignator,
                SELECTION_HIGHLIGHT_COLOR
            )
        }
    }

    /** @param {string | undefined} designator */
    #setSelectedDesignator(designator) {
        const normalizedDesignator = String(designator || '').trim()
        if (normalizedDesignator === this.#selectedDesignator) {
            return
        }

        PcbScene3dSelectionStyler.applySelection(
            this.#selectionRoots,
            this.#selectedDesignator,
            normalizedDesignator,
            SELECTION_HIGHLIGHT_COLOR
        )
        this.#selectedDesignator = normalizedDesignator
        this.#refreshComponents()
    }

    /**
     * Resolves the scene-scale transform for one named preset.
     * @param {string} preset Preset name.
     * @param {{ yAxis?: string, coordinateSystem?: string } | null} [sceneDescription] Scene coordinate metadata.
     * @returns {{ x: number, y: number, z: number }}
     */
    static resolveViewScale(preset, sceneDescription = null) {
        return PcbScene3dViewScale.resolve(preset, sceneDescription)
    }
}
