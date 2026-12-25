import { PcbAssemblyFillGeometryResolver } from './PcbAssemblyFillGeometryResolver.mjs'
import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'
import { PcbScene3dCopperTextFactory } from './PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
import { PcbScene3dCopperDrillCutoutBuilder } from './PcbScene3dCopperDrillCutoutBuilder.mjs'
import { PcbScene3dStrokeCutoutBuilder } from './PcbScene3dStrokeCutoutBuilder.mjs'
import { PcbScene3dViaLayerSpan } from './PcbScene3dViaLayerSpan.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPadCopperSide } from './PcbScene3dPadCopperSide.mjs'
import { PcbScene3dPolygonTriangulator } from './PcbScene3dPolygonTriangulator.mjs'
import { PcbScene3dDrillPathFactory } from './PcbScene3dDrillPathFactory.mjs'
import { PcbScene3dOutlineBounds } from './PcbScene3dOutlineBounds.mjs'
import { PcbScene3dSilkscreenReach } from './PcbScene3dSilkscreenReach.mjs'

/** @typedef {{ x: number, y: number }[]} Cutout Outline in board coordinates. */

/**
 * Builds board-space surface keepouts used to clip silkscreen primitives.
 * Keepouts that no silkscreen comes near are left out. On boards with many pads
 * and drills those are most of them, and a view would have to copy and prepare
 * them all.
 */
export class PcbScene3dSilkscreenCopperCutoutBuilder {
    static #CIRCLE_SEGMENTS = 48
    static #ROUNDED_CORNER_SEGMENTS = 12
    /** Silkscreen that lies everywhere. */
    static #EVERYWHERE = { touches: () => true, touchesCircle: () => true }

    /**
     * Adds generated copper and drill keepouts to renderable silkscreen faces.
     * @param {{ top?: object, bottom?: object } | undefined} silkscreen Silkscreen detail.
     * @param {{ pads?: object[], vias?: object[], tracks?: object[], fills?: object[], polygons?: object[], copperTexts?: object[] }} detail Scene detail.
     * @returns {{ top: object, bottom: object }}
     */
    static apply(silkscreen, detail) {
        const reaches = {
            top: PcbScene3dSilkscreenCopperCutoutBuilder.#reach(
                silkscreen?.top
            ),
            bottom: PcbScene3dSilkscreenCopperCutoutBuilder.#reach(
                silkscreen?.bottom
            )
        }
        const copperCutouts = PcbScene3dSilkscreenCopperCutoutBuilder.build(
            detail,
            reaches
        )
        const drillCutouts =
            PcbScene3dSilkscreenCopperCutoutBuilder.#buildDrillCutouts(
                detail,
                reaches
            )

        return {
            ...silkscreen,
            top: PcbScene3dSilkscreenCopperCutoutBuilder.#composeSide(
                silkscreen?.top,
                copperCutouts.top,
                drillCutouts.top
            ),
            bottom: PcbScene3dSilkscreenCopperCutoutBuilder.#composeSide(
                silkscreen?.bottom,
                copperCutouts.bottom,
                drillCutouts.bottom
            )
        }
    }

    /**
     * Builds side-specific copper keepouts from normalized scene detail.
     * @param {{ pads?: object[], vias?: object[], tracks?: object[], fills?: object[], polygons?: object[], copperTexts?: object[] }} detail Scene detail.
     * @param {{ top?: PcbScene3dSilkscreenReach | boolean, bottom?: PcbScene3dSilkscreenReach | boolean }} [sides] Silkscreen of each face, or whether a face has any. All keepouts of a face are built when nobody says where its silkscreen lies.
     * @returns {{ top: Cutout[], bottom: Cutout[] }}
     */
    static build(detail, sides = {}) {
        const pads = Array.isArray(detail?.pads) ? detail.pads : []
        const vias = Array.isArray(detail?.vias) ? detail.vias : []
        const tracks = Array.isArray(detail?.tracks) ? detail.tracks : []
        const fills = [
            ...(Array.isArray(detail?.fills) ? detail.fills : []),
            ...(Array.isArray(detail?.polygons) ? detail.polygons : [])
        ]
        const copperTexts = Array.isArray(detail?.copperTexts)
            ? detail.copperTexts
            : []
        const surfaceDetail = { pads, vias, tracks, fills, copperTexts }

        const buildSide = (side) => {
            const reach = sides[side] ?? true
            return reach === false
                ? []
                : PcbScene3dSilkscreenCopperCutoutBuilder.#buildSide(
                      surfaceDetail,
                      side,
                      reach === true
                          ? PcbScene3dSilkscreenCopperCutoutBuilder.#EVERYWHERE
                          : reach
                  )
        }
        return { top: buildSide('top'), bottom: buildSide('bottom') }
    }

    /**
     * Measures the silkscreen of one face.
     * @param {object | undefined} silkscreen Face-specific silkscreen detail.
     * @returns {PcbScene3dSilkscreenReach | false} False for a face without any.
     */
    static #reach(silkscreen) {
        return (
            PcbScene3dSilkscreenCopperCutoutBuilder.#hasRenderableSilkscreen(
                silkscreen
            ) && new PcbScene3dSilkscreenReach(silkscreen)
        )
    }

    /**
     * Returns true when one face contains silkscreen geometry to clip.
     * @param {object | undefined} silkscreen Face-specific silkscreen detail.
     * @returns {boolean}
     */
    static #hasRenderableSilkscreen(silkscreen) {
        return ['fills', 'tracks', 'arcs', 'texts'].some(
            (name) =>
                Array.isArray(silkscreen?.[name]) && silkscreen[name].length > 0
        )
    }

    /**
     * Merges generated keepouts with authored face detail.
     * @param {object | undefined} silkscreen Face-specific silkscreen detail.
     * @param {Cutout[]} copperCutouts Generated copper keepouts.
     * @param {Cutout[]} drillCutouts Generated drill keepouts.
     * @returns {object}
     */
    static #composeSide(silkscreen, copperCutouts, drillCutouts) {
        return {
            ...silkscreen,
            copperCutouts: [
                ...(silkscreen?.copperCutouts || []),
                ...copperCutouts
            ],
            drillCutouts: [...(silkscreen?.drillCutouts || []), ...drillCutouts]
        }
    }

    /**
     * Builds copper keepouts for one board face.
     * @param {{ pads: object[], vias: object[], tracks: object[], fills: object[], copperTexts: object[] }} detail Normalized surface detail.
     * @param {'top' | 'bottom'} side Board face.
     * @param {{ touches: (bounds: object) => boolean, touchesCircle: (x: number, y: number, radius: number) => boolean }} reach Silkscreen of the face.
     * @returns {Cutout[]}
     */
    static #buildSide(detail, side, reach) {
        const isOpen = (primitive) =>
            PcbScene3dSilkscreenCopperCutoutBuilder.#isOpenOnSide(
                primitive,
                side
            )
        const openCopper = [
            ...detail.tracks
                .filter(isOpen)
                .map((track) =>
                    PcbScene3dSilkscreenCopperCutoutBuilder.#buildTrackCutout(
                        track
                    )
                ),
            ...detail.fills
                .filter(isOpen)
                .flatMap((fill) =>
                    PcbScene3dSilkscreenCopperCutoutBuilder.#buildFillCutouts(
                        fill
                    )
                ),
            ...detail.copperTexts
                .filter(isOpen)
                .flatMap((text) =>
                    PcbScene3dCopperTextFactory.strokeCutouts(text)
                )
        ]

        return [
            ...PcbScene3dSilkscreenCopperCutoutBuilder.#buildPadCutouts(
                detail.pads,
                side,
                reach
            ),
            ...detail.vias
                .filter(
                    (via) =>
                        PcbScene3dSilkscreenCopperCutoutBuilder.#hasVisibleViaSurface(
                            via,
                            side
                        ) &&
                        reach.touchesCircle(
                            Number(via?.x || 0),
                            Number(via?.y || 0),
                            Number(via?.diameter || 0) / 2
                        )
                )
                .map((via) =>
                    PcbScene3dSilkscreenCopperCutoutBuilder.#buildViaCutout(via)
                ),
            ...openCopper.filter((points) =>
                reach.touches(PcbScene3dOutlineBounds.resolve([points]))
            )
        ].filter((points) => points.length >= 3)
    }

    /**
     * Builds the keepouts of all pads on one board face.
     * @param {object[]} pads Normalized pads.
     * @param {'top' | 'bottom'} side Board face.
     * @param {{ touchesCircle: (x: number, y: number, radius: number) => boolean }} reach Silkscreen of the face.
     * @returns {Cutout[]}
     */
    static #buildPadCutouts(pads, side, reach) {
        // Boards have thousands of pads but only few different ones.
        const shapes = new Map()
        const cutouts = []
        for (const pad of pads) {
            if (
                !PcbScene3dSilkscreenCopperCutoutBuilder.#hasVisiblePadSurface(
                    pad,
                    side
                )
            ) {
                continue
            }

            const spec = PcbScene3dPadFactory.resolvePadSurfaceSpec(pad, side)
            const radius =
                Math.hypot(spec.offsetX, spec.offsetY) +
                Math.hypot(spec.width, spec.height) / 2
            if (
                !reach.touchesCircle(
                    Number(pad?.x || 0),
                    Number(pad?.y || 0),
                    radius
                )
            ) {
                continue
            }

            const key =
                spec.regions ||
                [spec.kind, spec.width, spec.height, spec.cornerRadius].join()
            let loops = shapes.get(key)
            if (!loops) {
                loops = spec.regions
                    ? PcbScene3dPadOutline.polygons(spec.regions)
                    : [
                          PcbScene3dSilkscreenCopperCutoutBuilder.#buildPadLoop(
                              spec
                          )
                      ]
                shapes.set(key, loops)
            }
            for (const loop of loops) {
                cutouts.push(PcbScene3dPadOutline.placeLoop(pad, loop, spec))
            }
        }
        return cutouts
    }

    /**
     * Builds one round-capped track keepout.
     * @param {object} track Normalized track.
     * @returns {{ x: number, y: number }[]}
     */
    static #buildTrackCutout(track) {
        return PcbScene3dStrokeCutoutBuilder.build(
            { x: Number(track?.x1), y: Number(track?.y1) },
            { x: Number(track?.x2), y: Number(track?.y2) },
            Number(track?.width || 0),
            { minWidth: 1 }
        )
    }

    /**
     * Builds exact filled-area keepouts, triangulating only shapes with holes.
     * @param {object} fill Normalized copper fill or polygon.
     * @returns {{ x: number, y: number }[][]}
     */
    static #buildFillCutouts(fill) {
        return PcbAssemblyFillGeometryResolver.resolveAll(fill).flatMap(
            (loops) =>
                loops.holes.length
                    ? PcbScene3dSilkscreenCopperCutoutBuilder.#triangulateLoopSet(
                          loops
                      )
                    : [
                          loops.outer.map((point) => ({
                              x: Number(point?.[0]),
                              y: Number(point?.[1])
                          }))
                      ]
        )
    }

    /**
     * Triangulates a filled loop set so authored voids remain printable.
     * @param {{ outer: number[][], holes: number[][][] }} loops Fill loops.
     * @returns {{ x: number, y: number }[][]}
     */
    static #triangulateLoopSet(loops) {
        const rings = [loops.outer, ...(loops.holes || [])]
        const points = rings.flat()
        const flatPoints = points.flatMap((point) => [
            Number(point?.[0]),
            Number(point?.[1])
        ])
        const holeIndexes = []
        let vertexIndex = loops.outer.length
        for (const hole of loops.holes || []) {
            holeIndexes.push(vertexIndex)
            vertexIndex += hole.length
        }
        const indexes = PcbScene3dPolygonTriangulator.triangulate(
            flatPoints,
            holeIndexes
        )
        const triangles = []
        for (let index = 0; index < indexes.length; index += 3) {
            triangles.push(
                indexes.slice(index, index + 3).map((pointIndex) => ({
                    x: Number(points[pointIndex]?.[0]),
                    y: Number(points[pointIndex]?.[1])
                }))
            )
        }
        return triangles
    }

    /**
     * Returns true when copper is exposed on the requested board face.
     * @param {object} primitive Normalized surface primitive.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static #isOpenOnSide(primitive, side) {
        const isOpen =
            primitive?.solderMaskOpening === true ||
            primitive?.hasSolderMask === false
        return (
            isOpen &&
            PcbScene3dSilkscreenCopperCutoutBuilder.#primitiveSide(
                primitive
            ) === side
        )
    }

    /**
     * Resolves the outer face of one normalized primitive. Copper on inner
     * layers lies below the silkscreen and leaves it whole.
     * @param {object} primitive Surface primitive.
     * @returns {'top' | 'bottom' | null} The top without any layer statement.
     */
    static #primitiveSide(primitive) {
        return PcbScene3dCopperLayerFilter.hasLayer(primitive)
            ? PcbScene3dCopperLayerFilter.side(primitive)
            : 'top'
    }

    /**
     * Builds physical drill cutouts for the vias that reach each board face.
     * Through-hole pad drills continue to apply to both faces. Both faces share
     * the cutout of a drill, so a message between threads contains it once.
     * @param {{ pads?: object[], vias?: object[] }} detail Scene detail.
     * @param {{ top: PcbScene3dSilkscreenReach | false, bottom: PcbScene3dSilkscreenReach | false }} reaches Silkscreen of each face, or false for a face without any.
     * @returns {{ top: Cutout[], bottom: Cutout[] }}
     */
    static #buildDrillCutouts(detail, reaches) {
        const vias = Array.isArray(detail?.vias) ? detail.vias : []
        const cutouts = new Map()
        const buildSide = (side) => {
            const reach = reaches[side]
            if (!reach) return []

            return PcbScene3dDrillPathFactory.resolveBoardDrillSpecs({
                ...detail,
                vias: vias.filter((via) =>
                    PcbScene3dViaLayerSpan.reachesSide(via, side)
                )
            })
                .filter((drill) =>
                    reach.touchesCircle(
                        drill.x,
                        drill.y,
                        Math.max(drill.diameter, drill.slotLength || 0)
                    )
                )
                .map((drill) => {
                    const key = PcbScene3dDrillPathFactory.drillKey(drill)
                    const cutout =
                        cutouts.get(key) ||
                        PcbScene3dCopperDrillCutoutBuilder.cutout(drill)
                    cutouts.set(key, cutout)
                    return cutout
                })
        }
        return { top: buildSide('top'), bottom: buildSide('bottom') }
    }

    /**
     * Returns true when a pad exposes copper on one board face.
     * @param {object} pad Normalized pad.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static #hasVisiblePadSurface(pad, side) {
        const openingField =
            side === 'bottom'
                ? 'hasBottomSolderMaskOpening'
                : 'hasTopSolderMaskOpening'
        if (pad?.[openingField] === false) {
            return false
        }

        return PcbScene3dPadCopperSide.reaches(pad, side)
    }

    /**
     * Returns true when a via exposes copper on one board face.
     * @param {object} via Normalized via.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static #hasVisibleViaSurface(via, side) {
        if (!PcbScene3dViaLayerSpan.reachesSide(via, side)) {
            return false
        }

        const openingField =
            side === 'bottom'
                ? 'hasBottomSolderMaskOpening'
                : 'hasTopSolderMaskOpening'
        if (typeof via?.[openingField] === 'boolean') {
            return via[openingField] && Number(via?.diameter || 0) > 0
        }

        const tentingField =
            side === 'bottom' ? 'isTentingBottom' : 'isTentingTop'
        return via?.[tentingField] !== true && Number(via?.diameter || 0) > 0
    }

    /**
     * Builds one circular via keepout in board coordinates.
     * @param {object} via Normalized via.
     * @returns {{ x: number, y: number }[]}
     */
    static #buildViaCutout(via) {
        const radius = Math.max(Number(via?.diameter || 0) / 2, 0)
        const centerX = Number(via?.x || 0)
        const centerY = Number(via?.y || 0)

        return PcbScene3dSilkscreenCopperCutoutBuilder.#buildCirclePoints(
            radius
        ).map((point) => ({
            x: centerX + point.x,
            y: centerY + point.y
        }))
    }

    /**
     * Builds the outline of one pad surface around its middle.
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', cornerRadius: number }} spec Pad surface.
     * @returns {number[][]}
     */
    static #buildPadLoop(spec) {
        return PcbScene3dSilkscreenCopperCutoutBuilder.#buildPadLocalPoints(
            spec
        ).map(({ x, y }) => [x, y])
    }

    /**
     * Builds local outline points for one pad surface.
     * @param {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect', cornerRadius: number }} spec Pad surface.
     * @returns {{ x: number, y: number }[]}
     */
    static #buildPadLocalPoints(spec) {
        if (spec.kind === 'circle') {
            return PcbScene3dSilkscreenCopperCutoutBuilder.#buildCirclePoints(
                Math.max(spec.width, spec.height) / 2
            )
        }

        if (spec.kind === 'rounded-rect') {
            return PcbScene3dSilkscreenCopperCutoutBuilder.#buildRoundedRectPoints(
                spec.width,
                spec.height,
                spec.cornerRadius
            )
        }

        return PcbScene3dSilkscreenCopperCutoutBuilder.#buildRectPoints(
            spec.width,
            spec.height
        )
    }

    /**
     * Builds local circular outline points.
     * @param {number} radius Circle radius.
     * @returns {{ x: number, y: number }[]}
     */
    static #buildCirclePoints(radius) {
        return Array.from(
            {
                length: PcbScene3dSilkscreenCopperCutoutBuilder.#CIRCLE_SEGMENTS
            },
            (_, index) => {
                const angle =
                    (Math.PI * 2 * index) /
                    PcbScene3dSilkscreenCopperCutoutBuilder.#CIRCLE_SEGMENTS
                return {
                    x: Math.cos(angle) * radius,
                    y: Math.sin(angle) * radius
                }
            }
        )
    }

    /**
     * Builds local rectangular outline points.
     * @param {number} width Rectangle width.
     * @param {number} height Rectangle height.
     * @returns {{ x: number, y: number }[]}
     */
    static #buildRectPoints(width, height) {
        const halfWidth = Math.max(Number(width || 0) / 2, 0)
        const halfHeight = Math.max(Number(height || 0) / 2, 0)
        return [
            { x: -halfWidth, y: -halfHeight },
            { x: halfWidth, y: -halfHeight },
            { x: halfWidth, y: halfHeight },
            { x: -halfWidth, y: halfHeight }
        ]
    }

    /**
     * Builds local rounded-rectangle outline points.
     * @param {number} width Rectangle width.
     * @param {number} height Rectangle height.
     * @param {number} cornerRadius Corner radius.
     * @returns {{ x: number, y: number }[]}
     */
    static #buildRoundedRectPoints(width, height, cornerRadius) {
        const halfWidth = Math.max(Number(width || 0) / 2, 0)
        const halfHeight = Math.max(Number(height || 0) / 2, 0)
        const radius = Math.min(
            Math.max(Number(cornerRadius || 0), 0),
            halfWidth,
            halfHeight
        )
        if (radius <= 0.001) {
            return PcbScene3dSilkscreenCopperCutoutBuilder.#buildRectPoints(
                width,
                height
            )
        }

        const corners = [
            {
                x: halfWidth - radius,
                y: halfHeight - radius,
                start: 0
            },
            {
                x: -halfWidth + radius,
                y: halfHeight - radius,
                start: Math.PI / 2
            },
            {
                x: -halfWidth + radius,
                y: -halfHeight + radius,
                start: Math.PI
            },
            {
                x: halfWidth - radius,
                y: -halfHeight + radius,
                start: (Math.PI * 3) / 2
            }
        ]
        const points = []

        corners.forEach((corner) => {
            for (
                let index = 0;
                index <
                PcbScene3dSilkscreenCopperCutoutBuilder
                    .#ROUNDED_CORNER_SEGMENTS;
                index += 1
            ) {
                const angle =
                    corner.start +
                    (Math.PI / 2) *
                        (index /
                            PcbScene3dSilkscreenCopperCutoutBuilder
                                .#ROUNDED_CORNER_SEGMENTS)
                points.push({
                    x: corner.x + Math.cos(angle) * radius,
                    y: corner.y + Math.sin(angle) * radius
                })
            }
        })

        return points
    }
}
