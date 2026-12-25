/**
 * Growing list of triangles in one buffer of 32-bit numbers.
 */
export class PcbScene3dTriangleBuffer {
    static #MIN_CAPACITY = 1024

    /** @type {Float32Array} */
    #values
    #length = 0

    /**
     * Creates an empty list.
     * @param {number} [capacity] Expected number of coordinates.
     */
    constructor(capacity = 0) {
        this.#values = new Float32Array(
            Math.max(
                Math.ceil(capacity),
                PcbScene3dTriangleBuffer.#MIN_CAPACITY
            )
        )
    }

    /**
     * Returns the number of coordinates.
     * @returns {number}
     */
    get length() {
        return this.#length
    }

    /**
     * Returns the coordinates without copying them.
     * @returns {Float32Array}
     */
    get values() {
        return this.#values.subarray(0, this.#length)
    }

    /**
     * Removes all triangles and keeps the room for the next ones.
     * @returns {void}
     */
    clear() {
        this.#length = 0
    }

    /**
     * Appends one triangle.
     * @param {number} ax First corner.
     * @param {number} ay First corner.
     * @param {number} az First corner.
     * @param {number} bx Second corner.
     * @param {number} by Second corner.
     * @param {number} bz Second corner.
     * @param {number} cx Third corner.
     * @param {number} cy Third corner.
     * @param {number} cz Third corner.
     * @returns {void}
     */
    appendTriangle(ax, ay, az, bx, by, bz, cx, cy, cz) {
        const offset = this.#reserve(9)
        const values = this.#values
        values[offset] = ax
        values[offset + 1] = ay
        values[offset + 2] = az
        values[offset + 3] = bx
        values[offset + 4] = by
        values[offset + 5] = bz
        values[offset + 6] = cx
        values[offset + 7] = cy
        values[offset + 8] = cz
    }

    /**
     * Appends a part of another list.
     * @param {ArrayLike<number>} source Coordinates.
     * @param {number} [start] First coordinate.
     * @param {number} [end] End of the part.
     * @returns {void}
     */
    append(source, start = 0, end = source.length) {
        if (end <= start) return

        const offset = this.#reserve(end - start)
        if (ArrayBuffer.isView(source)) {
            this.#values.set(source.subarray(start, end), offset)
            return
        }
        for (let index = start; index < end; index += 1) {
            this.#values[offset + index - start] = source[index]
        }
    }

    /**
     * Appends a convex polygon as triangles around its first corner.
     * @param {ArrayLike<number>} polygon Coordinates, three per corner.
     * @param {number} [start] First coordinate of the polygon.
     * @param {number} [end] End of the polygon.
     * @returns {void}
     */
    appendFan(polygon, start = 0, end = polygon.length) {
        const count = (end - start) / 3 - 2
        if (count < 1) return

        let offset = this.#reserve(count * 9)
        const values = this.#values
        const x = polygon[start]
        const y = polygon[start + 1]
        const z = polygon[start + 2]
        for (let corner = start + 3; corner + 3 < end; corner += 3) {
            values[offset] = x
            values[offset + 1] = y
            values[offset + 2] = z
            for (let index = 0; index < 6; index += 1) {
                values[offset + 3 + index] = polygon[corner + index]
            }
            offset += 9
        }
    }

    /**
     * Makes room for more coordinates.
     * @param {number} count Number of new coordinates.
     * @returns {number} Position of the first new coordinate.
     */
    #reserve(count) {
        const offset = this.#length
        this.#length += count
        if (this.#length > this.#values.length) {
            const grown = new Float32Array(
                Math.max(this.#length, this.#values.length * 2)
            )
            grown.set(this.#values.subarray(0, offset))
            this.#values = grown
        }
        return offset
    }
}
