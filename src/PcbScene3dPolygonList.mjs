/**
 * Polygons one after another in one buffer. The list is emptied and filled
 * again, so that cutting millions of polygons leaves no garbage behind.
 */
export class PcbScene3dPolygonList {
    #values = new Float64Array(1024)
    /** @type {number[]} */
    #ends = []
    #count = 0

    /**
     * Returns the number of polygons.
     * @returns {number}
     */
    get count() {
        return this.#count
    }

    /**
     * Returns the coordinates of all polygons, three per corner. Making room
     * for a polygon can replace this buffer.
     * @returns {Float64Array}
     */
    get values() {
        return this.#values
    }

    /**
     * Returns where the coordinates of a polygon end. The next one starts
     * there.
     * @param {number} index Place of the polygon.
     * @returns {number}
     */
    endOf(index) {
        return this.#ends[index]
    }

    /**
     * Makes room for one more polygon, which belongs to the list as soon as it
     * is closed.
     * @param {number} length Largest possible number of its coordinates.
     * @returns {number} Place of its first coordinate.
     */
    open(length) {
        const start = this.#count ? this.#ends[this.#count - 1] : 0
        if (start + length > this.#values.length) {
            const grown = new Float64Array((start + length) * 2)
            grown.set(this.#values.subarray(0, start))
            this.#values = grown
        }
        return start
    }

    /**
     * Takes the polygon that was written last into the list.
     * @param {number} end End of its coordinates.
     * @returns {void}
     */
    close(end) {
        this.#ends[this.#count] = end
        this.#count += 1
    }

    /**
     * Appends a copy of a polygon.
     * @param {ArrayLike<number>} source Coordinates, three per corner.
     * @param {number} start First coordinate.
     * @param {number} end End of the polygon.
     * @returns {void}
     */
    add(source, start, end) {
        const offset = this.open(end - start)
        const values = this.#values
        for (let index = start; index < end; index += 1) {
            values[offset + index - start] = source[index]
        }
        this.close(offset + end - start)
    }

    /**
     * Forgets all polygons but the first ones.
     * @param {number} [count] Number of polygons that stay.
     * @returns {void}
     */
    truncate(count = 0) {
        this.#count = count
    }
}
