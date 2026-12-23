/**
 * Points of a polygon ring in square cells. Points that left the ring are
 * dropped as soon as their cell is looked at.
 *
 * @typedef {import('./PcbScene3dPolygonRing.mjs').PolygonNode} PolygonNode
 */
export class PcbScene3dPolygonGrid {
    static #POINTS_PER_CELL = 2
    static #MAX_CELLS_PER_SIDE = 1024
    /** Share of a cell that a range gets extended by to be safe from rounding. */
    static #MARGIN = 0.01
    static #NO_POINTS = []

    #minX
    #minY
    #scaleX
    #scaleY
    #side
    /** @type {(PolygonNode[] | undefined)[]} */
    #cells

    /**
     * Creates a grid with all points of a ring.
     * @param {PolygonNode} start Any point of the ring.
     * @param {number} pointCount Number of points that the grid is made for.
     */
    constructor(start, pointCount) {
        let [minX, minY, maxX, maxY] = [start.x, start.y, start.x, start.y]
        let p = start
        do {
            if (p.x < minX) minX = p.x
            if (p.y < minY) minY = p.y
            if (p.x > maxX) maxX = p.x
            if (p.y > maxY) maxY = p.y
            p = p.next
        } while (p !== start)

        this.#side = Math.min(
            Math.ceil(
                Math.sqrt(pointCount / PcbScene3dPolygonGrid.#POINTS_PER_CELL)
            ),
            PcbScene3dPolygonGrid.#MAX_CELLS_PER_SIDE
        )
        this.#minX = minX
        this.#minY = minY
        this.#scaleX = this.#side / (maxX - minX || 1)
        this.#scaleY = this.#side / (maxY - minY || 1)
        this.#cells = new Array(this.#side * this.#side)
        do {
            p.removed = false
            this.add(p)
            p = p.next
        } while (p !== start)
    }

    /**
     * Returns the number of rows and columns.
     * @returns {number}
     */
    get side() {
        return this.#side
    }

    /**
     * Adds a point.
     * @param {PolygonNode} p Point.
     * @returns {void}
     */
    add(p) {
        const cell = this.rowOf(p.y) * this.#side + this.columnOf(p.x)
        if (this.#cells[cell]) this.#cells[cell].push(p)
        else this.#cells[cell] = [p]
    }

    /**
     * Returns the points of a cell that still belong to the ring.
     * @param {number} row Row.
     * @param {number} column Column.
     * @returns {PolygonNode[]}
     */
    pointsIn(row, column) {
        const points = this.#cells[row * this.#side + column]
        if (!points) return PcbScene3dPolygonGrid.#NO_POINTS

        let kept = 0
        for (const p of points) {
            if (!p.removed) points[kept++] = p
        }
        points.length = kept
        return points
    }

    /**
     * Tells whether any point within the reach of a triangle passes a test.
     * @param {PolygonNode} a First corner.
     * @param {PolygonNode} b Second corner.
     * @param {PolygonNode} c Third corner.
     * @param {(p: PolygonNode) => boolean} test Exact test of a point.
     * @returns {boolean}
     */
    someAround(a, b, c, test) {
        const lastRow = this.rowOf(Math.max(a.y, b.y, c.y))
        const lastColumn = this.columnOf(Math.max(a.x, b.x, c.x))
        const firstColumn = this.columnOf(Math.min(a.x, b.x, c.x))
        const isNarrow = lastColumn - firstColumn < 2

        for (
            let row = this.rowOf(Math.min(a.y, b.y, c.y));
            row <= lastRow;
            row += 1
        ) {
            let first = firstColumn
            let last = lastColumn
            if (!isNarrow) {
                const range = [Infinity, -Infinity]
                this.#widen(range, a, b, row)
                this.#widen(range, b, c, row)
                this.#widen(range, c, a, row)
                const margin = PcbScene3dPolygonGrid.#MARGIN / this.#scaleX
                first = Math.max(first, this.columnOf(range[0] - margin))
                last = Math.min(last, this.columnOf(range[1] + margin))
            }
            for (let column = first; column <= last; column += 1) {
                if (this.pointsIn(row, column).some(test)) return true
            }
        }
        return false
    }

    /**
     * Widens a range by the part of an edge that runs through a row.
     * @param {[number, number]} range Lowest and highest x coordinate so far.
     * @param {PolygonNode} p Start of the edge.
     * @param {PolygonNode} q End of the edge.
     * @param {number} row Row.
     * @returns {void}
     */
    #widen(range, p, q, row) {
        const low = p.y < q.y ? p : q
        const high = p.y < q.y ? q : p
        // The border rows also hold everything that lies outside of the grid.
        const top =
            row === 0
                ? -Infinity
                : this.#minY +
                  (row - PcbScene3dPolygonGrid.#MARGIN) / this.#scaleY
        const bottom =
            row === this.#side - 1
                ? Infinity
                : this.#minY +
                  (row + 1 + PcbScene3dPolygonGrid.#MARGIN) / this.#scaleY
        if (low.y > bottom || high.y < top) return

        const slope = (high.x - low.x) / (high.y - low.y)
        const from = low.y >= top ? low.x : low.x + (top - low.y) * slope
        const to = high.y <= bottom ? high.x : low.x + (bottom - low.y) * slope
        range[0] = Math.min(range[0], from, to)
        range[1] = Math.max(range[1], from, to)
    }

    /**
     * Returns the row of a coordinate. Points outside count to the border.
     * @param {number} y Y coordinate.
     * @returns {number}
     */
    rowOf(y) {
        const row = Math.floor((y - this.#minY) * this.#scaleY)
        return row < 0 ? 0 : row < this.#side ? row : this.#side - 1
    }

    /**
     * Returns the column of a coordinate. Points outside count to the border.
     * @param {number} x X coordinate.
     * @returns {number}
     */
    columnOf(x) {
        const column = Math.floor((x - this.#minX) * this.#scaleX)
        return column < 0 ? 0 : column < this.#side ? column : this.#side - 1
    }
}
