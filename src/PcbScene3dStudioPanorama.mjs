/**
 * Small panoramas of studio lights in linear radiance. Three.js filters each
 * one once, so every surface reflects it at its own roughness.
 */
export class PcbScene3dStudioPanorama {
    static #WIDTH = 256
    static #HEIGHT = 128
    static #surfacePixels
    static #contactPixels

    /**
     * Neutral panels above and below the board for all surfaces.
     * @param {any} THREE Three.js namespace.
     * @returns {any} Equirectangular reflection texture.
     */
    static surfaces(THREE) {
        this.#surfacePixels ??= this.#buildPixels(
            THREE,
            (x, y, z) => 0.04 + this.#lights(x, y, z, 3.15, 6.1, 4.9)
        )
        return this.#texture(THREE, this.#surfacePixels)
    }

    /**
     * Soft bands for polished contacts. The flat side of an upright pin
     * mirrors only a few degrees of its surroundings. Bands that follow the
     * height and turn with the direction give it a gradient along its length,
     * and the light between them keeps it from turning black. Two sides at a
     * right angle mirror opposite directions. The odd number of turns makes
     * one bright where the other is dark, so the edge between them shows.
     * @param {any} THREE Three.js namespace.
     * @returns {any} Equirectangular reflection texture.
     */
    static contacts(THREE) {
        this.#contactPixels ??= this.#buildPixels(THREE, (x, y, z) => {
            const height = Math.asin(Math.min(1, z))
            const band =
                0.5 + 0.5 * Math.cos(height * 36 + 3 * Math.atan2(y, x))
            return (
                0.22 + 1.9 * band ** 3 + this.#lights(x, y, z, 1.6, 3.05, 2.45)
            )
        })
        return this.#texture(THREE, this.#contactPixels)
    }

    /**
     * A wide panel lights the package faces, narrow side strips pick up pins
     * and bevels.
     * @param {number} x Direction along the board.
     * @param {number} y Direction across the board.
     * @param {number} z Distance from the board plane, the same on both sides.
     * @param {number} panel Level of the wide panel.
     * @param {number} rim Level of the first strip.
     * @param {number} side Level of the second strip.
     * @returns {number} Radiance.
     */
    static #lights(x, y, z, panel, rim, side) {
        return (
            panel *
                Math.exp(-72 * (x + 0.9 * z) ** 2 - 4 * (y - 0.84 * z) ** 2) +
            rim * Math.exp(-86 * (y + 0.65 * x) ** 2 - 5 * (z - 0.4 * x) ** 2) +
            side *
                Math.exp(
                    -116 * (x - 1.28 * y) ** 2 -
                        5 * (z - 0.8 * Math.abs(y)) ** 2
                )
        )
    }

    /**
     * Samples one neutral light distribution in all directions.
     * @param {any} THREE Three.js namespace.
     * @param {(x: number, y: number, z: number) => number} radiance Level of a direction.
     * @returns {Uint16Array} Half-float RGBA texels.
     */
    static #buildPixels(THREE, radiance) {
        const width = this.#WIDTH
        const height = this.#HEIGHT
        const pixels = new Uint16Array(width * height * 4)
        const one = THREE.DataUtils.toHalfFloat(1)
        let index = 0
        for (let row = 0; row < height; row++) {
            const latitude = Math.PI * ((row + 0.5) / height - 0.5)
            const y = Math.sin(latitude)
            const radius = Math.cos(latitude)
            for (let col = 0; col < width; col++) {
                const longitude = Math.PI * ((2 * (col + 0.5)) / width - 1)
                const x = radius * Math.cos(longitude)
                const z = Math.abs(radius * Math.sin(longitude))
                const level = THREE.DataUtils.toHalfFloat(radiance(x, y, z))
                pixels[index++] = level
                pixels[index++] = level
                pixels[index++] = level
                pixels[index++] = one
            }
        }
        return pixels
    }

    /**
     * Each renderer owns a disposable texture. Only its read-only pixels are
     * shared.
     * @param {any} THREE Three.js namespace.
     * @param {Uint16Array} pixels Half-float RGBA texels.
     * @returns {any} Equirectangular reflection texture.
     */
    static #texture(THREE, pixels) {
        const map = new THREE.DataTexture(
            pixels,
            this.#WIDTH,
            this.#HEIGHT,
            THREE.RGBAFormat,
            THREE.HalfFloatType
        )
        map.mapping = THREE.EquirectangularReflectionMapping
        map.magFilter = map.minFilter = THREE.LinearFilter
        map.needsUpdate = true
        return map
    }
}
