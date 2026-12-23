import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dWorkProgress } from './PcbScene3dWorkProgress.mjs'
import { PcbScene3dCameraGlide } from './PcbScene3dCameraGlide.mjs'
import { PcbScene3dCameraRig } from './PcbScene3dCameraRig.mjs'
import { PcbScene3dCircuitJsonAdapter } from './PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dComponentVisibility } from './PcbScene3dComponentVisibility.mjs'
import { PcbScene3dComponentAdjustment } from './PcbScene3dComponentAdjustment.mjs'
import { PcbScene3dComponentAdjustmentRegistry } from './PcbScene3dComponentAdjustmentRegistry.mjs'
import { PcbScene3dComponentBounds } from './PcbScene3dComponentBounds.mjs'
import { PcbScene3dComponentPicker } from './PcbScene3dComponentPicker.mjs'
import { PcbScene3dComponentPointer } from './PcbScene3dComponentPointer.mjs'
import { PcbScene3dCompanionBasePlacementAdjuster } from './PcbScene3dCompanionBasePlacementAdjuster.mjs'
import { PcbScene3dCopperFactory } from './PcbScene3dCopperFactory.mjs'
import { PcbScene3dCopperOutlineTextFactory } from './PcbScene3dCopperOutlineTextFactory.mjs'
import { PcbScene3dDetailCoordinateNormalizer } from './PcbScene3dDetailCoordinateNormalizer.mjs'
import { PcbScene3dDeferredModelFinalizer } from './PcbScene3dDeferredModelFinalizer.mjs'
import { PcbScene3dGeometryTransfer } from './PcbScene3dGeometryTransfer.mjs'
import { PcbScene3dGeometryWorkerClient } from './PcbScene3dGeometryWorkerClient.mjs'
import { PcbScene3dExternalCompanionFallback } from './PcbScene3dExternalCompanionFallback.mjs'
import { PcbScene3dExternalModels } from './PcbScene3dExternalModels.mjs'
import { PcbScene3dExternalPlacementDefaults } from './PcbScene3dExternalPlacementDefaults.mjs'
import { PcbScene3dFallbackBodyFactory } from './PcbScene3dFallbackBodyFactory.mjs'
import { PcbScene3dFallbackVisibility } from './PcbScene3dFallbackVisibility.mjs'
import { PcbScene3dInteractionHints } from './PcbScene3dInteractionHints.mjs'
import { PcbScene3dModelSearchPlacement } from './PcbScene3dModelSearchPlacement.mjs'
import { PcbScene3dPresetState } from './PcbScene3dPresetState.mjs'
import { PcbScene3dRenderScheduler } from './PcbScene3dRenderScheduler.mjs'
import { PcbScene3dRuntimeBoardMeshes } from './PcbScene3dRuntimeBoardMeshes.mjs'
import { PcbScene3dRuntimeHelpers } from './PcbScene3dRuntimeHelpers.mjs'
import { PcbScene3dRuntimeSurfaceArtworkLoader } from './PcbScene3dRuntimeSurfaceArtworkLoader.mjs'
import { PcbScene3dSelectionMarkerOverlay } from './PcbScene3dSelectionMarkerOverlay.mjs'
import { PcbScene3dSelectionSource } from './PcbScene3dSelectionSource.mjs'
import { PcbScene3dSelectionStyler } from './PcbScene3dSelectionStyler.mjs'
import { PcbScene3dStaticBodyFactory } from './PcbScene3dStaticBodyFactory.mjs'
import { PcbScene3dViewportResize } from './PcbScene3dViewportResize.mjs'
import { PcbScene3dViewScale } from './PcbScene3dViewScale.mjs'
import { PcbScene3dVisibilityGraph } from './PcbScene3dVisibilityGraph.mjs'
const COPPER_HALF_MIL = PcbScene3dCopperFactory.visualHalfThicknessMil()
const Z_MIL = {
    paste: COPPER_HALF_MIL + 0.28,
    silk: COPPER_HALF_MIL + 0.12
}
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
    #scene
    #camera
    #orbitControlsClass
    #controls
    #cameraGlide
    #resizeObserver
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
    #hasLoadedBoardAssemblyModel
    #selectedDesignator
    #initialRadius
    #presetState
    #isDisposed
    #readyPromise
    #resolveReadyPromise
    #hasSettledReady
    #modelProgress
    #renderScheduler
    #visibilityGraph
    #geometryWorker
    /**
     * @param {HTMLElement} viewportNode
     * @param {any} sceneDescription Scene description or CircuitJSON model.
     * @param {{ setDiagnostics?: (messages: string[]) => void, setSelection?: (selection: any | null) => void, loadRuntimeModules?: () => Promise<{ THREE: any, OrbitControls: any }>, translate?: ((key: string) => string) | null, onProgress?: (row: { stage: string, completed?: number, total?: number }) => void, modelLoaderOptions?: object, geometryWorkerOptions?: object }} [hooks]
     */
    constructor(viewportNode, sceneDescription, hooks = {}) {
        const renderModel =
            PcbScene3dRuntime.#normalizeSceneDescription(sceneDescription)
        this.#viewportNode = viewportNode
        this.#sceneDescription = renderModel
        this.#placementSceneDescription =
            PcbScene3dCompanionBasePlacementAdjuster.adjust(renderModel)
        this.#hooks = hooks
        this.#toggles = {
            'external-models': true,
            'fallback-bodies': false,
            'model-search-models': true,
            copper: true
        }
        this.#groups = new Map()
        this.#listeners = []
        this.#three = null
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
    /** @param {string} preset */
    setPreset(preset) {
        this.#cameraGlide?.finish()
        const normalizedPreset = this.#presetState.set(preset)
        this.#applyViewScale(normalizedPreset)
        PcbScene3dInteractionHints.configureControls(
            this.#controls,
            this.#three,
            normalizedPreset
        )
        if (!this.#camera) {
            return
        }
        PcbScene3dCameraRig.applyPreset(
            this.#camera,
            this.#controls,
            normalizedPreset,
            this.#sceneDescription
        )
        this.#render()
    }
    /** @param {string} toggleName @param {boolean} enabled */
    setToggle(toggleName, enabled) {
        if (!(toggleName in this.#toggles)) {
            return
        }
        this.#toggles[toggleName] = enabled
        this.#applyToggleVisibility([['toggles', toggleName]])
        this.#render()
    }
    /** @param {string} designator */
    setSelectedDesignator(designator) {
        this.#setSelectedDesignator(designator)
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
        this.#cameraGlide.moveTo(
            PcbScene3dCameraRig.resolveCenteredPose(
                this.#cameraGlide.restingPose,
                bounds,
                this.#camera,
                this.#controls
            )
        )
    }
    /** @param {string} designator @param {boolean} hidden */
    setComponentHidden(designator, hidden) {
        if (
            !PcbScene3dComponentVisibility.setHidden(
                this.#hiddenComponentDesignators,
                designator,
                hidden
            )
        ) {
            return
        }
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
            this.#hooks.onProgress?.({
                stage: 'board',
                work: PcbScene3dWorkProgress.estimate(this.#sceneDescription)
            })
            const { THREE, OrbitControls } =
                (await this.#hooks.loadRuntimeModules?.()) ||
                (await PcbScene3dRuntime.#loadThreeRuntimeModules())
            this.#three = THREE
            this.#orbitControlsClass = OrbitControls
            if (this.#isDisposed || !this.#viewportNode) return
            this.#createRenderer()
            this.#createSceneGraph()
            this.#createControls()
            this.#bindSelectionInteraction()
            this.#applyToggleVisibility()
            this.#render()
            await this.#loadGeneratedGeometry('board')
            if (this.#isDisposed) return
            this.#render()
            const success = await this.#loadDeferredDetail()
            this.#settleReady()
            if (!this.#isDisposed)
                this.#hooks.onProgress?.({
                    stage: success === false ? 'error' : 'complete'
                })
        } catch (error) {
            if (this.#isDisposed) return
            this.#hooks.setDiagnostics?.([
                '3D preview could not start: ' +
                    String(error?.message || error || 'Unknown error.')
            ])
            this.#settleReady()
            this.#hooks.onProgress?.({ stage: 'error' })
        }
    }
    /**
     * Creates the Three.js renderer, camera, and scene.
     * @returns {void}
     */
    #createRenderer() {
        const THREE = this.#three
        const size = PcbScene3dViewportResize.resolveSize(this.#viewportNode)
        this.#renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance'
        })
        this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        this.#renderer.setSize(size.width, size.height, false)
        this.#renderer.domElement.className = 'scene-3d__canvas'
        this.#renderer.domElement.style.width = '100%'
        this.#renderer.domElement.style.height = '100%'
        this.#scene = new THREE.Scene()
        const aspect = size.width / size.height
        this.#camera = new THREE.PerspectiveCamera(
            PcbScene3dCameraRig.resolveFieldOfView(aspect),
            aspect,
            10,
            Math.max(this.#initialRadius * 30, 25000)
        )
        this.#camera.up.set(0, 0, 1)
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
        const ambientLight = new THREE.AmbientLight(0xffffff, 1.8)
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.6)
        keyLight.position.set(0.8, 0.7, 1.3).multiplyScalar(this.#initialRadius)
        const fillLight = new THREE.DirectionalLight(0xe8f3ff, 0.9)
        fillLight.position
            .set(-0.9, -0.4, 0.8)
            .multiplyScalar(this.#initialRadius * 0.8)
        this.#scene.add(ambientLight, keyLight, fillLight)
        const boardGroup = new THREE.Group()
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
        const fallbackBodiesGroup = new THREE.Group()
        const staticBodiesGroup = new THREE.Group()
        const externalModelsGroup = new THREE.Group()
        const selectionMarkerGroup = new THREE.Group()
        this.#sceneDescription.components.forEach((component) => {
            if (component?.renderFallbackBody === false) {
                return
            }
            const isCompanionBase =
                PcbScene3dExternalCompanionFallback.shouldKeepFallback(
                    this.#sceneDescription,
                    component
                )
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
        PcbScene3dStaticBodyFactory.buildMany(
            THREE,
            this.#placementSceneDescription.staticBodyPlacements
        ).forEach((staticBody) => {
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
        this.#rootGroup.add(fallbackBodiesGroup)
        this.#rootGroup.add(staticBodiesGroup)
        this.#rootGroup.add(externalModelsGroup)
        this.#rootGroup.add(selectionMarkerGroup)
        this.#updateSelectionMarker()
        const boardSpan = Math.max(board.widthMil, board.heightMil, 1)
        this.#scene.fog = new THREE.Fog(
            0xf4f0ea,
            boardSpan * 2.2,
            boardSpan * 7
        )
    }
    /**
     * Applies the active preset's scene-scale transform.
     * @param {string} preset
     * @returns {void}
     */
    #applyViewScale(preset) {
        if (!this.#viewOrientationGroup) return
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
     * @returns {Promise<void>}
     */
    async #loadDeferredDetail() {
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
                        this.#render()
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
            this.#hooks.onProgress?.({ stage: 'artwork' })
            await this.#loadDeferredSurfaceArtwork()
            this.#render()
            await PcbScene3dRuntimeHelpers.yieldToNextFrame(globalThis)
            if (this.#isDisposed) return
            this.#hooks.onProgress?.({ stage: 'copper' })
            await this.#loadGeneratedGeometry('copper')
            if (this.#isDisposed) return
            this.#applyToggleVisibility()
            this.#render()
            this.#settleReady()
            if (this.#modelProgress)
                this.#hooks.onProgress?.(this.#modelProgress)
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
    /**
     * Builds and attaches surface artwork detail once after the first frame.
     * @returns {Promise<void>}
     */
    async #loadDeferredSurfaceArtwork() {
        let didLoad = false
        const baseZ = this.#sceneDescription.board.thicknessMil / 2
        const silkscreen = this.#sceneDescription.detail.silkscreen || {}
        const overlays = [
            ['silkscreen', silkscreen, Z_MIL.silk, true],
            ['paste', this.#sceneDescription.detail.paste, Z_MIL.paste, false]
        ]
        for (const [groupName, artwork, z, prepareFonts] of overlays) {
            if (artwork == null) continue
            const loaded = PcbScene3dRuntimeSurfaceArtworkLoader.load({
                three: this.#three,
                group: this.#groups.get(groupName),
                artwork,
                topZ: baseZ + z,
                bottomZ: -(baseZ + z),
                normalizePoint: (x, y) => this.#normalizeDetailPoint(x, y),
                shouldContinue: () => !this.#isDisposed,
                prepareFonts,
                stage: groupName,
                onProgress: this.#hooks.onProgress,
                embeddedFonts: this.#sceneDescription.detail.embeddedFonts
            })
            didLoad = (await loaded) || didLoad
        }
        if (didLoad) {
            this.#applyViewScale(this.#presetState.get())
        }
    }

    /**
     * Attaches exact worker-built geometry only while its runtime is alive.
     * @param {'board' | 'copper'} kind Generated detail stage.
     * @returns {Promise<void>}
     */
    async #loadGeneratedGeometry(kind) {
        const group = this.#groups.get(kind)
        if (!group || group.children.length || this.#isDisposed) {
            return
        }
        const detailGroup = await this.#geometryWorker.build(
            this.#three,
            kind,
            this.#sceneDescription,
            this.#hooks.onProgress
        )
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
            if (kind === 'board') group.add(...[...detailGroup.children])
            else group.add(detailGroup)
            this.#applyViewScale(this.#presetState.get())
            this.#applyToggleVisibility()
        }
    }
    /**
     * Attempts to load any resolved external 3D models.
     * @returns {Promise<string[]>}
     */
    async #loadExternalModels() {
        const externalModelsGroup = this.#groups.get('external-models')
        if (!externalModelsGroup) {
            return []
        }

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
            onProgress: (completed, total) => {
                if (this.#isDisposed) return
                this.#modelProgress = { stage: 'models', completed, total }
                this.#hooks.onProgress?.(
                    this.#hasSettledReady
                        ? this.#modelProgress
                        : { ...this.#modelProgress, background: true }
                )
            },
            onPlacementGroup: (placement, placementGroup) => {
                const componentKey = PcbScene3dComponentKey.of(placement)
                PcbScene3dExternalModels.applyViewCompensation(
                    placementGroup,
                    PcbScene3dRuntime.resolveViewScale(
                        this.#presetState.get(),
                        this.#sceneDescription
                    )
                )
                this.#registerSelectionRoot(componentKey, placementGroup)
                PcbScene3dComponentAdjustment.findTargets(
                    placementGroup
                ).forEach((target) => {
                    this.#componentAdjustmentRegistry.register(
                        componentKey,
                        target
                    )
                })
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
        const THREE = this.#three
        const domElement = this.#renderer?.domElement
        if (!domElement) {
            return
        }
        this.#controls = new this.#orbitControlsClass(this.#camera, domElement)
        this.#controls.enableDamping = false
        this.#controls.screenSpacePanning = true
        this.#controls.minDistance = 140
        this.#controls.maxDistance = this.#initialRadius * 8
        this.#controls.target.set(0, 0, 0)
        PcbScene3dInteractionHints.configureControls(
            this.#controls,
            THREE,
            this.#presetState.get()
        )
        PcbScene3dCameraRig.applyPreset(
            this.#camera,
            this.#controls,
            this.#presetState.get(),
            this.#sceneDescription
        )
        this.#bindListener(this.#controls, 'change', () => {
            this.#renderScheduler.schedule()
        })
        this.#cameraGlide = new PcbScene3dCameraGlide(
            this.#camera,
            this.#controls
        )
        this.#bindListener(this.#controls, 'start', () =>
            this.#cameraGlide?.finish()
        )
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
        this.#render()
    }

    /** @param {PropertyKey[][] | null} [changedPaths] @returns {void} */
    #applyToggleVisibility(changedPaths = null) {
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

    /**
     * Rebuilds the flat selected-component marker overlay.
     * @returns {void}
     */
    #updateSelectionMarker() {
        this.#selectionMarkerOverlay?.update(
            this.#three,
            this.#sceneDescription,
            this.#selectedDesignator,
            PcbScene3dComponentVisibility.isHidden(
                this.#hiddenComponentDesignators,
                this.#selectedDesignator
            ),
            (x, y) => this.#normalizeDetailPoint(x, y),
            { color: SELECTION_HIGHLIGHT_COLOR }
        )
    }

    /** @returns {void} */
    #render() {
        if (!this.#renderer || !this.#scene || !this.#camera) {
            return
        }

        this.#renderer.render(this.#scene, this.#camera)
        this.#componentPointer?.refresh()
    }

    /**
     * Settles the runtime-ready promise exactly once.
     * @returns {void}
     */
    #settleReady() {
        if (this.#hasSettledReady) {
            return
        }
        this.#hasSettledReady = true
        this.#resolveReadyPromise?.()
        this.#resolveReadyPromise = null
    }

    /**
     * Normalizes one board coordinate into the scene's centered board plane.
     * @param {number} x
     * @param {number} y
     * @returns {{ x: number, y: number }}
     */
    #normalizeBoardPoint(x, y) {
        return {
            x: Number(x || 0) - this.#sceneDescription.board.centerX,
            y: Number(y || 0) - this.#sceneDescription.board.centerY
        }
    }

    /**
     * Normalizes one detail coordinate into the scene's centered board plane.
     * @param {number} x
     * @param {number} y
     * @returns {{ x: number, y: number }}
     */
    #normalizeDetailPoint(x, y) {
        return PcbScene3dDetailCoordinateNormalizer.normalize(
            this.#sceneDescription,
            x,
            y
        )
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
        this.#applyToggleVisibility([['componentRevision']])
        this.#updateSelectionMarker()
        this.#render()
    }

    /**
     * Converts direct CircuitJSON inputs into the renderer scene model.
     * @param {any} sceneDescription Scene description or CircuitJSON model.
     * @returns {any}
     */
    static #normalizeSceneDescription(sceneDescription) {
        const normalizedScene =
            PcbScene3dCircuitJsonAdapter.isDirectCircuitJsonModel(
                sceneDescription
            )
                ? PcbScene3dCircuitJsonAdapter.build(sceneDescription)
                : sceneDescription
        return PcbScene3dExternalPlacementDefaults.apply(normalizedScene)
    }

    /**
     * Loads the browser Three.js runtime modules used by the scene.
     * @returns {Promise<{ THREE: any, OrbitControls: any }>}
     */
    static async #loadThreeRuntimeModules() {
        const versionKey = new URL(import.meta.url).searchParams.get('v') || ''
        const suffix = versionKey ? '?v=' + encodeURIComponent(versionKey) : ''
        const [THREE, { OrbitControls }] = await Promise.all([
            import('/node_modules/three/build/three.module.js' + suffix),
            import(
                '/node_modules/three/examples/jsm/controls/OrbitControls.js' +
                    suffix
            )
        ])
        return { THREE, OrbitControls }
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
