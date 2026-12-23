/**
 * Tells for points and circles whether they lie inside of a closed contour and
 * away from its border. Only the segments of the same rows are looked at, so
 * thousands of drills can be checked against a finely sampled outline.
 *
 * @typedef {{ startX: number, startY: number, endX: number, endY: number, dx: number, dy: number, lengthSquared: number, minX: number, maxX: number }} ContourSegment
 */
export class PcbScene3dContourIndex {
    static #TOLERANCE = 0.001
    /** Largest distance of a point that still counts as part of the border. */
    static #BORDER_REACH = 0.05
    static #SEGMENTS_PER_ROW = 4
    static #MAX_ROWS = 512
    static #INDEXES = new WeakMap()

    #minY
    #scale
    /** @type {ContourSegment[][]} */
    #rows

    /**
     * Creates an index over the segments of a closed contour.
     * @param {{ x: number, y: number }[]} contour Contour points.
     */
    constructor(contour) {
        let minY = Infinity
        let maxY = -Infinity
        for (const point of contour) {
            minY = Math.min(minY, point.y)
            maxY = Math.max(maxY, point.y)
        }
        const height = maxY - minY
        const rowCount =
            height > 0 && height < Infinity
                ? Math.min(
                      Math.ceil(
                          contour.length /
                              PcbScene3dContourIndex.#SEGMENTS_PER_ROW
                      ),
                      PcbScene3dContourIndex.#MAX_ROWS
                  )
                : 1
        this.#minY = minY
        this.#scale = rowCount > 1 ? rowCount / height : 0
        this.#rows = Array.from({ length: rowCount }, () => [])
        contour.forEach((start, index) =>
            this.#addSegment(start, contour[(index + 1) % contour.length])
        )
    }

    /**
     * Returns the index of a contour that does not change any more.
     * @param {{ x: number, y: number }[]} contour Contour points.
     * @returns {PcbScene3dContourIndex}
     */
    static of(contour) {
        let index = PcbScene3dContourIndex.#INDEXES.get(contour)
        if (!index) {
            index = new PcbScene3dContourIndex(contour)
            PcbScene3dContourIndex.#INDEXES.set(contour, index)
        }
        return index
    }

    /**
     * Tells whether a point lies inside of the contour and not on its border.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {boolean}
     */
    containsPoint(x, y) {
        let isInside = false
        for (const segment of this.#rows[this.#rowOf(y)]) {
            if (PcbScene3dContourIndex.#isOnSegment(x, y, segment)) return false

            const { startX, startY, endX, endY } = segment
            if (
                endY > y !== startY > y &&
                x < ((startX - endX) * (y - endY)) / (startY - endY) + endX
            ) {
                isInside = !isInside
            }
        }
        return isInside
    }

    /**
     * Tells whether a whole circle lies inside of the contour.
     * @param {number} x X coordinate of the center.
     * @param {number} y Y coordinate of the center.
     * @param {number} radius Radius.
     * @returns {boolean}
     */
    containsCircle(x, y, radius) {
        if (!this.containsPoint(x, y)) return false

        const reach = radius + PcbScene3dContourIndex.#TOLERANCE
        const reachSquared = reach * reach
        const lastRow = this.#rowOf(y + reach)
        for (let row = this.#rowOf(y - reach); row <= lastRow; row += 1) {
            for (const segment of this.#rows[row]) {
                if (
                    segment.minX - reach <= x &&
                    segment.maxX + reach >= x &&
                    PcbScene3dContourIndex.#distanceSquared(x, y, segment) <=
                        reachSquared
                ) {
                    return false
                }
            }
        }
        return true
    }

    /**
     * Adds a segment to all rows that its border reaches.
     * @param {{ x: number, y: number }} start First point.
     * @param {{ x: number, y: number }} end Last point.
     * @returns {void}
     */
    #addSegment(start, end) {
        const dx = end.x - start.x
        const dy = end.y - start.y
        const reach = PcbScene3dContourIndex.#BORDER_REACH
        const segment = {
            startX: start.x,
            startY: start.y,
            endX: end.x,
            endY: end.y,
            dx,
            dy,
            lengthSquared: dx * dx + dy * dy,
            minX: Math.min(start.x, end.x) - reach,
            maxX: Math.max(start.x, end.x) + reach
        }
        const last = this.#rowOf(Math.max(start.y, end.y) + reach)
        for (
            let row = this.#rowOf(Math.min(start.y, end.y) - reach);
            row <= last;
            row += 1
        ) {
            this.#rows[row].push(segment)
        }
    }

    /**
     * Returns the row of a coordinate. Points outside count to the border.
     * @param {number} y Y coordinate.
     * @returns {number}
     */
    #rowOf(y) {
        const row = Math.floor((y - this.#minY) * this.#scale)
        return row > 0 ? Math.min(row, this.#rows.length - 1) : 0
    }

    /**
     * Tells whether a point lies on a segment, apart from the tolerance.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {ContourSegment} segment Segment.
     * @returns {boolean}
     */
    static #isOnSegment(x, y, segment) {
        if (x < segment.minX || x > segment.maxX) return false

        const { startX, startY, dx, dy, lengthSquared } = segment
        const tolerance = PcbScene3dContourIndex.#TOLERANCE
        if (lengthSquared < tolerance) {
            return Math.hypot(x - startX, y - startY) < tolerance
        }
        if (Math.abs((y - startY) * dx - (x - startX) * dy) > tolerance) {
            return false
        }

        const dot = (x - startX) * dx + (y - startY) * dy
        return dot >= -tolerance && dot <= lengthSquared + tolerance
    }

    /**
     * Returns the squared distance between a point and a segment.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {ContourSegment} segment Segment.
     * @returns {number}
     */
    static #distanceSquared(x, y, segment) {
        const { startX, startY, dx, dy, lengthSquared } = segment
        const t =
            lengthSquared <= PcbScene3dContourIndex.#TOLERANCE
                ? 0
                : Math.max(
                      0,
                      Math.min(
                          1,
                          ((x - startX) * dx + (y - startY) * dy) /
                              lengthSquared
                      )
                  )
        const offsetX = x - (startX + dx * t)
        const offsetY = y - (startY + dy * t)
        return offsetX * offsetX + offsetY * offsetY
    }
}
