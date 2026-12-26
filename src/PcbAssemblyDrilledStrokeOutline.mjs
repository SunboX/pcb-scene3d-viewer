import polygonClipping from 'polygon-clipping'
import { PcbAssemblyArcOutline } from './PcbAssemblyArcOutline.mjs'
import { PcbAssemblyConvexCut } from './PcbAssemblyConvexCut.mjs'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'

/** @typedef {{ outer: number[][], holes: number[][][] }} PcbAssemblyArea Outline of an area and of its openings. */

/**
 * Resolves the areas of tracks and arcs that name the holes in them. Such a
 * stroke is the copper around a hole, like a pad that a file draws with a round
 * pen.
 */
export class PcbAssemblyDrilledStrokeOutline {
    /** Sides of a round end, so that a drawn pad is as round as its hole. */
    static #CAP_SEGMENTS = 24

    /**
     * Tells whether a track or an arc names holes.
     * @param {{ holes?: unknown[] }} stroke Track or arc.
     * @returns {boolean}
     */
    static hasHoles(stroke) {
        return Array.isArray(stroke?.holes) && stroke.holes.length > 0
    }

    /**
     * Resolves the areas of a track beside its holes.
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number, width?: number, holes?: unknown[][] }} track Track.
     * @returns {PcbAssemblyArea[]}
     */
    static track(track) {
        const ends = [track?.x1, track?.y1, track?.x2, track?.y2].map((value) =>
            Number(value || 0)
        )
        const radius = (Number(track?.width) || 1) / 2
        const segments = PcbAssemblyDrilledStrokeOutline.#CAP_SEGMENTS
        const outer = PcbAssemblyMeshUtils.capsulePoints(
            ...ends,
            radius,
            segments
        )
        const holes = PcbAssemblyDrilledStrokeOutline.#holes(track)
        const parts = holes.map((hole) => PcbAssemblyConvexCut.cut(outer, hole))
        if (parts.length === 1 && parts[0]) return parts[0]

        const areInside = parts.every((areas) => areas?.[0]?.holes.length)
        return areInside && PcbAssemblyDrilledStrokeOutline.#areApart(holes)
            ? [{ outer, holes }]
            : PcbAssemblyDrilledStrokeOutline.#cut(
                  [{ outer, holes: [] }],
                  holes
              )
    }

    /**
     * Resolves the areas of an arc beside its holes.
     * @param {{ holes?: unknown[][] }} arc Arc.
     * @returns {PcbAssemblyArea[]}
     */
    static arc(arc) {
        return PcbAssemblyDrilledStrokeOutline.#cut(
            PcbAssemblyArcOutline.resolve(arc),
            PcbAssemblyDrilledStrokeOutline.#holes(arc)
        )
    }

    /**
     * Reads the outlines of the holes.
     * @param {{ holes?: unknown[][] }} stroke Track or arc.
     * @returns {number[][][]}
     */
    static #holes(stroke) {
        return (stroke?.holes || [])
            .map((hole) =>
                PcbAssemblyMeshUtils.cleanLoop(
                    (Array.isArray(hole) ? hole : []).map((point) => [
                        point?.x ?? point?.[0],
                        point?.y ?? point?.[1]
                    ])
                )
            )
            .filter((hole) => hole.length > 2)
    }

    /**
     * Tells whether boxes around holes have nothing in common.
     * @param {number[][][]} holes Outlines of the holes.
     * @returns {boolean}
     */
    static #areApart(holes) {
        const boxes = holes.map((hole) => {
            const x = hole.map((point) => point[0])
            const y = hole.map((point) => point[1])
            return {
                minX: Math.min(...x),
                minY: Math.min(...y),
                maxX: Math.max(...x),
                maxY: Math.max(...y)
            }
        })
        return boxes.every((box, index) =>
            boxes
                .slice(index + 1)
                .every(
                    (other) =>
                        box.minX > other.maxX ||
                        box.maxX < other.minX ||
                        box.minY > other.maxY ||
                        box.maxY < other.minY
                )
        )
    }

    /**
     * Cuts holes out of areas.
     * @param {PcbAssemblyArea[]} areas Areas.
     * @param {number[][][]} holes Outlines of the holes.
     * @returns {PcbAssemblyArea[]}
     */
    static #cut(areas, holes) {
        if (!holes.length) return areas
        return polygonClipping
            .difference(
                areas.map((area) => [area.outer, ...area.holes]),
                ...holes.map((hole) => [hole])
            )
            .map(([outer, ...openings]) => ({
                outer: PcbAssemblyMeshUtils.cleanLoop(outer),
                holes: openings.map((opening) =>
                    PcbAssemblyMeshUtils.cleanLoop(opening)
                )
            }))
    }
}
