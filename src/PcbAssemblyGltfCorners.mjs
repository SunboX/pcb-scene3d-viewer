/**
 * Collects the corners of triangles for one part of a GLTF file. The triangles
 * of a flat face have the same direction, so most of their corners say the same
 * as a corner of another triangle. The file holds such a corner only once.
 */
export class PcbAssemblyGltfCorners {
    /** Numbers of a place and of a direction. */
    static #POSITION_SIZE = 3
    static #NORMAL_SIZE = 3
    /** Corners that find room at first. */
    static #FIRST_CAPACITY = 64

    /** @type {number} */
    #textureSize

    /** @type {number} */
    #colorSize

    /** @type {number} Numbers of one corner. */
    #size

    /** @type {Float32Array} Numbers of all corners as the file holds them, one corner after the other. */
    #values

    /** @type {Uint32Array} The same numbers as bits. */
    #bits

    /** @type {Int32Array} Corners by the hash of their numbers, counted from one. */
    #slots

    /** @type {number} */
    #count = 0

    /** @type {number[]} */
    #indexes = []

    /**
     * @param {{ textureSize?: number, colorSize?: number }} [sizes] Numbers of a place in a picture and of a color, zero without them.
     */
    constructor({ textureSize = 0, colorSize = 0 } = {}) {
        this.#textureSize = textureSize
        this.#colorSize = colorSize
        this.#size =
            PcbAssemblyGltfCorners.#POSITION_SIZE +
            PcbAssemblyGltfCorners.#NORMAL_SIZE +
            textureSize +
            colorSize
        this.#reserve(PcbAssemblyGltfCorners.#FIRST_CAPACITY)
    }

    /** @returns {number} Number of different corners. */
    get count() {
        return this.#count
    }

    /** @returns {number[]} Corners of all triangles, three per triangle. */
    get indexes() {
        return this.#indexes
    }

    /** @returns {Float32Array} Places of the corners. */
    get positions() {
        return this.#column(0, PcbAssemblyGltfCorners.#POSITION_SIZE)
    }

    /** @returns {Float32Array} Directions of the faces at the corners. */
    get normals() {
        return this.#column(
            PcbAssemblyGltfCorners.#POSITION_SIZE,
            PcbAssemblyGltfCorners.#NORMAL_SIZE
        )
    }

    /** @returns {Float32Array} Places of the corners in the picture. */
    get textureCoordinates() {
        return this.#column(
            this.#size - this.#colorSize - this.#textureSize,
            this.#textureSize
        )
    }

    /** @returns {Float32Array} Colors of the corners. */
    get colors() {
        return this.#column(this.#size - this.#colorSize, this.#colorSize)
    }

    /**
     * Adds the next corner of a triangle.
     * @param {number[]} position Place.
     * @param {number[]} normal Direction of the triangle.
     * @param {number[]} [textureCoordinates] Place in the picture.
     * @param {number[]} [color] Color.
     * @returns {void}
     */
    add(position, normal, textureCoordinates = [], color = []) {
        if ((this.#count + 1) * 2 > this.#slots.length) {
            this.#reserve(this.#count * 2)
        }

        const start = this.#count * this.#size
        let place = start
        for (const list of [position, normal, textureCoordinates, color]) {
            for (const value of list) {
                // The sign of a zero would tell equal corners apart.
                this.#values[place] = Math.fround(value) || 0
                place += 1
            }
        }
        const corner = this.#find(start)
        if (corner === this.#count) this.#count += 1
        this.#indexes.push(corner)
    }

    /**
     * Finds the corner with the numbers of the last one.
     * @param {number} start First number of the last corner.
     * @returns {number} The number of corners if there is none, so that the last one counts from now on.
     */
    #find(start) {
        const mask = this.#slots.length - 1
        let slot = this.#hash(start) & mask
        while (this.#slots[slot]) {
            const corner = this.#slots[slot] - 1
            if (this.#isSame(corner * this.#size, start)) return corner
            slot = (slot + 1) & mask
        }
        this.#slots[slot] = this.#count + 1
        return this.#count
    }

    /**
     * Tells whether two corners have the same numbers.
     * @param {number} first First number of a corner.
     * @param {number} second First number of another corner.
     * @returns {boolean}
     */
    #isSame(first, second) {
        for (let step = 0; step < this.#size; step += 1) {
            if (this.#bits[first + step] !== this.#bits[second + step]) {
                return false
            }
        }
        return true
    }

    /**
     * Sums up the numbers of a corner in one number.
     * @param {number} start First number of the corner.
     * @returns {number}
     */
    #hash(start) {
        let hash = 0
        for (let step = 0; step < this.#size; step += 1) {
            hash = Math.imul(hash ^ this.#bits[start + step], 0x5bd1e995)
            hash ^= hash >>> 15
        }
        return hash
    }

    /**
     * Makes room for corners.
     * @param {number} capacity Number of corners, a power of two.
     * @returns {void}
     */
    #reserve(capacity) {
        const values = new Float32Array(capacity * this.#size)
        if (this.#values) values.set(this.#values)
        this.#values = values
        this.#bits = new Uint32Array(values.buffer)
        this.#slots = new Int32Array(capacity * 2)

        const mask = this.#slots.length - 1
        for (let corner = 0; corner < this.#count; corner += 1) {
            let slot = this.#hash(corner * this.#size) & mask
            while (this.#slots[slot]) slot = (slot + 1) & mask
            this.#slots[slot] = corner + 1
        }
    }

    /**
     * Collects the numbers of all corners for one use.
     * @param {number} offset First of these numbers in a corner.
     * @param {number} size How many a corner has.
     * @returns {Float32Array}
     */
    #column(offset, size) {
        const column = new Float32Array(this.#count * size)
        for (let corner = 0; corner < this.#count; corner += 1) {
            for (let step = 0; step < size; step += 1) {
                column[corner * size + step] =
                    this.#values[corner * this.#size + offset + step]
            }
        }
        return column
    }
}
