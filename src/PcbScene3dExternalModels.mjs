import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dCopperSeat } from './PcbScene3dCopperSeat.mjs'
import { PcbScene3dBoardAssemblyPresentation } from './PcbScene3dBoardAssemblyPresentation.mjs'
import { PcbScene3dBoardAssemblyPlacement } from './PcbScene3dBoardAssemblyPlacement.mjs'
import { PcbScene3dBoardAssemblyTransform } from './PcbScene3dBoardAssemblyTransform.mjs'
import { PcbScene3dExternalModelGroupLoader } from './PcbScene3dExternalModelGroupLoader.mjs'
import { PcbScene3dExternalModelOpacity } from './PcbScene3dExternalModelOpacity.mjs'
import { PcbScene3dExternalModelPlacementRepair } from './PcbScene3dExternalModelPlacementRepair.mjs'
import { PcbScene3dExternalModelLoadOrder } from './PcbScene3dExternalModelLoadOrder.mjs'
import { PcbScene3dModelTransform } from './PcbScene3dModelTransform.mjs'
import { PcbScene3dExternalPlacementDefaults } from './PcbScene3dExternalPlacementDefaults.mjs'
import { PcbScene3dModelContacts } from './PcbScene3dModelContacts.mjs'
import { PcbScene3dModelAlignment } from './PcbScene3dModelAlignment.mjs'
import { PcbScene3dModelBounds } from './PcbScene3dModelBounds.mjs'
import { PcbScene3dModelIdentity } from './PcbScene3dModelIdentity.mjs'
import { PcbScene3dModelLoadProgress } from './PcbScene3dModelLoadProgress.mjs'
import { PcbScene3dModelPlacements } from './PcbScene3dModelPlacements.mjs'
import { PcbScene3dModelContent } from './PcbScene3dModelContent.mjs'
import { PcbScene3dMountRig } from './PcbScene3dMountRig.mjs'
import { PcbScene3dStepLoader } from './PcbScene3dStepLoader.mjs'
import { PcbScene3dViewCompensation } from './PcbScene3dViewCompensation.mjs'

/**
 * Loads external 3D models into the Three.js PCB scene.
 */
export class PcbScene3dExternalModels {
    /**
     * Loads all available external models into the supplied group.
     * @param {{ three: any, sceneDescription: any, externalModelsGroup: any, modelViewScale?: { x?: number, y?: number, z?: number }, isDisposed?: () => boolean, onProgress?: (completed: number, total: number, details: { share: number, model?: string }) => void, onPlacementGroup?: (placement: any, placementGroup: any, solder?: any) => void, stepLoader?: PcbScene3dStepLoader, modelLoaderOptions?: object }} options
     * @returns {Promise<string[]>}
     */
    static async loadIntoScene(options) {
        const modelLoaderOptions = PcbScene3dModelContent.createFetchScope(
            options?.modelLoaderOptions
        )
        const placements = PcbScene3dExternalModelLoadOrder.sort(
            PcbScene3dExternalModels.#resolvePlacements(
                options?.sceneDescription
            )
        )
        const externalModelsGroup = options?.externalModelsGroup
        if (!placements.length || !externalModelsGroup || !options?.three) {
            return []
        }

        /** @type {Map<string, string[]>} */
        const failures = new Map()
        const progress = new PcbScene3dModelLoadProgress(
            placements,
            options.onProgress,
            modelLoaderOptions
        )
        const ownsStepLoader = !options?.stepLoader
        const stepLoader =
            options?.stepLoader ||
            new PcbScene3dStepLoader({
                onProgress: options.onProgress
                    ? (share) => progress.read(share)
                    : null
            })
        const cachedModelGroups = new Map()
        const contacts = new PcbScene3dModelContacts(
            options.three,
            options.sceneDescription
        )
        let processedPlacements = 0

        try {
            for (const placement of placements) {
                if (options?.isDisposed?.()) {
                    break
                }

                progress.begin(placement)
                try {
                    const loadedGroup =
                        await PcbScene3dExternalModels.#loadPlacementGroup(
                            options.three,
                            placement,
                            stepLoader,
                            cachedModelGroups,
                            options?.modelViewScale,
                            options?.sceneDescription,
                            modelLoaderOptions
                        )
                    if (!loadedGroup || options?.isDisposed?.()) {
                        continue
                    }
                    externalModelsGroup.add(loadedGroup)
                    PcbScene3dExternalModelPlacementRepair.apply(
                        options.three,
                        options?.sceneDescription,
                        placement,
                        loadedGroup
                    )
                    if (
                        PcbScene3dCopperSeat.hasCopper(options.sceneDescription)
                    ) {
                        PcbScene3dCopperSeat.placeExternal(
                            options.three,
                            options.sceneDescription.board,
                            placement,
                            loadedGroup,
                            contacts
                        )
                    }
                    PcbScene3dExternalModelPlacementRepair.isolatePlacementMaterials(
                        loadedGroup
                    )
                    const solder = contacts.apply(
                        placement,
                        loadedGroup,
                        Boolean(options?.onPlacementGroup)
                    )
                    PcbScene3dExternalModelOpacity.apply(
                        options.three,
                        placement,
                        loadedGroup
                    )
                    options?.onPlacementGroup?.(placement, loadedGroup, solder)
                    processedPlacements += 1
                    if (processedPlacements % 12 === 0) {
                        await PcbScene3dExternalModels.#yieldToMainThread()
                    }
                } catch (error) {
                    if (
                        PcbScene3dExternalModels.#isDeferredContentError(
                            placement,
                            error,
                            modelLoaderOptions
                        )
                    ) {
                        continue
                    }
                    PcbScene3dExternalModels.#recordFailure(
                        failures,
                        placement,
                        error
                    )
                } finally {
                    if (!options.isDisposed?.()) progress.finish()
                }
            }
        } finally {
            if (ownsStepLoader) {
                stepLoader.dispose?.()
            }
        }

        return PcbScene3dExternalModels.#failureDiagnostics(failures)
    }

    /**
     * Groups one placement failure with other placements failing identically.
     * @param {Map<string, string[]>} failures Failure message to designators.
     * @param {object} placement External-model placement.
     * @param {unknown} error Model loading failure.
     * @returns {void}
     */
    static #recordFailure(failures, placement, error) {
        const message = String(error?.message || error || 'Unknown error.')
        const designators = failures.get(message) || []
        designators.push(String(placement?.designator || 'component'))
        failures.set(message, designators)
    }

    /**
     * Builds one compact diagnostic per distinct failure so a model shared by
     * many components is reported once instead of once per placement.
     * @param {Map<string, string[]>} failures Failure message to designators.
     * @returns {string[]}
     */
    static #failureDiagnostics(failures) {
        const visibleDesignatorLimit = 5
        return [...failures].map(([message, designators]) => {
            const visible = designators.slice(0, visibleDesignatorLimit)
            const hiddenCount = designators.length - visible.length
            return (
                'Could not load external model for ' +
                visible.join(', ') +
                (hiddenCount > 0 ? ' (+' + hiddenCount + ' more)' : '') +
                ': ' +
                message
            )
        })
    }

    /**
     * Returns whether a failure represents an intentionally deferred model.
     * @param {object} placement External-model placement.
     * @param {unknown} error Model loading failure.
     * @param {object} modelLoaderOptions Scoped model loading options.
     * @returns {boolean}
     */
    static #isDeferredContentError(placement, error, modelLoaderOptions) {
        const model = placement?.externalModel
        return Boolean(
            model &&
            PcbScene3dModelContent.isUnavailableError(error) &&
            !PcbScene3dModelContent.hasLocal(model) &&
            !PcbScene3dModelContent.canFetch(modelLoaderOptions)
        )
    }

    /**
     * Applies the active view mirror compensation to loaded model geometry.
     * @param {any} externalModelsGroup Root group containing placed models.
     * @param {{ x?: number, y?: number, z?: number } | null | undefined} viewScale Active scene view scale.
     * @returns {void}
     */
    static applyViewCompensation(externalModelsGroup, viewScale) {
        PcbScene3dViewCompensation.apply(externalModelsGroup, viewScale)
    }

    /**
     * Resolves the external-model placements the runtime should render.
     * @param {{ board?: { widthMil?: number, heightMil?: number, thicknessMil?: number }, boardAssemblyModel?: any, components?: any[], externalPlacements?: any[] }} sceneDescription
     * @returns {any[]}
     */
    static #resolvePlacements(sceneDescription) {
        const renderSceneDescription =
            PcbScene3dExternalPlacementDefaults.apply(sceneDescription)
        const boardAssemblyPlacement = PcbScene3dBoardAssemblyPlacement.build(
            renderSceneDescription
        )
        if (boardAssemblyPlacement) {
            return [boardAssemblyPlacement]
        }

        return PcbScene3dModelPlacements.resolve(renderSceneDescription)
    }

    /**
     * Loads one model group for one resolved placement.
     * @param {any} THREE
     * @param {{ mountSide?: string, rotationDeg?: number, positionMil?: { x?: number, y?: number, z?: number }, modelTransform?: object, externalModel?: any }} placement
     * @param {PcbScene3dStepLoader} stepLoader
     * @param {Map<string, any>} cachedModelGroups
     * @param {{ x?: number, y?: number, z?: number } | null | undefined} modelViewScale Active scene view scale.
     * @param {object | null | undefined} sceneDescription Scene description.
     * @param {object | null | undefined} modelLoaderOptions Model loader options.
     * @returns {Promise<any>}
     */
    static async #loadPlacementGroup(
        THREE,
        placement,
        stepLoader,
        cachedModelGroups,
        modelViewScale,
        sceneDescription,
        modelLoaderOptions
    ) {
        const model = placement?.externalModel
        if (!model) {
            throw new Error('Placement has no resolved model.')
        }

        const templateGroup =
            await PcbScene3dExternalModels.#loadCachedModelGroup(
                THREE,
                model,
                stepLoader,
                cachedModelGroups,
                modelLoaderOptions
            )

        return PcbScene3dExternalModels.#buildPlacementWrapper(
            THREE,
            placement,
            PcbScene3dExternalModels.#cloneModelGroup(templateGroup),
            modelViewScale,
            sceneDescription
        )
    }

    /**
     * Loads or reuses one model template group for repeated placements that
     * resolve to the same source identity.
     * @param {any} THREE
     * @param {any} model
     * @param {PcbScene3dStepLoader} stepLoader
     * @param {Map<string, any>} cachedModelGroups
     * @param {object | null | undefined} modelLoaderOptions Model loader options.
     * @returns {Promise<any>}
     */
    static async #loadCachedModelGroup(
        THREE,
        model,
        stepLoader,
        cachedModelGroups,
        modelLoaderOptions
    ) {
        const identity = PcbScene3dExternalModels.#resolveModelIdentity(model)
        if (cachedModelGroups.has(identity)) {
            return cachedModelGroups.get(identity)
        }

        const modelGroup = await PcbScene3dExternalModels.#loadModelGroup(
            THREE,
            model,
            stepLoader,
            modelLoaderOptions
        )
        if (modelGroup?.userData) modelGroup.userData.scene3dModel = true
        cachedModelGroups.set(identity, modelGroup)

        return modelGroup
    }

    /**
     * Loads one raw model group without placement-specific mount transforms.
     * @param {any} THREE
     * @param {any} model
     * @param {PcbScene3dStepLoader} stepLoader
     * @param {object | null | undefined} modelLoaderOptions Model loader options.
     * @returns {Promise<any>}
     */
    static async #loadModelGroup(THREE, model, stepLoader, modelLoaderOptions) {
        return PcbScene3dExternalModelGroupLoader.load(
            THREE,
            model,
            stepLoader,
            new URL(import.meta.url).searchParams.get('v') || '',
            modelLoaderOptions || {}
        )
    }

    /**
     * Wraps one loaded model group in its placement-specific mount rig.
     * @param {any} THREE
     * @param {{ mountSide?: string, modelTransform?: object, designator?: string }} placement
     * @param {any} modelGroup
     * @param {{ x?: number, y?: number, z?: number } | null | undefined} modelViewScale Active scene view scale.
     * @param {object | null | undefined} sceneDescription Scene description.
     * @returns {any}
     */
    static #buildPlacementWrapper(
        THREE,
        placement,
        modelGroup,
        modelViewScale,
        sceneDescription
    ) {
        if (PcbScene3dExternalModels.#isBoardAssemblyPlacement(placement)) {
            return PcbScene3dExternalModels.#buildBoardAssemblyWrapper(
                THREE,
                placement,
                modelGroup,
                sceneDescription
            )
        }

        const mountRig = PcbScene3dMountRig.create(THREE, placement)
        const wrapperGroup = mountRig.rootGroup
        const viewCompensationGroup = new THREE.Group()
        const adjustmentGroup = new THREE.Group()
        const componentKey = PcbScene3dComponentKey.of(placement) || 'component'
        wrapperGroup.userData.scene3dSelection = {
            designator: componentKey,
            sourceType: 'external-model'
        }
        const variantGroupKey = String(
            placement?.coLocatedVariantGroupKey || ''
        ).trim()
        if (variantGroupKey) {
            wrapperGroup.userData.scene3dVariantGroupKey = variantGroupKey
        }
        adjustmentGroup.userData.scene3dAdjustmentTarget = true
        adjustmentGroup.userData.scene3dAdjustmentDesignator = componentKey
        adjustmentGroup.userData.scene3dAdjustmentBaseline =
            PcbScene3dModelTransform.authored(placement?.modelTransform || {})
        viewCompensationGroup.userData.scene3dViewCompensation = true
        viewCompensationGroup.userData.scene3dSourceFrameScale =
            PcbScene3dExternalModels.#resolveSourceFrameScale(placement)
        viewCompensationGroup.userData.scene3dViewCompensationAxes =
            PcbScene3dExternalModels.#resolveViewCompensationAxes(placement)
        // The frame of a model differs from a mirrored board in y alone, no
        // matter on which axis the active view mirrors the scene.
        viewCompensationGroup.userData.scene3dViewCompensationAxisSources = {
            y: 'board-mirror'
        }
        PcbScene3dViewCompensation.applyToGroup(
            viewCompensationGroup,
            modelViewScale
        )
        PcbScene3dExternalModels.#wrapPlacementOrientation(
            wrapperGroup,
            mountRig.orientationGroup,
            viewCompensationGroup
        )
        const modelTransform = placement?.modelTransform || {}
        const pose = PcbScene3dModelTransform.resolve(
            placement,
            modelGroup.userData?.scene3dSourceBoundsMil,
            sceneDescription
        )
        Object.assign(modelGroup.userData, pose.repairs)
        modelGroup.position.set(0, 0, 0)
        PcbScene3dExternalModels.#applyModelRotation(
            THREE,
            modelGroup,
            pose.rotationDeg
        )
        PcbScene3dExternalModels.#applyModelScale(modelGroup, pose.scale)
        const alignedGroup = PcbScene3dModelAlignment.wrap(
            THREE,
            modelGroup,
            modelTransform
        )
        alignedGroup.position.set(pose.offsetMil.x, pose.offsetMil.y, 0)
        PcbScene3dModelBounds.seatOnMountPlane(THREE, alignedGroup, {
            sceneDescription,
            placement
        })
        alignedGroup.position.z += pose.offsetMil.z
        adjustmentGroup.add(
            PcbScene3dExternalModels.#wrapTilt(THREE, alignedGroup, placement)
        )
        mountRig.faceGroup.add(adjustmentGroup)

        return wrapperGroup
    }

    /**
     * Tilts a model around the position of its placement.
     * @param {any} THREE
     * @param {any} modelGroup Aligned and seated model group.
     * @param {{ tiltDeg?: { x: number, y: number, z: number } }} placement
     * @returns {any}
     */
    static #wrapTilt(THREE, modelGroup, placement) {
        const tilt = placement?.tiltDeg
        if (!tilt) return modelGroup

        const tiltGroup = new THREE.Group()
        tiltGroup.rotation.set(
            (tilt.x * Math.PI) / 180,
            (tilt.y * Math.PI) / 180,
            (tilt.z * Math.PI) / 180,
            'XYZ'
        )
        tiltGroup.add(modelGroup)

        return tiltGroup
    }

    /**
     * Wraps a full board assembly model in board-local scene coordinates.
     * @param {any} THREE
     * @param {{ positionMil?: { x?: number, y?: number, z?: number }, board?: { widthMil?: number, heightMil?: number, thicknessMil?: number }, sourceFrameScale?: { y?: number } }} placement
     * @param {any} modelGroup
     * @param {{ sourceFormat?: string } | null | undefined} sceneDescription Scene description.
     * @returns {any}
     */
    static #buildBoardAssemblyWrapper(
        THREE,
        placement,
        modelGroup,
        sceneDescription
    ) {
        const wrapperGroup = new THREE.Group()
        const positionMil = placement?.positionMil || {}

        PcbScene3dBoardAssemblyPresentation.apply(
            modelGroup,
            placement?.board,
            {
                sourceFormat: sceneDescription?.sourceFormat
            }
        )
        PcbScene3dBoardAssemblyTransform.apply(modelGroup, placement)
        wrapperGroup.position.set(
            Number(positionMil.x || 0),
            Number(positionMil.y || 0),
            Number(positionMil.z || 0)
        )
        wrapperGroup.userData.scene3dPlacementType = 'board-assembly'
        wrapperGroup.add(modelGroup)

        return wrapperGroup
    }

    /**
     * Checks whether one placement represents a full board assembly model.
     * @param {{ sourceType?: string, externalModel?: { origin?: string } }} placement
     * @returns {boolean}
     */
    static #isBoardAssemblyPlacement(placement) {
        return (
            String(placement?.sourceType || '').toLowerCase() ===
                'board-assembly' ||
            String(placement?.externalModel?.origin || '').toLowerCase() ===
                'board-assembly'
        )
    }

    /**
     * Places view compensation before footprint orientation so scene mirrors
     * cancel globally instead of reflecting each rotated model locally.
     * @param {any} wrapperGroup Placement root group.
     * @param {any} orientationGroup Placement orientation group.
     * @param {any} viewCompensationGroup View compensation group.
     * @returns {void}
     */
    static #wrapPlacementOrientation(
        wrapperGroup,
        orientationGroup,
        viewCompensationGroup
    ) {
        if (
            typeof wrapperGroup?.remove === 'function' &&
            typeof wrapperGroup?.add === 'function'
        ) {
            wrapperGroup.remove(orientationGroup)
            wrapperGroup.add(viewCompensationGroup)
        } else if (Array.isArray(wrapperGroup?.children)) {
            const orientationIndex =
                wrapperGroup.children.indexOf(orientationGroup)
            if (orientationIndex !== -1) {
                wrapperGroup.children.splice(
                    orientationIndex,
                    1,
                    viewCompensationGroup
                )
            }
        }

        viewCompensationGroup.add(orientationGroup)
    }

    /**
     * Resolves the model source-frame scale applied before footprint rotation.
     * @param {{ externalModel?: { origin?: string } }} placement Placement metadata.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #resolveSourceFrameScale(placement) {
        if (placement?.sourceFrameScale) return placement.sourceFrameScale
        if (!PcbScene3dExternalModels.#isEmbeddedExternalModel(placement)) {
            return { x: 1, y: 1, z: 1 }
        }

        return { x: 1, y: -1, z: 1 }
    }

    /**
     * Resolves view compensation axes for one placement wrapper.
     * @param {{ externalModel?: { origin?: string } }} placement Placement metadata.
     * @returns {{ x?: boolean, y?: boolean, z?: boolean }}
     */
    static #resolveViewCompensationAxes(placement) {
        if (placement?.sourceFrameScale) return { x: false, y: false, z: false }
        if (!PcbScene3dExternalModels.#isEmbeddedExternalModel(placement)) {
            return { x: false, y: true, z: false }
        }

        return { x: false, y: false, z: false }
    }

    /**
     * Checks whether a placement uses an embedded Altium model source frame.
     * @param {{ externalModel?: { origin?: string } }} placement Placement metadata.
     * @returns {boolean}
     */
    static #isEmbeddedExternalModel(placement) {
        return (
            String(placement?.externalModel?.origin || '').toLowerCase() ===
            'embedded'
        )
    }

    /**
     * Applies KiCad's 3D model rotation order to one loaded model group.
     * @param {any} THREE Three.js namespace.
     * @param {any} modelGroup Loaded model group.
     * @param {{ x?: number, y?: number, z?: number }} modelRotation Model rotation.
     * @returns {void}
     */
    static #applyModelRotation(THREE, modelGroup, modelRotation) {
        const x = (-Number(modelRotation.x || 0) * Math.PI) / 180
        const y = (-Number(modelRotation.y || 0) * Math.PI) / 180
        const z = (-Number(modelRotation.z || 0) * Math.PI) / 180

        if (THREE?.Matrix4 && modelGroup?.quaternion?.setFromRotationMatrix) {
            const rotationMatrix = new THREE.Matrix4()
                .makeRotationZ(z)
                .multiply(new THREE.Matrix4().makeRotationY(y))
                .multiply(new THREE.Matrix4().makeRotationX(x))

            modelGroup.quaternion.setFromRotationMatrix(rotationMatrix)
            return
        }

        if (!modelGroup?.rotation) {
            return
        }

        modelGroup.rotation.x = x
        modelGroup.rotation.y = y
        modelGroup.rotation.z = z
    }

    /**
     * Applies model scale while preserving importer unit conversion already on
     * the loaded group.
     * @param {any} modelGroup Loaded model group.
     * @param {{ x: number, y: number, z: number }} scale Placement scale.
     * @returns {void}
     */
    static #applyModelScale(modelGroup, scale) {
        if (!modelGroup?.scale) {
            return
        }

        modelGroup.scale.x *= scale.x
        modelGroup.scale.y *= scale.y
        modelGroup.scale.z *= scale.z
    }

    /**
     * Clones one cached model template so per-placement transforms do not
     * mutate the shared base geometry.
     * @param {any} modelGroup
     * @returns {any}
     */
    static #cloneModelGroup(modelGroup) {
        if (typeof modelGroup?.clone === 'function') {
            return modelGroup.clone(true)
        }

        return modelGroup
    }

    /**
     * Resolves one stable cache key for repeated placements of the same model.
     * @param {{ origin?: string, sourceStream?: string, relativePath?: string, name?: string, checksum?: number | null, format?: string }} model
     * @returns {string}
     */
    static #resolveModelIdentity(model) {
        return PcbScene3dModelIdentity.resolve(model)
    }

    /**
     * Yields control back to the browser during long model-placement runs so
     * large boards do not monopolize the main thread.
     * @returns {Promise<void>}
     */
    static async #yieldToMainThread() {
        if (typeof requestAnimationFrame === 'function') {
            await new Promise((resolve) => {
                requestAnimationFrame(() => resolve())
            })
            return
        }

        await new Promise((resolve) => {
            setTimeout(resolve, 0)
        })
    }
}
