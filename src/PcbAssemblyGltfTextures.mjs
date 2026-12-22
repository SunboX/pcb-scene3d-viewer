const LINEAR = 9729
const NEAREST = 9728
const LINEAR_MIPMAP_LINEAR = 9987
const WRAP_MODES = Object.freeze({
    clamp: 33071,
    mirror: 33648,
    repeat: 10497
})

/**
 * @typedef {object} TextureUse
 * @property {'clamp' | 'mirror' | 'repeat'} [wrapS] What lies beside the picture.
 * @property {'clamp' | 'mirror' | 'repeat'} [wrapT] What lies above and below the picture.
 * @property {boolean} [isPixelated] Whether the pixels of the picture stay sharp.
 */

/**
 * Collects the pictures of a GLTF file, each of them once.
 */
export class PcbAssemblyGltfTextures {
    /** @type {{ uri: string }[]} */
    #images = []

    /** @type {Map<string, number>} */
    #imageIndexes = new Map()

    /** @type {object[]} */
    #samplers = []

    /** @type {object[]} */
    #textures = []

    /**
     * Images of the file, as data URIs.
     * @returns {{ uri: string }[]}
     */
    get images() {
        return this.#images
    }

    /**
     * Resolves the texture of a picture and adds it when it is new.
     * @param {string} uri Image data URI.
     * @param {TextureUse} [use] How the picture lies on the faces.
     * @returns {number} Index of the texture.
     */
    index(uri, use = {}) {
        const source = this.#imageIndex(uri)
        const sampler = this.#samplerIndex(use)
        const index = this.#textures.findIndex(
            (texture) =>
                texture.source === source && texture.sampler === sampler
        )

        return index >= 0 ? index : this.#textures.push({ sampler, source }) - 1
    }

    /**
     * Builds the texture entries of the file.
     * @param {object[]} [images] Images as the file holds them.
     * @returns {{ samplers?: object[], images?: object[], textures?: object[] }}
     */
    entries(images = this.#images) {
        return images.length
            ? { samplers: this.#samplers, images, textures: this.#textures }
            : {}
    }

    /**
     * Resolves the index of an image.
     * @param {string} uri Image data URI.
     * @returns {number}
     */
    #imageIndex(uri) {
        if (!this.#imageIndexes.has(uri)) {
            this.#imageIndexes.set(uri, this.#images.push({ uri }) - 1)
        }

        return this.#imageIndexes.get(uri)
    }

    /**
     * Resolves the index of a sampler.
     * @param {TextureUse} use How the picture lies on the faces.
     * @returns {number}
     */
    #samplerIndex({ wrapS, wrapT, isPixelated }) {
        const sampler = {
            magFilter: isPixelated ? NEAREST : LINEAR,
            minFilter: isPixelated ? NEAREST : LINEAR_MIPMAP_LINEAR,
            wrapS: WRAP_MODES[wrapS] || WRAP_MODES.clamp,
            wrapT: WRAP_MODES[wrapT] || WRAP_MODES.clamp
        }
        const index = this.#samplers.findIndex((known) =>
            Object.keys(sampler).every((key) => known[key] === sampler[key])
        )

        return index >= 0 ? index : this.#samplers.push(sampler) - 1
    }
}
