import { PcbAssemblyDrilledStrokeOutline } from './PcbAssemblyDrilledStrokeOutline.mjs'
import { PcbAssemblyBareCopper } from './PcbAssemblyBareCopper.mjs'
import { PcbAssemblyBoardPalette } from './PcbAssemblyBoardPalette.mjs'
import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbAssemblyBoardSubstrateBuilder } from './PcbAssemblyBoardSubstrateBuilder.mjs'
import { PcbAssemblyComponentMeshBuilder } from './PcbAssemblyComponentMeshBuilder.mjs'
import { PcbAssemblyComponentOwners } from './PcbAssemblyComponentOwners.mjs'
import { PcbAssemblyCopperFinish } from './PcbAssemblyCopperFinish.mjs'
import { PcbAssemblyFillGeometryResolver } from './PcbAssemblyFillGeometryResolver.mjs'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyOpenings } from './PcbAssemblyOpenings.mjs'
import { PcbAssemblyPadMeshBuilder } from './PcbAssemblyPadMeshBuilder.mjs'
import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'
import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbAssemblySilkscreenClip } from './PcbAssemblySilkscreenClip.mjs'
import { PcbAssemblyTextMeshBuilder } from './PcbAssemblyTextMeshBuilder.mjs'
import { PcbAssemblyTrackLines } from './PcbAssemblyTrackLines.mjs'
import { PcbAssemblyViaMeshBuilder } from './PcbAssemblyViaMeshBuilder.mjs'
import { PcbScene3dDrawnMaskOpenings } from './PcbScene3dDrawnMaskOpenings.mjs'
import { PcbScene3dExternalPlacementDefaults } from './PcbScene3dExternalPlacementDefaults.mjs'

const COPPER_THICKNESS_MIL = 2.2
const SURFACE_STEP_MIL = 0.25
const SILKSCREEN_THICKNESS_MIL = 0.8
const PASTE_THICKNESS_MIL = 0.8
const BOARD_COLOR = PcbAssemblyColor.fromDisplay([0.05, 0.32, 0.18])
const COPPER_COLOR = PcbAssemblyColor.fromDisplay([0.85, 0.62, 0.12])
const SILKSCREEN_COLOR = PcbAssemblyColor.fromDisplay([0.96, 0.95, 0.9])
const PASTE_COLOR = PcbAssemblyColor.fromDisplay([0.78, 0.76, 0.72])

/** @typedef {{ top: PcbAssemblyOpenings, bottom: PcbAssemblyOpenings, through: PcbAssemblyOpenings }} BoardOpenings Holes of each face, and those that go through the board. */

/**
 * Converts a prepared 3D scene description into exportable faceted meshes.
 */
export class PcbAssemblyGeometryBuilder {
    /**
     * Builds assembly meshes and diagnostics.
     * @param {{ board?: object, detail?: object, components?: object[], externalPlacements?: object[] }} sceneDescription Prepared scene description.
     * @param {{ modelMeshLoader?: (placement: object) => Promise<object | object[]>, boardColors?: import('./PcbScene3dBoardMaterialPalette.mjs').BoardColors, separateBoardEdges?: boolean, includeComponents?: boolean, includeModels?: boolean, renderFallbackBodies?: boolean, separateCopperSurfaces?: boolean, progress?: { advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void>, finish?: (message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } }} [options] Set includeComponents to false for an unpopulated board with its fabrication layers intact.
     * @returns {Promise<{ meshes: object[], diagnostics: object[] }>}
     */
    static async build(sceneDescription, options = {}) {
        const renderSceneDescription = PcbScene3dDrawnMaskOpenings.applyToVias(
            PcbScene3dExternalPlacementDefaults.apply(sceneDescription)
        )
        const diagnostics = []
        const progress = options.progress || null
        const boardBodies = PcbAssemblyGeometryBuilder.#boardBodies(
            renderSceneDescription
        )
        const palette = new PcbAssemblyBoardPalette(
            options.boardColors,
            BOARD_COLOR,
            boardBodies
        )
        const boardMeshes = PcbAssemblyGeometryBuilder.#buildBoardMeshes(
            boardBodies,
            palette
        )
        const boardAreas = boardBodies.flatMap(({ areas }) => areas)
        const openings = PcbAssemblyOpenings.ofBoard(
            renderSceneDescription,
            boardAreas
        )
        await progress?.advance?.(1, 'Building board substrate', {
            stage: 'board'
        })
        const copperMeshes =
            await PcbAssemblyGeometryBuilder.#buildCopperMeshes(
                renderSceneDescription,
                openings,
                options.separateCopperSurfaces === true ? SURFACE_STEP_MIL : 0,
                palette,
                progress
            )
        const silkscreenMeshes =
            await PcbAssemblyGeometryBuilder.#buildSilkscreenMeshes(
                renderSceneDescription,
                boardBodies,
                openings,
                progress
            )
        const pasteMeshes = await PcbAssemblyGeometryBuilder.#buildPasteMeshes(
            renderSceneDescription,
            openings,
            progress
        )
        const pcbMeshes = [
            ...(options.separateBoardEdges
                ? palette.separateEdges(boardMeshes)
                : boardMeshes),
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
     * Indexes scene components once and returns the owner of each assembly
     * mesh, or undefined for board geometry and unresolved pieces.
     * @param {{ components?: object[] }} sceneDescription Prepared scene.
     * @returns {(mesh: object) => object | undefined}
     */
    static componentResolver(sceneDescription) {
        return PcbAssemblyComponentOwners.resolver(sceneDescription)
    }

    /**
     * Resolves what the holes leave of each board contour. A contour without an
     * outline is a rectangle.
     * @param {{ board?: object, detail?: object }} sceneDescription Prepared scene description.
     * @returns {{ contour: object, thickness: number, areas: import('./PcbAssemblyAreaCut.mjs').Area[] }[]}
     */
    static #boardBodies(sceneDescription) {
        const board = sceneDescription?.board || {}
        return PcbAssemblyGeometryBuilder.#boardContours(board).map(
            (contour) => {
                const outline =
                    PcbAssemblyGeometryBuilder.#boardOutlinePoints(contour)
                return {
                    contour,
                    thickness: Math.max(
                        Number(
                            contour.thicknessMil || board.thicknessMil || 63
                        ),
                        1
                    ),
                    areas: PcbAssemblyBoardSubstrateBuilder.resolve(
                        outline.length >= 3
                            ? outline
                            : PcbAssemblyGeometryBuilder.#rectanglePoints(
                                  contour
                              ),
                        { ...sceneDescription, board: contour }
                    )
                }
            }
        )
    }

    /**
     * Returns the corners of the box that a board contour states.
     * @param {{ minX?: number, minY?: number, centerX?: number, centerY?: number, widthMil?: number, heightMil?: number }} contour Board contour.
     * @returns {number[][]}
     */
    static #rectanglePoints(contour) {
        const [width, height] = [contour.widthMil, contour.heightMil].map(
            (value) => Math.max(Number(value || 0), 1)
        )
        // A center without minimum coordinates still locates the rectangle.
        const minX = Number(
            contour.minX ??
                (Number.isFinite(contour.centerX)
                    ? contour.centerX - width / 2
                    : 0)
        )
        const minY = Number(
            contour.minY ??
                (Number.isFinite(contour.centerY)
                    ? contour.centerY - height / 2
                    : 0)
        )
        return [
            [minX, minY],
            [minX + width, minY],
            [minX + width, minY + height],
            [minX, minY + height]
        ]
    }

    /**
     * Builds substrate meshes.
     * @param {{ contour: object, thickness: number, areas: import('./PcbAssemblyAreaCut.mjs').Area[] }[]} bodies What the holes leave of each board contour.
     * @param {PcbAssemblyBoardPalette} palette Colors by face and layer.
     * @returns {object[]}
     */
    static #buildBoardMeshes(bodies, palette) {
        const meshes = bodies.flatMap(({ contour, thickness, areas }) =>
            PcbAssemblyBoardSubstrateBuilder.prisms(
                'board',
                areas,
                thickness,
                palette.face(contour)
            )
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
     * @param {BoardOpenings} openings Holes of the board.
     * @param {number} step Spacing of visible copper faces in mils, zero for measured geometry.
     * @param {PcbAssemblyBoardPalette} palette Colors by face and layer.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @returns {Promise<object[]>}
     */
    static async #buildCopperMeshes(
        sceneDescription,
        openings,
        step,
        palette,
        progress = null
    ) {
        const detail = sceneDescription?.detail || {}
        const board = sceneDescription?.board || {}
        const topZ =
            Number(board.thicknessMil || 63) / 2 + COPPER_THICKNESS_MIL / 2
        // Grow outwards only. The inner face stays against the substrate.
        const routeZ = topZ + step / 2
        const padZ = topZ + step
        const meshes = []
        const finish = new PcbAssemblyCopperFinish(
            sceneDescription,
            palette,
            COPPER_COLOR
        )
        const bare = new PcbAssemblyBareCopper()
        // Puts one shape on its face. What shows of it in openings of the
        // solder mask follows with that of all other shapes.
        const append = (name, item, side, role, areas, height, thickness) => {
            const z = side === 'bottom' ? -height : height
            const open = openings[side].cut(areas)
            const shape = finish.divide(item, side, role, open)
            bare.add(side, shape.bare)
            meshes.push(
                ...PcbAssemblyMeshUtils.areaPrisms(
                    name,
                    shape.areas,
                    z,
                    thickness,
                    shape.color
                )
            )
        }

        const tracks = PcbAssemblyGeometryBuilder.#array(detail.tracks)
        const lines = new PcbAssemblyTrackLines(
            tracks,
            PcbAssemblyGeometryBuilder.#copperSide
        )
        for (let index = 0; index < tracks.length; index += 1) {
            const side = PcbAssemblyGeometryBuilder.#copperSide(tracks[index])
            if (side) {
                append(
                    'copper-' + side + '-track-' + (index + 1),
                    tracks[index],
                    side,
                    'tracks',
                    lines.take(index),
                    routeZ,
                    COPPER_THICKNESS_MIL + step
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
                append(
                    'copper-' + side + '-arc-' + (index + 1),
                    arc,
                    side,
                    'tracks',
                    PcbAssemblyDrilledStrokeOutline.arc(arc),
                    routeZ,
                    COPPER_THICKNESS_MIL + step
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
            if (side) {
                append(
                    'copper-' + side + '-fill-' + (index + 1),
                    fill,
                    side,
                    'fills',
                    PcbAssemblyFillGeometryResolver.resolveAll(fill),
                    topZ,
                    COPPER_THICKNESS_MIL
                )
            }
            await PcbAssemblyGeometryBuilder.#advanceItem(
                progress,
                'copper-fills',
                'Building copper fills',
                index,
                fills.length
            )
        }

        // One height for the pieces of tracks and fills lets them join.
        meshes.push(
            ...bare.meshes(routeZ, COPPER_THICKNESS_MIL + step, COPPER_COLOR)
        )

        const pads = PcbAssemblyGeometryBuilder.#array(detail.pads)
        for (let index = 0; index < pads.length; index += 1) {
            const pad = pads[index]
            const [topMeshes, bottomMeshes] = ['top', 'bottom'].map((side) =>
                finish
                    .padParts(pad, side, openings[side])
                    .flatMap((part) =>
                        PcbAssemblyPadMeshBuilder.buildAll(
                            'pad-' + side + '-' + (index + 1) + part.suffix,
                            pad,
                            side,
                            side === 'bottom' ? -padZ : padZ,
                            COPPER_THICKNESS_MIL + 2 * step,
                            part.color,
                            part.openings
                        )
                    )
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
        const viaHeight =
            Number(board.thicknessMil || 63) + COPPER_THICKNESS_MIL
        for (let index = 0; index < vias.length; index += 1) {
            for (const part of finish.viaParts(vias[index], viaHeight)) {
                meshes.push(
                    ...PcbAssemblyViaMeshBuilder.build(
                        'via-' + (index + 1) + part.suffix,
                        vias[index],
                        part.height,
                        part.color,
                        openings.through,
                        step,
                        part.z
                    )
                )
            }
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
                for (const part of finish.textParts(
                    text,
                    side,
                    openings[side]
                )) {
                    meshes.push(
                        ...PcbAssemblyTextMeshBuilder.build(
                            'copper-' +
                                side +
                                '-text-' +
                                (index + 1) +
                                part.suffix,
                            text,
                            side === 'bottom' ? -routeZ : routeZ,
                            COPPER_THICKNESS_MIL + step,
                            part.color,
                            part.openings
                        )
                    )
                }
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
     * @param {{ contour: object, areas: import('./PcbAssemblyAreaCut.mjs').Area[] }[]} boardBodies Resolved substrate pieces.
     * @param {BoardOpenings} openings Holes of the board.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @returns {Promise<object[]>}
     */
    static async #buildSilkscreenMeshes(
        sceneDescription,
        boardBodies,
        openings,
        progress = null
    ) {
        const detail = sceneDescription?.detail || {}
        if (!detail.silkscreen) return []
        const clip = new PcbAssemblySilkscreenClip(
            boardBodies,
            detail,
            openings
        )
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
            const print = clip.forFace(side)
            const tracks = PcbAssemblyGeometryBuilder.#array(silkscreen.tracks)
            const lines = new PcbAssemblyTrackLines(tracks)
            for (let index = 0; index < tracks.length; index += 1) {
                meshes.push(
                    ...PcbAssemblyMeshUtils.areaPrisms(
                        'silkscreen-' + side + '-track-' + (index + 1),
                        print.cut(lines.take(index)),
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
                        SILKSCREEN_COLOR,
                        print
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
                        SILKSCREEN_COLOR,
                        print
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
                            SILKSCREEN_COLOR,
                            print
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
     * @param {BoardOpenings} openings Holes of the board.
     * @param {{ advance?: (units: number, message: string, detail?: { stage?: string, completed?: number, total?: number }) => Promise<void> } | null} progress Progress tracker.
     * @returns {Promise<object[]>}
     */
    static async #buildPasteMeshes(
        sceneDescription,
        openings,
        progress = null
    ) {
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
                        PASTE_COLOR,
                        openings[side]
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
     * Builds the meshes of one filled polygon beside all holes.
     * @param {string} name Mesh name.
     * @param {object} fill Filled primitive.
     * @param {number} z Center Z.
     * @param {number} thickness Mesh thickness.
     * @param {number[]} color Mesh color.
     * @param {Pick<PcbAssemblyOpenings, 'cut'>} openings Cutter for the board face.
     * @returns {object[]}
     */
    static #fillMeshes(name, fill, z, thickness, color, openings) {
        return PcbAssemblyMeshUtils.areaPrisms(
            name,
            openings.cut(PcbAssemblyFillGeometryResolver.resolveAll(fill)),
            z,
            thickness,
            color
        )
    }

    /**
     * Builds the meshes of one widened arc beside all holes.
     * @param {string} name Mesh name.
     * @param {object} arc Arc primitive.
     * @param {number} z Center Z.
     * @param {number} thickness Mesh thickness.
     * @param {number[]} color Mesh color.
     * @param {Pick<PcbAssemblyOpenings, 'cut'>} openings Cutter for the board face.
     * @returns {object[]}
     */
    static #arcMeshes(name, arc, z, thickness, color, openings) {
        return PcbAssemblyMeshUtils.areaPrisms(
            name,
            openings.cut(PcbAssemblyDrilledStrokeOutline.arc(arc)),
            z,
            thickness,
            color
        )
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
     * Normalizes a value to an array.
     * @param {unknown} value Candidate value.
     * @returns {any[]}
     */
    static #array(value) {
        return Array.isArray(value) ? value : []
    }
}
