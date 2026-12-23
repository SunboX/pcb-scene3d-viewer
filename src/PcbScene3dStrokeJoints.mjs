import { PcbScene3dStrokeSampler } from './PcbScene3dStrokeSampler.mjs'

/**
 * @typedef {object} PcbScene3dStrokeEnd
 * @property {number} order Number of ends that were noted before.
 * @property {number} column Rounded X coordinate.
 * @property {number} row Rounded Y coordinate.
 * @property {number} inwardX X coordinate of the direction into the stroke, one long.
 * @property {number} inwardY Y coordinate of the direction into the stroke, one long.
 * @property {number} radius Half of the stroke's width.
 * @property {number} reach Distance from the end up to which the stroke surely covers its whole width.
 * @property {boolean} isRound Whether the end may get a round cap at all.
 */

/**
 * Knows where the ends of strokes meet. Where they do, the strokes themselves
 * cover most of each round end. What remains is a wedge on the outer side of a
 * bend, and one of the strokes is enough to draw it.
 */
export class PcbScene3dStrokeJoints {
    /** Ends closer than about this meet. */
    static #CELL_MIL = 0.001
    static #ROW_COUNT = 2 ** 26
    static #MIN_OPENING = 1e-3
    static #RADIUS_ROUNDING = 1e-6

    /** @type {Map<number, PcbScene3dStrokeEnd[]>} */
    #ends = new Map()
    #count = 0

    /**
     * Notes the end of a stroke. All ends have to be known before the first
     * opening is asked for.
     * @param {{ x: number, y: number }} point End point.
     * @param {number} inwardX X coordinate of the direction into the stroke, one long.
     * @param {number} inwardY Y coordinate of the direction into the stroke, one long.
     * @param {number} radius Half of the stroke's width.
     * @param {number} reach Distance from the end up to which the stroke covers its whole width.
     * @param {boolean} [isRound] Whether the end may get a round cap at all.
     * @returns {PcbScene3dStrokeEnd}
     */
    add(point, inwardX, inwardY, radius, reach, isRound = true) {
        const column = Math.round(point.x / PcbScene3dStrokeJoints.#CELL_MIL)
        const row = Math.round(point.y / PcbScene3dStrokeJoints.#CELL_MIL)
        const end = {
            order: this.#count,
            column,
            row,
            inwardX,
            inwardY,
            radius,
            reach,
            isRound
        }
        this.#count += 1
        const key = PcbScene3dStrokeJoints.#key(end)
        const ends = this.#ends.get(key)
        if (ends) ends.push(end)
        else this.#ends.set(key, [end])
        return end
    }

    /**
     * Resolves which part of a round end has to be drawn.
     * @param {PcbScene3dStrokeEnd} end End that was noted before.
     * @returns {{ from: number, to: number } | null} Angles to the direction out of the stroke, or null when nothing has to be drawn.
     */
    opening(end) {
        if (!end.isRound) return null

        const ends = this.#ends.get(PcbScene3dStrokeJoints.#key(end)) || []
        let { from, to } = PcbScene3dStrokeSampler.HALF_CIRCLE
        let isCovered = false
        for (const other of ends) {
            if (
                other === end ||
                other.column !== end.column ||
                other.row !== end.row ||
                other.radius <
                    end.radius - PcbScene3dStrokeJoints.#RADIUS_ROUNDING ||
                other.reach < end.radius
            ) {
                continue
            }
            // The other stroke and its own end cover the whole circle.
            if (
                other.isRound &&
                PcbScene3dStrokeJoints.#comesFirst(other, end)
            ) {
                return null
            }

            const angle = PcbScene3dStrokeJoints.#angleToOutward(end, other)
            if (angle >= 0) to = Math.min(to, angle - Math.PI / 2)
            else from = Math.max(from, angle + Math.PI / 2)
            isCovered = true
        }
        if (!isCovered) return PcbScene3dStrokeSampler.HALF_CIRCLE

        return to - from > PcbScene3dStrokeJoints.#MIN_OPENING
            ? { from, to }
            : null
    }

    /**
     * Resolves the wedge between two consecutive pieces of one line.
     * @param {number} fromX X coordinate of the first direction, one long.
     * @param {number} fromY Y coordinate of the first direction, one long.
     * @param {number} toX X coordinate of the second direction, one long.
     * @param {number} toY Y coordinate of the second direction, one long.
     * @returns {{ from: number, to: number } | null} Angles to the first direction, or null for a straight line.
     */
    static bend(fromX, fromY, toX, toY) {
        const angle = Math.atan2(
            fromX * toY - fromY * toX,
            fromX * toX + fromY * toY
        )
        if (Math.abs(angle) <= PcbScene3dStrokeJoints.#MIN_OPENING) return null

        const { from, to } = PcbScene3dStrokeSampler.HALF_CIRCLE
        return angle > 0 ? { from, to: angle + from } : { from: angle + to, to }
    }

    /**
     * Tells which of two ends draws the common part of their round ends.
     * @param {PcbScene3dStrokeEnd} first First end.
     * @param {PcbScene3dStrokeEnd} second Second end, not wider than the first.
     * @returns {boolean} Whether it is the first one.
     */
    static #comesFirst(first, second) {
        return (
            first.radius >
                second.radius + PcbScene3dStrokeJoints.#RADIUS_ROUNDING ||
            first.order < second.order
        )
    }

    /**
     * Measures the angle from the direction out of one stroke to the direction
     * into another one.
     * @param {PcbScene3dStrokeEnd} end End of the first stroke.
     * @param {PcbScene3dStrokeEnd} other End of the other stroke.
     * @returns {number}
     */
    static #angleToOutward(end, other) {
        return Math.atan2(
            end.inwardY * other.inwardX - end.inwardX * other.inwardY,
            -end.inwardX * other.inwardX - end.inwardY * other.inwardY
        )
    }

    /**
     * Builds the key of the place where an end lies.
     * @param {{ column: number, row: number }} place Rounded coordinates.
     * @returns {number}
     */
    static #key({ column, row }) {
        return column * PcbScene3dStrokeJoints.#ROW_COUNT + row
    }
}
