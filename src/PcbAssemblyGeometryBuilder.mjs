import { PcbAssemblyDrilledStrokeOutline } from './PcbAssemblyDrilledStrokeOutline.mjs'
import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbAssemblyBoardSubstrateBuilder } from './PcbAssemblyBoardSubstrateBuilder.mjs'
import { PcbAssemblyComponentMeshBuilder } from './PcbAssemblyComponentMeshBuilder.mjs'
import { PcbAssemblyFillGeometryResolver } from './PcbAssemblyFillGeometryResolver.mjs'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyPadMeshBuilder } from './PcbAssemblyPadMeshBuilder.mjs'
import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'
import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbAssemblyTextMeshBuilder } from './PcbAssemblyTextMeshBuilder.mjs'
import { PcbScene3dExternalPlacementDefaults } from './PcbScene3dExternalPlacementDefaults.mjs'

const COPPER_THICKNESS_MIL = 2.2
const SILKSCREEN_THICKNESS_MIL = 0.8
const PASTE_THICKNESS_MIL = 0.8
const BOARD_COLOR = PcbAssemblyColor.fromDisplay([0.05, 0.32, 0.18])
const COPPER_COLOR = PcbAssemblyColor.fromDisplay([0.85, 0.62, 0.12])
const SILKSCREEN_COLOR = PcbAssemblyColor.fromDisplay([0.96, 0.95, 0.9])
const PASTE_COLOR = PcbAssemblyColor.fromDisplay([0.78, 0.76, 0.72])

/**
 * Converts a prepared 3D scene description into exportable faceted meshes.
 */
export class PcbAssemblyGeometryBuilder {
    /**
     * Builds assembly meshes and diagnostics.
     * @param {{ board?: object, detail?: object, components?: object[], externalPlacements?: object[] }} sceneDescription Prepared scene description.
     * @param {{ modelMeshLoader?: (placement: object) => Promise<object | object[]>, includeModels?: boolean, renderFallbackBodies?: boolean, progress?: { advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void>, finish?: (message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } }} [options] Build options.
     * @returns {Promise<{ meshes: object[], diagnostics: object[] }>}
     */
    static async build(sceneDescription, options = {}) {
        const renderSceneDescription =
            PcbScene3dExternalPlacementDefaults.apply(sceneDescription)
        const diagnostics = []
        const progress = options.progress || null
        const boardMeshes = PcbAssemblyGeometryBuilder.#buildBoardMeshes(
            renderSceneDescription
        )
        await progress?.advance?.(1, 'Building board substrate', {
            stage: 'board'
        })
        const copperMeshes =
            await PcbAssemblyGeometryBuilder.#buildCopperMeshes(
                renderSceneDescription,
                progress
            )
        const silkscreenMeshes =
            await PcbAssemblyGeometryBuilder.#buildSilkscreenMeshes(
                renderSceneDescription,
                progress
            )
        const pasteMeshes = await PcbAssemblyGeometryBuilder.#buildPasteMeshes(
            renderSceneDescription,
            progress
        )
        const pcbMeshes = [
            ...boardMeshes,
            ...copperMeshes,
            ...pasteMeshes,
            ...silkscreenMeshes
        ]
        const componentResult = await PcbAssemblyComponentMeshBuilder.build(
            renderSceneDescription,
            options,
            progress
        )
        diagnostics.push(...componentResult.diagnostics)
        const frame = PcbAssemblySceneFrame.resolve(renderSceneDescription)
        const meshes = [
            ...PcbAssemblyGeometryBuilder.#translateMeshes(
                pcbMeshes,
                PcbAssemblyGeometryBuilder.#boardLocalOffset(
                    renderSceneDescription
                )
            ).map((mesh) => PcbAssemblySceneFrame.orientSceneMesh(mesh, frame)),
            ...componentResult.meshes
        ]

        await progress?.finish?.('Geometry meshes ready', { stage: 'complete' })
        return {
            meshes: meshes.filter((mesh) => mesh?.vertices?.length),
            diagnostics
        }
    }

    /**
     * Builds substrate meshes.
     * @param {{ board?: object }} sceneDescription Prepared scene description.
     * @returns {object[]}
     */
    static #buildBoardMeshes(sceneDescription) {
        const board = sceneDescription?.board || {}
        const meshes = PcbAssemblyGeometryBuilder.#boardContours(board).flatMap(
            (contour) => {
                const width = Math.max(Number(contour.widthMil || 0), 1)
                const height = Math.max(Number(contour.heightMil || 0), 1)
                const thickness = Math.max(
                    Number(contour.thicknessMil || board.thicknessMil || 63),
                    1
                )
                const pieces = PcbAssemblyBoardSubstrateBuilder.buildPieces(
                    'board',
                    PcbAssemblyGeometryBuilder.#boardOutlinePoints(contour),
                    { ...sceneDescription, board: contour },
                    thickness,
                    BOARD_COLOR
                )
                if (pieces.length) return pieces

                return [
                    PcbAssemblyMeshUtils.box('board', {
                        x: Number(contour.minX || 0) + width / 2,
                        y: Number(contour.minY || 0) + height / 2,
                        width,
                        depth: height,
                        height: thickness,
                        color: BOARD_COLOR
                    })
                ]
            }
        )
        return meshes.length === 1
            ? meshes
            : meshes.map((mesh, index) => ({
                  ...mesh,
                  name: 'board-' + (index + 1)
              }))
    }

    /**
     * Resolves independently exportable board contours.
     * @param {object} board Aggregate board metadata.
     * @returns {object[]}
     */
    static #boardContours(board) {
        const contours = Array.isArray(board?.contours)
            ? board.contours.filter(Boolean)
            : []
        if (!contours.length) return [board]
        return contours.map((contour) => ({
            ...board,
            ...contour,
            contours: []
        }))
    }

    /**
     * Builds copper, pads, and via meshes.
     * @param {{ board?: object, detail?: object }} sceneDescription Prepared scene description.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @returns {Promise<object[]>}
     */
    static async #buildCopperMeshes(sceneDescription, progress = null) {
        const detail = sceneDescription?.detail || {}
        const board = sceneDescription?.board || {}
        const topZ =
            Number(board.thicknessMil || 63) / 2 + COPPER_THICKNESS_MIL / 2
        const bottomZ = -topZ
        const meshes = []

        const tracks = PcbAssemblyGeometryBuilder.#array(detail.tracks)
        for (let index = 0; index < tracks.length; index += 1) {
            const track = tracks[index]
            const side = PcbAssemblyGeometryBuilder.#copperSide(track)
            if (side) {
                meshes.push(
                    ...PcbAssemblyGeometryBuilder.#trackMeshes(
                        'copper-' + side + '-track-' + (index + 1),
                        track,
                        side === 'bottom' ? bottomZ : topZ,
                        COPPER_THICKNESS_MIL,
                        COPPER_COLOR
                    )
                )
            }
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'copper-tracks',
                'Building copper tracks',
                index,
                tracks.length
            )
        }

        const arcs = PcbAssemblyGeometryBuilder.#array(detail.arcs)
        for (let index = 0; index < arcs.length; index += 1) {
            const arc = arcs[index]
            const side = PcbAssemblyGeometryBuilder.#copperSide(arc)
            if (side) {
                meshes.push(
                    ...PcbAssemblyGeometryBuilder.#arcMeshes(
                        'copper-' + side + '-arc-' + (index + 1),
                        arc,
                        side === 'bottom' ? bottomZ : topZ,
                        COPPER_THICKNESS_MIL,
                        COPPER_COLOR
                    )
                )
            }
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'copper-arcs',
                'Building copper arcs',
                index,
                arcs.length
            )
        }

        const fills = [
            ...PcbAssemblyGeometryBuilder.#array(detail.fills),
            ...PcbAssemblyGeometryBuilder.#array(detail.polygons)
        ]
        for (let index = 0; index < fills.length; index += 1) {
            const fill = fills[index]
            const side = PcbAssemblyGeometryBuilder.#copperSide(fill)
            const fillMeshes = side
                ? PcbAssemblyGeometryBuilder.#fillMeshes(
                      'copper-' + side + '-fill-' + (index + 1),
                      fill,
                      side === 'bottom' ? bottomZ : topZ,
                      COPPER_THICKNESS_MIL,
                      COPPER_COLOR
                  )
                : []
            meshes.push(...fillMeshes)
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'copper-fills',
                'Building copper fills',
                index,
                fills.length
            )
        }

        const pads = PcbAssemblyGeometryBuilder.#array(detail.pads)
        for (let index = 0; index < pads.length; index += 1) {
            const pad = pads[index]
            const topMeshes = PcbAssemblyPadMeshBuilder.buildAll(
                'pad-top-' + (index + 1),
                pad,
                'top',
                topZ,
                COPPER_THICKNESS_MIL,
                COPPER_COLOR
            )
            const bottomMeshes = PcbAssemblyPadMeshBuilder.buildAll(
                'pad-bottom-' + (index + 1),
                pad,
                'bottom',
                bottomZ,
                COPPER_THICKNESS_MIL,
                COPPER_COLOR
            )
            meshes.push(...topMeshes)
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'pads',
                'Building pads',
                index,
                pads.length
            )
            meshes.push(...bottomMeshes)
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'pads',
                'Building pads',
                index,
                pads.length
            )
        }

        const vias = PcbAssemblyGeometryBuilder.#array(detail.vias)
        for (let index = 0; index < vias.length; index += 1) {
            const via = vias[index]
            const mesh = PcbAssemblyGeometryBuilder.#viaMesh(
                'via-' + (index + 1),
                via,
                Number(board.thicknessMil || 63) + COPPER_THICKNESS_MIL
            )
            if (mesh) meshes.push(mesh)
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'vias',
                'Building vias',
                index,
                vias.length
            )
        }

        const copperTexts = PcbAssemblyGeometryBuilder.#array(
            detail.copperTexts
        )
        for (let index = 0; index < copperTexts.length; index += 1) {
            const text = copperTexts[index]
            const side = PcbAssemblyGeometryBuilder.#copperSide(text)
            if (side) {
                meshes.push(
                    ...PcbAssemblyTextMeshBuilder.build(
                        'copper-' + side + '-text-' + (index + 1),
                        text,
                        side === 'bottom' ? bottomZ : topZ,
                        COPPER_THICKNESS_MIL,
                        COPPER_COLOR
                    )
                )
            }
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'copper-texts',
                'Building copper labels',
                index,
                copperTexts.length
            )
        }

        return meshes
    }

    /**
     * Builds silkscreen meshes.
     * @param {{ board?: object, detail?: object }} sceneDescription Prepared scene description.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @returns {Promise<object[]>}
     */
    static async #buildSilkscreenMeshes(sceneDescription, progress = null) {
        const detail = sceneDescription?.detail || {}
        const board = sceneDescription?.board || {}
        const topZ =
            Number(board.thicknessMil || 63) / 2 +
            COPPER_THICKNESS_MIL +
            SILKSCREEN_THICKNESS_MIL / 2
        const bottomZ = -topZ
        const meshes = []
        const sides = [
            ['top', detail?.silkscreen?.top || {}, topZ],
            ['bottom', detail?.silkscreen?.bottom || {}, bottomZ]
        ]

        for (const [side, silkscreen, z] of sides) {
            const tracks = PcbAssemblyGeometryBuilder.#array(silkscreen.tracks)
            for (let index = 0; index < tracks.length; index += 1) {
                meshes.push(
                    ...PcbAssemblyGeometryBuilder.#trackMeshes(
                        'silkscreen-' + side + '-track-' + (index + 1),
                        tracks[index],
                        z,
                        SILKSCREEN_THICKNESS_MIL,
                        SILKSCREEN_COLOR
                    )
                )
                await PcbAssemblyGeometryBuilder.#advanceItem(
                    progress,
                    'silkscreen-tracks',
                    'Building silkscreen tracks',
                    index,
                    tracks.length
                )
            }

            const arcs = PcbAssemblyGeometryBuilder.#array(silkscreen.arcs)
            for (let index = 0; index < arcs.length; index += 1) {
                meshes.push(
                    ...PcbAssemblyGeometryBuilder.#arcMeshes(
                        'silkscreen-' + side + '-arc-' + (index + 1),
                        arcs[index],
                        z,
                        SILKSCREEN_THICKNESS_MIL,
                        SILKSCREEN_COLOR
                    )
                )
                await PcbAssemblyGeometryBuilder.#advanceItem(
                    progress,
                    'silkscreen-arcs',
                    'Building silkscreen arcs',
                    index,
                    arcs.length
                )
            }

            const fills = PcbAssemblyGeometryBuilder.#array(silkscreen.fills)
            for (let index = 0; index < fills.length; index += 1) {
                meshes.push(
                    ...PcbAssemblyGeometryBuilder.#fillMeshes(
                        'silkscreen-' + side + '-fill-' + (index + 1),
                        fills[index],
                        z,
                        SILKSCREEN_THICKNESS_MIL,
                        SILKSCREEN_COLOR
                    )
                )
                await PcbAssemblyGeometryBuilder.#advanceItem(
                    progress,
                    'silkscreen-fills',
                    'Building silkscreen fills',
                    index,
                    fills.length
                )
            }

            const texts = PcbAssemblyGeometryBuilder.#array(silkscreen.texts)
            for (let index = 0; index < texts.length; index += 1) {
                // Areas of some boards hold their inverted texts already.
                if (
                    !silkscreen.nativeTextKnockouts ||
                    !texts[index]?.isInverted
                ) {
                    meshes.push(
                        ...PcbAssemblyTextMeshBuilder.build(
                            'silkscreen-' + side + '-text-' + (index + 1),
                            texts[index],
                            z,
                            SILKSCREEN_THICKNESS_MIL,
                            SILKSCREEN_COLOR
                        )
                    )
                }
                await PcbAssemblyGeometryBuilder.#advanceItem(
                    progress,
                    'silkscreen-texts',
                    'Building silkscreen labels',
                    index,
                    texts.length
                )
            }
        }

        return meshes.filter(Boolean)
    }

    /**
     * Builds solder-paste overlay meshes.
     * @param {{ board?: object, detail?: object }} sceneDescription Prepared scene description.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @returns {Promise<object[]>}
     */
    static async #buildPasteMeshes(sceneDescription, progress = null) {
        const detail = sceneDescription?.detail || {}
        const board = sceneDescription?.board || {}
        const topZ =
            Number(board.thicknessMil || 63) / 2 +
            COPPER_THICKNESS_MIL +
            PASTE_THICKNESS_MIL / 2
        const bottomZ = -topZ
        const meshes = []
        const sides = [
            ['top', detail?.paste?.top || {}, topZ],
            ['bottom', detail?.paste?.bottom || {}, bottomZ]
        ]

        for (const [side, paste, z] of sides) {
            const fills = PcbAssemblyGeometryBuilder.#array(paste.fills)
            for (let index = 0; index < fills.length; index += 1) {
                meshes.push(
                    ...PcbAssemblyGeometryBuilder.#fillMeshes(
                        'paste-' + side + '-fill-' + (index + 1),
                        fills[index],
                        z,
                        PASTE_THICKNESS_MIL,
                        PASTE_COLOR
                    )
                )
                await PcbAssemblyGeometryBuilder.#advanceItem(
                    progress,
                    'paste',
                    'Building solder paste',
                    index,
                    fills.length
                )
            }
        }

        return meshes.filter(Boolean)
    }

    /**
     * Reports one built item of a counted build stage. The English message and
     * the machine-readable counts are derived from the same index and length.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @param {string} stage Machine-readable stage id.
     * @param {string} label English message prefix.
     * @param {number} index Zero-based index of the item just built.
     * @param {number} total Length of the list the item belongs to.
     * @returns {Promise<void>}
     */
    static async #advanceItem(progress, stage, label, index, total) {
        const completed = index + 1
        await progress?.advance?.(1, label + ' ' + completed + '/' + total, {
            stage,
            completed,
            total
        })
    }

    /**
     * Resolves the PCB source-coordinate to board-local export offset.
     * @param {{ board?: object }} sceneDescription Prepared scene description.
     * @returns {{ x: number, y: number }}
     */
    static #boardLocalOffset(sceneDescription) {
        const board = sceneDescription?.board || {}
        const centerX = Number(board?.centerX)
        const centerY = Number(board?.centerY)

        return {
            x: Number.isFinite(centerX) ? -centerX : 0,
            y: Number.isFinite(centerY) ? -centerY : 0
        }
    }

    /**
     * Translates PCB-generated meshes into the component placement origin.
     * @param {object[]} meshes Source meshes.
     * @param {{ x: number, y: number }} offset Translation offset in mils.
     * @returns {object[]}
     */
    static #translateMeshes(meshes, offset) {
        if (
            Math.abs(Number(offset?.x || 0)) < 0.001 &&
            Math.abs(Number(offset?.y || 0)) < 0.001
        ) {
            return meshes
        }

        return meshes.map((mesh) =>
            PcbAssemblyGeometryBuilder.#translateMesh(mesh, offset)
        )
    }

    /**
     * Translates one mesh in XY without changing Z.
     * @param {object} mesh Source mesh.
     * @param {{ x: number, y: number }} offset Translation offset in mils.
     * @returns {object}
     */
    static #translateMesh(mesh, offset) {
        return {
            ...mesh,
            vertices: PcbAssemblyGeometryBuilder.#array(mesh?.vertices).map(
                (vertex) => [
                    Number(vertex?.[0] || 0) + Number(offset?.x || 0),
                    Number(vertex?.[1] || 0) + Number(offset?.y || 0),
                    Number(vertex?.[2] || 0)
                ]
            )
        }
    }

    /**
     * Builds the mesh of one widened track, or the meshes of its parts beside
     * the holes that it names.
     * @param {string} name Mesh name.
     * @param {object} track Track primitive.
     * @param {number} z Center Z.
     * @param {number} thickness Extrusion thickness.
     * @param {number[]} color Mesh color.
     * @returns {object[]}
     */
    static #trackMeshes(name, track, z, thickness, color) {
        const x1 = Number(track?.x1 ?? track?.startX ?? 0)
        const y1 = Number(track?.y1 ?? track?.startY ?? 0)
        const x2 = Number(track?.x2 ?? track?.endX ?? x1)
        const y2 = Number(track?.y2 ?? track?.endY ?? y1)
        const width = Math.max(Number(track?.width || 1), 0.001)
        if (PcbAssemblyDrilledStrokeOutline.hasHoles(track)) {
            const { holes } = track
            return PcbAssemblyGeometryBuilder.#areaMeshes(
                name,
                PcbAssemblyDrilledStrokeOutline.track({
                    x1,
                    y1,
                    x2,
                    y2,
                    width,
                    holes
                }),
                z,
                thickness,
                color
            )
        }

        const length = Math.hypot(x2 - x1, y2 - y1)
        const mesh =
            length <= 0.001
                ? PcbAssemblyMeshUtils.cylinder(name, {
                      x: x1,
                      y: y1,
                      z,
                      radius: width / 2,
                      height: thickness,
                      color
                  })
                : PcbAssemblyMeshUtils.prism(
                      name,
                      PcbAssemblyMeshUtils.capsulePoints(
                          x1,
                          y1,
                          x2,
                          y2,
                          width / 2
                      ),
                      z,
                      thickness,
                      color
                  )
        return mesh ? [mesh] : []
    }

    /**
     * Builds filled polygon meshes.
     * @param {string} name Mesh name.
     * @param {object} fill Filled primitive.
     * @param {number} z Center Z.
     * @param {number} thickness Mesh thickness.
     * @param {number[]} color Mesh color.
     * @returns {object[]}
     */
    static #fillMeshes(name, fill, z, thickness, color) {
        return PcbAssemblyGeometryBuilder.#areaMeshes(
            name,
            PcbAssemblyFillGeometryResolver.resolveAll(fill),
            z,
            thickness,
            color
        )
    }

    /**
     * Builds the meshes of one widened arc beside the holes that it names.
     * @param {string} name Mesh name.
     * @param {object} arc Arc primitive.
     * @param {number} z Center Z.
     * @param {number} thickness Mesh thickness.
     * @param {number[]} color Mesh color.
     * @returns {object[]}
     */
    static #arcMeshes(name, arc, z, thickness, color) {
        return PcbAssemblyGeometryBuilder.#areaMeshes(
            name,
            PcbAssemblyDrilledStrokeOutline.arc(arc),
            z,
            thickness,
            color
        )
    }

    /**
     * Builds one mesh per area of a primitive.
     * @param {string} name Mesh name.
     * @param {{ outer: number[][], holes: number[][][] }[]} loopSets Areas.
     * @param {number} z Center Z.
     * @param {number} thickness Mesh thickness.
     * @param {number[]} color Mesh color.
     * @returns {object[]}
     */
    static #areaMeshes(name, loopSets, z, thickness, color) {
        return loopSets
            .map((loops, index) =>
                PcbAssemblyMeshUtils.prismWithHoles(
                    loopSets.length > 1
                        ? name + '-island-' + (index + 1)
                        : name,
                    loops.outer,
                    loops.holes,
                    z,
                    thickness,
                    color
                )
            )
            .filter(Boolean)
    }

    /**
     * Builds one via mesh.
     * @param {string} name Mesh name.
     * @param {object} via Via primitive.
     * @param {number} height Via height.
     * @returns {object}
     */
    static #viaMesh(name, via, height) {
        const outerRadius = Math.max(Number(via?.diameter || 0) / 2, 1)
        const innerRadius = Math.max(Number(via?.holeDiameter || 0) / 2, 0)
        const options = {
            x: Number(via?.x || 0),
            y: Number(via?.y || 0),
            z: 0,
            outerRadius,
            innerRadius,
            height,
            color: COPPER_COLOR
        }

        return innerRadius > 0 && innerRadius < outerRadius
            ? PcbAssemblyMeshUtils.ringCylinder(name, options)
            : PcbAssemblyMeshUtils.cylinder(name, {
                  x: options.x,
                  y: options.y,
                  z: 0,
                  radius: outerRadius,
                  height,
                  color: COPPER_COLOR
              })
    }

    /**
     * Resolves the outer face of a copper primitive. The board is one solid
     * body, so copper on inner layers has no place in the export.
     * @param {object} item Detail primitive.
     * @returns {'top' | 'bottom' | null} The top without any layer statement.
     */
    static #copperSide(item) {
        return PcbScene3dCopperLayerFilter.hasLayer(item)
            ? PcbScene3dCopperLayerFilter.side(item)
            : 'top'
    }

    /**
     * Extracts polygon points from a primitive.
     * @param {object} source Primitive with point data.
     * @returns {number[][]}
     */
    static #points(source) {
        return PcbAssemblyGeometryBuilder.#array(
            source?.points || source?.vertices || source?.polygon || []
        ).map((point) => [
            Number(point?.x || point?.[0] || 0),
            Number(point?.y || point?.[1] || 0)
        ])
    }

    /**
     * Builds an ordered board outline loop from explicit points or segments.
     * @param {object} board Board metadata.
     * @returns {number[][]}
     */
    static #boardOutlinePoints(board) {
        const explicitPoints = PcbAssemblyGeometryBuilder.#points({
            points: board?.points || board?.outlinePoints || board?.vertices
        })
        if (explicitPoints.length >= 3) {
            return explicitPoints
        }

        const segments = PcbAssemblyGeometryBuilder.#array(board?.segments)
        const points = []
        segments.forEach((segment, index) => {
            if (index === 0) {
                const start = PcbAssemblyGeometryBuilder.#segmentStart(segment)
                if (start) points.push(start)
            }
            points.push(
                ...PcbAssemblyGeometryBuilder.#segmentTailPoints(segment)
            )
        })

        return PcbAssemblyMeshUtils.cleanLoop(points)
    }

    /**
     * Extracts a segment start point.
     * @param {object} segment Segment primitive.
     * @returns {number[] | null}
     */
    static #segmentStart(segment) {
        return PcbAssemblyGeometryBuilder.#pointFromFields(segment, [
            ['x1', 'y1'],
            ['startX', 'startY']
        ])
    }

    /**
     * Extracts line or sampled arc tail points from one segment.
     * @param {object} segment Segment primitive.
     * @returns {number[][]}
     */
    static #segmentTailPoints(segment) {
        if (
            String(segment?.type || '').toLowerCase() === 'arc' ||
            Number.isFinite(Number(segment?.radius))
        ) {
            return PcbAssemblyGeometryBuilder.#arcOutlinePoints(segment)
        }

        const end = PcbAssemblyGeometryBuilder.#pointFromFields(segment, [
            ['x2', 'y2'],
            ['endX', 'endY']
        ])

        return end ? [end] : []
    }

    /**
     * Samples a board outline arc.
     * @param {object} arc Arc segment.
     * @returns {number[][]}
     */
    static #arcOutlinePoints(arc) {
        const centerX = Number(arc?.x || arc?.cx || arc?.centerX || 0)
        const centerY = Number(arc?.y || arc?.cy || arc?.centerY || 0)
        const radius = Number(arc?.radius || 0)
        if (!Number.isFinite(radius) || radius <= 0) {
            return []
        }

        const start = Number(arc?.startAngle || 0)
        const sweep = PcbAssemblyMeshUtils.resolveSweep(arc)
        const segments = Math.max(Math.ceil(Math.abs(sweep) / 8), 4)
        const points = []

        for (let index = 1; index <= segments; index += 1) {
            const angle = ((start + (sweep * index) / segments) * Math.PI) / 180
            points.push([
                centerX + Math.cos(angle) * radius,
                centerY + Math.sin(angle) * radius
            ])
        }

        return points
    }

    /**
     * Reads a point from the first complete field pair.
     * @param {object} source Source object.
     * @param {string[][]} fieldPairs Candidate field pairs.
     * @returns {number[] | null}
     */
    static #pointFromFields(source, fieldPairs) {
        for (const [xField, yField] of fieldPairs) {
            const x = Number(source?.[xField])
            const y = Number(source?.[yField])
            if (Number.isFinite(x) && Number.isFinite(y)) {
                return [x, y]
            }
        }

        return null
    }

    /**
     * Returns the first positive finite number.
     * @param {unknown[]} values Candidate values.
     * @returns {number}
     */
    static #firstPositive(values) {
        for (const value of values) {
            const number = Number(value)
            if (Number.isFinite(number) && number > 0) {
                return number
            }
        }

        return 0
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
