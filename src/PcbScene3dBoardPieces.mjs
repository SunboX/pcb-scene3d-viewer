import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'
import { PcbScene3dPolygonOverlap } from './PcbScene3dPolygonOverlap.mjs'

/**
 * @typedef {import('./PcbScene3dHoleUnion.mjs').Point} Point
 * @typedef {import('./PcbScene3dHoleUnion.mjs').Hole} Hole
 * @typedef {{ outline: Point[], holes: Hole[] }} Piece
 */

/**
 * Works out what is left of a board once its holes are cut.
 *
 * Holes that keep apart stay as they are. Holes that overlap are joined first.
 * Rows of them, such as the slots of a milled way, can also cross the edge, cut
 * the board into pieces, or go around an island. Everything that the tool
 * leaves stays in its place.
 */
export class PcbScene3dBoardPieces {
    /**
     * Mean width in mils, a tenth of a millimeter, below which a piece is only
     * a remainder of two edges that lie on each other.
     */
    static #MIN_WIDTH = 4

    /**
     * Cuts holes out of an outline.
     * @param {Point[]} outline Outline of the board.
     * @param {Hole[]} holes Holes.
     * @param {{ film?: boolean }} [options] Mask may cover narrow areas or be entirely absent.
     * @returns {Piece[]} Pieces, the largest one first. It has the given outline itself unless a hole changes it.
     */
    static resolve(outline, holes, { film = false } = {}) {
        const inner = []
        const cuts = []
        for (const group of PcbScene3dHoleUnion.groups(holes)) {
            const parts = PcbScene3dBoardPieces.#joinGroup(group)
            if (
                parts.every(
                    ({ hole, hasIsland }) =>
                        !hasIsland &&
                        PcbScene3dBoardPieces.#isInside(hole, outline)
                )
            ) {
                inner.push(...parts.map(({ hole }) => hole))
            } else if (
                parts.some(({ hole }) =>
                    PcbScene3dBoardPieces.#reaches(hole, outline)
                )
            ) {
                cuts.push(...group)
            }
        }

        const pieces = cuts.length
            ? PcbScene3dBoardPieces.#cut(outline, cuts, film)
            : []
        if (film && cuts.length && pieces?.length === 0) return []
        // Keep the original board on failed cuts or when no solid would remain.
        if (!pieces?.length) return [{ outline, holes: inner }]

        for (const hole of inner) {
            PcbScene3dBoardPieces.#pieceAround(pieces, hole)?.holes.push(hole)
        }
        return pieces
    }

    /**
     * Joins the holes of a group.
     * @param {Hole[]} group Holes that overlap or touch each other.
     * @returns {{ hole: Hole, hasIsland: boolean }[]}
     */
    static #joinGroup(group) {
        const joined = group.length > 1 ? PcbScene3dHoleUnion.join(group) : null
        // Holes that only touch each other keep apart.
        return joined && joined.length < group.length
            ? joined.map(([points, ...islands]) => ({
                  hole: { points },
                  hasIsland: islands.length > 0
              }))
            : group.map((hole) => ({ hole, hasIsland: false }))
    }

    /**
     * Cuts holes that reach the outline or go around an island.
     * @param {Point[]} outline Outline of the board.
     * @param {Hole[]} cuts Holes.
     * @param {boolean} film Preserve narrow areas of solder mask.
     * @returns {Piece[] | null} Pieces, the largest one first.
     */
    static #cut(outline, cuts, film) {
        const result = PcbScene3dHoleUnion.cut(outline, cuts)
        if (!result) return null
        return result
            .map((rings) => ({ rings, ...PcbScene3dBoardPieces.#size(rings) }))
            .filter(({ area, length }) =>
                film
                    ? area > 0
                    : 2 * area > PcbScene3dBoardPieces.#MIN_WIDTH * length
            )
            .sort((first, second) => second.area - first.area)
            .map(({ rings: [ring, ...others] }) => ({
                outline: ring,
                holes: others.map((points) => ({ points }))
            }))
    }

    /**
     * Finds the piece that a hole lies in.
     * @param {Piece[]} pieces Pieces, the largest one first.
     * @param {Hole} hole Hole, which lies in one piece as a whole.
     * @returns {Piece | undefined}
     */
    static #pieceAround(pieces, hole) {
        if (pieces.length === 1) return pieces[0]
        const { x, y } = hole.isCircular
            ? { x: hole.centerX, y: hole.centerY }
            : PcbScene3dHoleUnion.pointsOf(hole)[0]
        // An island is smaller than the piece around it.
        return pieces.findLast(({ outline }) =>
            PcbScene3dContourIndex.of(outline).containsPoint(x, y)
        )
    }

    /**
     * Tells whether a hole lies inside of the outline as a whole.
     * @param {Hole} hole Hole.
     * @param {Point[]} outline Outline of the board.
     * @returns {boolean}
     */
    static #isInside(hole, outline) {
        const index = PcbScene3dContourIndex.of(outline)
        if (hole.isCircular) {
            return index.containsCircle(hole.centerX, hole.centerY, hole.radius)
        }

        const points = PcbScene3dHoleUnion.pointsOf(hole)
        if (!points.every(({ x, y }) => index.containsPoint(x, y))) return false
        // A notch of the outline can still reach into the hole.
        const { minX, maxX, minY, maxY } =
            PcbScene3dPolygonOverlap.bounds(points)
        const near = outline.filter(
            ({ x, y }) => x > minX && x < maxX && y > minY && y < maxY
        )
        if (!near.length) return true
        const holeIndex = PcbScene3dContourIndex.of(points)
        return !near.some(({ x, y }) => holeIndex.containsPoint(x, y))
    }

    /**
     * Tells whether a hole takes anything away from the board.
     * @param {Hole} hole Hole.
     * @param {Point[]} outline Outline of the board.
     * @returns {boolean}
     */
    static #reaches(hole, outline) {
        const points = PcbScene3dHoleUnion.pointsOf(hole)
        const [first, second] = [points, outline].map((ring) =>
            PcbScene3dPolygonOverlap.bounds(ring)
        )
        return (
            first.minX < second.maxX &&
            first.maxX > second.minX &&
            first.minY < second.maxY &&
            first.maxY > second.minY &&
            PcbScene3dPolygonOverlap.overlap(points, outline)
        )
    }

    /**
     * Measures a piece.
     * @param {Point[][]} rings Outer ring, followed by the rings of its holes.
     * @returns {{ area: number, length: number }} Area, and length of all edges.
     */
    static #size(rings) {
        let area = 0
        let length = 0
        rings.forEach((ring, ringIndex) => {
            let doubled = 0
            ring.forEach((point, index) => {
                const next = ring[(index + 1) % ring.length]
                doubled += point.x * next.y - next.x * point.y
                length += Math.hypot(next.x - point.x, next.y - point.y)
            })
            area += (ringIndex ? -0.5 : 0.5) * Math.abs(doubled)
        })
        return { area, length }
    }
}
