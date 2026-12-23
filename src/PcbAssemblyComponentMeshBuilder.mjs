import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyModelSeating } from './PcbAssemblyModelSeating.mjs'
import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbAssemblyStaticBodyMeshBuilder } from './PcbAssemblyStaticBodyMeshBuilder.mjs'
import { PcbScene3dExternalPlacementDefaults } from './PcbScene3dExternalPlacementDefaults.mjs'
import { PcbScene3dFootprintBodyBuilder } from './PcbScene3dFootprintBodyBuilder.mjs'
import { PcbScene3dMeasuredBodies } from './PcbScene3dMeasuredBodies.mjs'
import { PcbScene3dModelAlignment } from './PcbScene3dModelAlignment.mjs'
import { PcbScene3dModelPlacements } from './PcbScene3dModelPlacements.mjs'

/**
 * Builds component body and external model meshes for assembly exports.
 */
export class PcbAssemblyComponentMeshBuilder {
    /**
     * Builds component meshes and component-model diagnostics.
     * @param {{ components?: object[], externalPlacements?: object[], staticBodyPlacements?: object[] }} sceneDescription Prepared scene description.
     * @param {{ modelMeshLoader?: (placement: object) => Promise<object | object[]>, includeModels?: boolean, renderFallbackBodies?: boolean }} [options] Build options.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} [progress] Progress tracker.
     * @returns {Promise<{ meshes: object[], diagnostics: object[] }>}
     */
    static async build(sceneDescription, options = {}, progress = null) {
        const renderSceneDescription =
            PcbScene3dExternalPlacementDefaults.apply(sceneDescription)
        const diagnostics = []
        const meshes = [
            ...PcbAssemblyComponentMeshBuilder.#buildFallbackComponentMeshes(
                renderSceneDescription,
                options
            ),
            ...PcbAssemblyStaticBodyMeshBuilder.build(renderSceneDescription)
        ]
        const loader =
            typeof options.modelMeshLoader === 'function'
                ? options.modelMeshLoader
                : null

        if (loader && options.includeModels !== false) {
            meshes.push(
                ...(await PcbAssemblyComponentMeshBuilder.#buildModelMeshes(
                    renderSceneDescription,
                    loader,
                    diagnostics,
                    progress
                ))
            )
        }

        if (options.includeModels !== false) {
            PcbAssemblyComponentMeshBuilder.#appendMissingModelDiagnostics(
                renderSceneDescription,
                diagnostics
            )
        }

        return { meshes, diagnostics }
    }

    /**
     * Builds external component model meshes.
     * @param {{ components?: object[], externalPlacements?: object[] }} sceneDescription Prepared scene description.
     * @param {(placement: object) => Promise<object | object[]>} loader Model mesh loader.
     * @param {object[]} diagnostics Mutable diagnostics list.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @returns {Promise<object[]>}
     */
    static async #buildModelMeshes(
        sceneDescription,
        loader,
        diagnostics,
        progress
    ) {
        const meshes = []
        const frame = PcbAssemblySceneFrame.resolve(sceneDescription)
        const companions = new Set(
            PcbScene3dModelPlacements.companions(sceneDescription)
        )
        const placements = [
            ...PcbAssemblyComponentMeshBuilder.#array(
                sceneDescription?.externalPlacements
            ),
            ...companions
        ].filter(
            (placement) =>
                placement?.externalModel &&
                placement?.renderAsBoundingBox !== true
        )

        for (
            let placementIndex = 0;
            placementIndex < placements.length;
            placementIndex += 1
        ) {
            const placement = placements[placementIndex]

            try {
                const loaded = await loader(placement)
                const loadedMeshes = (
                    Array.isArray(loaded) ? loaded : [loaded]
                ).filter(Boolean)
                const preparedMeshes =
                    PcbAssemblyComponentMeshBuilder.#prepareLoadedComponentMeshes(
                        loadedMeshes,
                        placement
                    )
                // The file of a companion does not say how high it stands.
                const seatShift = companions.has(placement)
                    ? PcbAssemblyModelSeating.shiftZ(
                          preparedMeshes,
                          sceneDescription,
                          placement
                      )
                    : 0
                preparedMeshes.forEach((mesh, index) => {
                    meshes.push(
                        PcbAssemblyComponentMeshBuilder.#componentModelMesh(
                            mesh,
                            placement,
                            seatShift,
                            preparedMeshes.length,
                            index,
                            frame
                        )
                    )
                })
                PcbAssemblyComponentMeshBuilder.#appendModelDiagnostic(
                    placement,
                    diagnostics
                )
            } catch (error) {
                diagnostics.push(
                    PcbAssemblyComponentMeshBuilder.#diagnostic(
                        'warning',
                        'component_model_conversion_failed',
                        'Could not convert 3D model for ' +
                            String(placement?.designator || 'component') +
                            ': ' +
                            String(error?.message || error)
                    )
                )
            }
            await progress?.advance?.(
                1,
                'Loading component models ' +
                    (placementIndex + 1) +
                    '/' +
                    placements.length,
                {
                    stage: 'models',
                    completed: placementIndex + 1,
                    total: placements.length
                }
            )
        }

        return meshes
    }

    /**
     * Places one prepared component model mesh.
     * @param {object} prepared Model mesh, scaled and turned in its own axes.
     * @param {object} placement Component placement.
     * @param {number} seatShift Height that puts the model on its mount plane.
     * @param {number} meshCount Number of loaded meshes for this placement.
     * @param {number} meshIndex Loaded mesh index.
     * @param {import('./PcbAssemblySceneFrame.mjs').SceneFrame} frame Scene frame.
     * @returns {object}
     */
    static #componentModelMesh(
        prepared,
        placement,
        seatShift,
        meshCount,
        meshIndex,
        frame
    ) {
        const designator = PcbAssemblyMeshUtils.safeName(
            placement?.designator || 'component'
        )
        const offset = PcbAssemblyComponentMeshBuilder.#modelOffset(
            placement?.modelTransform
        )

        return PcbAssemblySceneFrame.placeModel(
            {
                ...PcbAssemblyComponentMeshBuilder.#translateMesh3d(prepared, {
                    ...offset,
                    z: offset.z + seatShift
                }),
                name:
                    'component-' +
                    designator +
                    (meshCount > 1 ? '-' + (meshIndex + 1) : ''),
                color: PcbAssemblyColor.baseColorOf(prepared),
                ...PcbAssemblyComponentMeshBuilder.#placementOpacity(
                    placement,
                    prepared
                )
            },
            {
                ...placement,
                modelTransform: null
            },
            frame
        )
    }

    /**
     * Builds procedural component bodies for components without loaded models.
     * @param {{ components?: object[], externalPlacements?: object[] }} sceneDescription Prepared scene description.
     * @param {{ includeModels?: boolean, renderFallbackBodies?: boolean }} options Build options.
     * @returns {object[]}
     */
    static #buildFallbackComponentMeshes(sceneDescription, options) {
        if (options.renderFallbackBodies === false) {
            return []
        }

        const externalKeys = new Set(
            PcbAssemblyComponentMeshBuilder.#array(
                sceneDescription?.externalPlacements
            )
                .filter((placement) => placement?.externalModel)
                .map((placement) => PcbScene3dComponentKey.of(placement))
                .filter(Boolean)
        )
        const staticKeys =
            PcbAssemblyComponentMeshBuilder.#staticBodyKeys(sceneDescription)
        const includeModels = options.includeModels !== false
        const frame = PcbAssemblySceneFrame.resolve(sceneDescription)

        return PcbAssemblyComponentMeshBuilder.#array(
            sceneDescription?.components
        )
            .filter((component) =>
                PcbAssemblyComponentMeshBuilder.#shouldBuildFallbackBody(
                    component,
                    externalKeys,
                    staticKeys,
                    includeModels
                )
            )
            .flatMap((component, index) =>
                PcbAssemblyComponentMeshBuilder.#fallbackComponentMeshes(
                    PcbScene3dMeasuredBodies.drawn(component),
                    index,
                    frame
                )
            )
    }

    /**
     * Builds all fallback meshes for one component.
     * @param {object} component Component scene entry.
     * @param {number} index Component index.
     * @param {import('./PcbAssemblySceneFrame.mjs').SceneFrame} frame Scene frame.
     * @returns {object[]}
     */
    static #fallbackComponentMeshes(component, index, frame) {
        const designator = PcbAssemblyMeshUtils.safeName(
            component?.designator || 'fallback-' + (index + 1)
        )
        const opacity = PcbAssemblyComponentMeshBuilder.#placementOpacity(
            component,
            {}
        )
        const bodySize = component?.body?.sizeMil || {}
        const localMeshes = [
            PcbAssemblyComponentMeshBuilder.#fallbackBodyMesh(
                'component-' + designator + '-body',
                component?.body,
                bodySize
            ),
            ...PcbAssemblyComponentMeshBuilder.#fallbackAccessoryMeshes(
                designator,
                component
            )
        ]

        return localMeshes.map((mesh) =>
            PcbAssemblySceneFrame.placeComponentBody(
                {
                    ...mesh,
                    ...opacity
                },
                component,
                frame
            )
        )
    }

    /**
     * Builds package accessory meshes in placement-local orientation.
     * @param {string} designator Sanitized component designator.
     * @param {object} component Component scene entry.
     * @returns {object[]}
     */
    static #fallbackAccessoryMeshes(designator, component) {
        return PcbScene3dFootprintBodyBuilder.accessoryBoxes(
            component?.body
        ).map((box) =>
            PcbAssemblyMeshUtils.box(
                'component-' + designator + '-' + box.role + '-' + box.index,
                {
                    x: box.x,
                    y: box.y,
                    z: box.z,
                    width: box.width,
                    depth: box.depth,
                    height: box.height,
                    color: PcbAssemblyColor.fromDisplay(box.color)
                }
            )
        )
    }

    /**
     * Builds one procedural fallback body mesh.
     * @param {string} name Mesh name.
     * @param {object | undefined} body Component body descriptor.
     * @param {object} bodySize Body size in mils.
     * @returns {object}
     */
    static #fallbackBodyMesh(name, body, bodySize) {
        const width = Number(bodySize?.width) || 20
        const depth = Number(bodySize?.depth) || 20
        const height = Number(bodySize?.height) || 10
        if (
            body?.family === 'test-point' ||
            body?.family === 'radial-capacitor'
        ) {
            return PcbAssemblyMeshUtils.cylinder(name, {
                radius: Math.max(width, depth) / 2,
                height,
                color: [...PcbAssemblyColor.DEFAULT]
            })
        }

        return PcbAssemblyMeshUtils.box(name, {
            width,
            depth,
            height,
            color: [...PcbAssemblyColor.DEFAULT]
        })
    }

    /**
     * Returns whether a procedural body should be emitted for one component.
     * @param {object} component Component scene entry.
     * @param {Set<string>} externalKeys Designators with external placements.
     * @param {Set<string>} staticKeys Designators whose body the file describes.
     * @param {boolean} includeModels Whether model export is enabled.
     * @returns {boolean}
     */
    static #shouldBuildFallbackBody(
        component,
        externalKeys,
        staticKeys,
        includeModels
    ) {
        if (!component || component.renderFallbackBody === false) {
            return false
        }

        if (component.renderFallbackBody === true) {
            return Boolean(component?.body?.sizeMil)
        }

        // Pads do not tell whether there is a body at all, as jumpers and net
        // ties have none. A solid needs a model that it stands in for.
        if (component.measuredBody && !component.externalModel) {
            return false
        }

        const componentKey = PcbScene3dComponentKey.of(component)
        if (componentKey && staticKeys.has(componentKey)) return false
        if (
            includeModels &&
            (component?.externalModel ||
                (componentKey && externalKeys.has(componentKey)))
        ) {
            return false
        }

        return Boolean(component?.body?.sizeMil)
    }

    /**
     * Collects the parts whose body the board file describes itself.
     * @param {{ staticBodyPlacements?: object[] }} sceneDescription Prepared scene description.
     * @returns {Set<string>}
     */
    static #staticBodyKeys(sceneDescription) {
        return new Set(
            PcbAssemblyComponentMeshBuilder.#array(
                sceneDescription?.staticBodyPlacements
            )
                .filter((placement) =>
                    PcbAssemblyStaticBodyMeshBuilder.isBuildable(placement)
                )
                .map((placement) => PcbScene3dComponentKey.of(placement))
                .filter(Boolean)
        )
    }

    /**
     * Applies the model-local transforms except the offset.
     * @param {object[]} meshes All loaded meshes of one model.
     * @param {object} placement Component placement.
     * @returns {object[]}
     */
    static #prepareLoadedComponentMeshes(meshes, placement) {
        const modelTransform = placement?.modelTransform || {}
        const scale =
            PcbAssemblyComponentMeshBuilder.#modelScale(modelTransform)
        const boardNormalRotation =
            PcbScene3dModelAlignment.rotationDeg(modelTransform)
        const turned = meshes.map((mesh) => {
            const prepared = PcbAssemblyComponentMeshBuilder.#rotateMesh(
                PcbAssemblyComponentMeshBuilder.#scaleMesh(
                    PcbAssemblyComponentMeshBuilder.#cloneMesh(mesh),
                    scale
                ),
                modelTransform?.rotationDeg || {}
            )

            return boardNormalRotation
                ? PcbAssemblyComponentMeshBuilder.#rotateMesh(
                      prepared,
                      boardNormalRotation,
                      false
                  )
                : prepared
        })

        return PcbAssemblyComponentMeshBuilder.#alignMeshes(
            turned,
            modelTransform
        )
    }

    /**
     * Moves and scales the turned meshes of one model together.
     * @param {object[]} meshes Turned meshes.
     * @param {object} modelTransform Model transform metadata.
     * @returns {object[]}
     */
    static #alignMeshes(meshes, modelTransform) {
        const bounds = PcbAssemblyComponentMeshBuilder.#meshBounds3d(meshes)
        const origin = PcbScene3dModelAlignment.origin(modelTransform, bounds)
        const scale = PcbScene3dModelAlignment.scale(modelTransform, bounds)

        return meshes.map((mesh) => {
            const moved = origin
                ? PcbAssemblyComponentMeshBuilder.#translateMesh3d(mesh, {
                      x: -origin.x,
                      y: -origin.y,
                      z: -origin.z
                  })
                : mesh

            return scale
                ? PcbAssemblyComponentMeshBuilder.#scaleMesh(moved, scale)
                : moved
        })
    }

    /**
     * Clones mesh vertices so model-local transforms do not mutate loader output.
     * @param {object} mesh Source mesh.
     * @returns {object}
     */
    static #cloneMesh(mesh) {
        return {
            ...mesh,
            vertices: PcbAssemblyComponentMeshBuilder.#array(
                mesh?.vertices
            ).map((vertex) => [
                Number(vertex?.[0] || 0),
                Number(vertex?.[1] || 0),
                Number(vertex?.[2] || 0)
            ])
        }
    }

    /**
     * Applies per-axis mesh scale.
     * @param {object} mesh Mesh data.
     * @param {{ x?: number, y?: number, z?: number }} scale Scale factors.
     * @returns {object}
     */
    static #scaleMesh(mesh, scale) {
        return {
            ...mesh,
            vertices: PcbAssemblyComponentMeshBuilder.#array(
                mesh?.vertices
            ).map((vertex) => [
                Number(vertex?.[0] || 0) * (Number(scale?.x) || 1),
                Number(vertex?.[1] || 0) * (Number(scale?.y) || 1),
                Number(vertex?.[2] || 0) * (Number(scale?.z) || 1)
            ])
        }
    }

    /**
     * Applies model-local rotation.
     * @param {object} mesh Mesh data.
     * @param {{ x?: number, y?: number, z?: number }} rotationDeg Rotation angles.
     * @param {boolean} [invert] Whether to use legacy inverted rotation signs.
     * @returns {object}
     */
    static #rotateMesh(mesh, rotationDeg, invert = true) {
        const sign = invert ? -1 : 1
        return {
            ...mesh,
            vertices: PcbAssemblyComponentMeshBuilder.#array(
                mesh?.vertices
            ).map((vertex) =>
                PcbAssemblyComponentMeshBuilder.#rotatePoint(
                    {
                        x: Number(vertex?.[0] || 0),
                        y: Number(vertex?.[1] || 0),
                        z: Number(vertex?.[2] || 0)
                    },
                    {
                        x: sign * Number(rotationDeg?.x || 0),
                        y: sign * Number(rotationDeg?.y || 0),
                        z: sign * Number(rotationDeg?.z || 0)
                    }
                )
            )
        }
    }

    /**
     * Rotates one point around X, Y, then Z.
     * @param {{ x: number, y: number, z: number }} point Source point.
     * @param {{ x?: number, y?: number, z?: number }} rotationDeg Rotation angles.
     * @returns {number[]}
     */
    static #rotatePoint(point, rotationDeg) {
        const afterX = PcbAssemblyComponentMeshBuilder.#rotatePointX(
            point,
            Number(rotationDeg.x || 0)
        )
        const afterY = PcbAssemblyComponentMeshBuilder.#rotatePointY(
            afterX,
            Number(rotationDeg.y || 0)
        )
        const afterZ = PcbAssemblyComponentMeshBuilder.#rotatePointZ(
            afterY,
            Number(rotationDeg.z || 0)
        )
        return [afterZ.x, afterZ.y, afterZ.z]
    }

    /**
     * Rotates a point around X.
     * @param {{ x: number, y: number, z: number }} point Source point.
     * @param {number} angleDeg Angle in degrees.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #rotatePointX(point, angleDeg) {
        const angle = (angleDeg * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        return {
            x: point.x,
            y: point.y * cos - point.z * sin,
            z: point.y * sin + point.z * cos
        }
    }

    /**
     * Rotates a point around Y.
     * @param {{ x: number, y: number, z: number }} point Source point.
     * @param {number} angleDeg Angle in degrees.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #rotatePointY(point, angleDeg) {
        const angle = (angleDeg * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        return {
            x: point.x * cos + point.z * sin,
            y: point.y,
            z: -point.x * sin + point.z * cos
        }
    }

    /**
     * Rotates a point around Z.
     * @param {{ x: number, y: number, z: number }} point Source point.
     * @param {number} angleDeg Angle in degrees.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #rotatePointZ(point, angleDeg) {
        const angle = (angleDeg * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        return {
            x: point.x * cos - point.y * sin,
            y: point.x * sin + point.y * cos,
            z: point.z
        }
    }

    /**
     * Translates mesh vertices in 3D.
     * @param {object} mesh Mesh data.
     * @param {{ x?: number, y?: number, z?: number }} offset Translation.
     * @returns {object}
     */
    static #translateMesh3d(mesh, offset) {
        return {
            ...mesh,
            vertices: PcbAssemblyComponentMeshBuilder.#array(
                mesh?.vertices
            ).map((vertex) => [
                Number(vertex?.[0] || 0) + Number(offset?.x || 0),
                Number(vertex?.[1] || 0) + Number(offset?.y || 0),
                Number(vertex?.[2] || 0) + Number(offset?.z || 0)
            ])
        }
    }

    /**
     * Computes the common 3D bounds of all meshes of one model.
     * @param {object[]} meshes Model meshes.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number }}
     */
    static #meshBounds3d(meshes) {
        const bounds = {
            minX: Infinity,
            maxX: -Infinity,
            minY: Infinity,
            maxY: -Infinity,
            minZ: Infinity,
            maxZ: -Infinity
        }
        for (const mesh of meshes) {
            for (const vertex of PcbAssemblyComponentMeshBuilder.#array(
                mesh?.vertices
            )) {
                const [x, y, z] = [0, 1, 2].map((axis) =>
                    Number(vertex?.[axis] || 0)
                )
                bounds.minX = Math.min(bounds.minX, x)
                bounds.maxX = Math.max(bounds.maxX, x)
                bounds.minY = Math.min(bounds.minY, y)
                bounds.maxY = Math.max(bounds.maxY, y)
                bounds.minZ = Math.min(bounds.minZ, z)
                bounds.maxZ = Math.max(bounds.maxZ, z)
            }
        }
        return bounds
    }

    /**
     * Resolves model-local scale.
     * @param {object} modelTransform Model transform metadata.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #modelScale(modelTransform) {
        const scale = modelTransform?.scale || {}
        return {
            x: Number(scale.x ?? 1) || 1,
            y: Number(scale.y ?? 1) || 1,
            z: Number(scale.z ?? 1) || 1
        }
    }

    /**
     * Resolves model-local offset.
     * @param {object} modelTransform Model transform metadata.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #modelOffset(modelTransform) {
        const offset = modelTransform?.offsetMil || {}
        return {
            x: Number(offset.x ?? modelTransform?.dxMil ?? 0),
            y: Number(offset.y ?? modelTransform?.dyMil ?? 0),
            z: Number(offset.z ?? modelTransform?.dzMil ?? 0)
        }
    }

    /**
     * Resolves opacity metadata to preserve in exported materials.
     * @param {object} placement Component placement or fallback component.
     * @param {object} mesh Mesh metadata.
     * @returns {{ opacity?: number }}
     */
    static #placementOpacity(placement, mesh) {
        const opacity = Number(mesh?.opacity ?? placement?.bodyOpacity)
        return Number.isFinite(opacity) && opacity > 0 && opacity < 1
            ? { opacity }
            : {}
    }

    /**
     * Adds a format-specific component model diagnostic.
     * @param {object} placement Component placement.
     * @param {object[]} diagnostics Mutable diagnostics list.
     * @returns {void}
     */
    static #appendModelDiagnostic(placement, diagnostics) {
        const format = String(
            placement?.externalModel?.format || ''
        ).toLowerCase()
        if (format === 'wrl' || format === 'vrml') {
            diagnostics.push(
                PcbAssemblyComponentMeshBuilder.#diagnostic(
                    'info',
                    'component_wrl_faceted_step',
                    'Converted WRL model for ' +
                        String(placement?.designator || 'component') +
                        ' as faceted geometry.'
                )
            )
            return
        }

        if (format === 'step' || format === 'stp') {
            diagnostics.push(
                PcbAssemblyComponentMeshBuilder.#diagnostic(
                    'info',
                    'component_step_faceted_export',
                    'Included STEP model for ' +
                        String(placement?.designator || 'component') +
                        ' through export mesh geometry.'
                )
            )
        }
    }

    /**
     * Adds diagnostics for components without a model or a body of their own.
     * @param {{ components?: object[], externalPlacements?: object[] }} sceneDescription Scene description.
     * @param {object[]} diagnostics Mutable diagnostics list.
     * @returns {void}
     */
    static #appendMissingModelDiagnostics(sceneDescription, diagnostics) {
        const placementKeys = new Set(
            PcbAssemblyComponentMeshBuilder.#array(
                sceneDescription?.externalPlacements
            )
                .map((placement) => PcbScene3dComponentKey.of(placement))
                .filter(Boolean)
        )
        const staticKeys =
            PcbAssemblyComponentMeshBuilder.#staticBodyKeys(sceneDescription)

        PcbAssemblyComponentMeshBuilder.#array(
            sceneDescription?.components
        ).forEach((component) => {
            const designator = String(component?.designator || '').trim()
            if (
                !designator ||
                component?.externalModel ||
                placementKeys.has(PcbScene3dComponentKey.of(component)) ||
                staticKeys.has(PcbScene3dComponentKey.of(component))
            ) {
                return
            }

            diagnostics.push(
                PcbAssemblyComponentMeshBuilder.#diagnostic(
                    'warning',
                    'component_model_missing',
                    'No resolved 3D model was available for ' + designator + '.'
                )
            )
        })
    }

    /**
     * Creates a normalized diagnostic object.
     * @param {string} severity Diagnostic severity.
     * @param {string} code Diagnostic code.
     * @param {string} message User-facing message.
     * @returns {object}
     */
    static #diagnostic(severity, code, message) {
        return { severity, code, message }
    }

    /**
     * Normalizes a value to an array.
     * @param {unknown} value Candidate value.
     * @returns {any[]}
     */
    static #array(value) {
        return Array.isArray(value) ? value : []
    }
}
