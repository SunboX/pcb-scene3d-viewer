/**
 * Defines the color space of assembly meshes. `color` and `vertexColors` of a
 * mesh hold linear sRGB values from 0 to 1, as glTF, Three.js, and the STEP
 * importer count them. Sources with display values convert them on reading, and
 * writers of formats with display values convert them back.
 */
export class PcbAssemblyColor {
    /** Linear color of meshes that state none, the light gray of the 3D view. */
    static DEFAULT = Object.freeze([0.55, 0.56, 0.58])

    /**
     * Converts a display color to a mesh color. A fourth value is an opacity
     * and stays as it is.
     * @param {number[]} color sRGB color with channels from 0 to 1.
     * @returns {number[]}
     */
    static fromDisplay(color) {
        return color.map((value, index) =>
            index < 3 ? PcbAssemblyColor.#toLinear(value) : value
        )
    }

    /**
     * Converts a mesh color to a display color.
     * @param {number[]} color Linear RGB color with channels from 0 to 1.
     * @returns {number[]}
     */
    static toDisplay(color) {
        return color.map((value, index) =>
            index < 3 ? PcbAssemblyColor.#toSrgb(value) : value
        )
    }

    /**
     * Resolves the color that a mesh multiplies with the colors of its
     * vertices. A mesh with vertex colors alone is white below them.
     * @param {object | null | undefined} mesh Assembly mesh.
     * @returns {number[]} Linear RGB or RGBA color.
     */
    static baseColorOf(mesh) {
        if (Array.isArray(mesh?.color)) return mesh.color

        return PcbAssemblyColor.vertexColorsOf(mesh)
            ? [1, 1, 1]
            : [...PcbAssemblyColor.DEFAULT]
    }

    /**
     * Returns the vertex colors of a mesh when they belong to its vertices.
     * @param {object | null | undefined} mesh Assembly mesh.
     * @returns {(number[] | null)[] | null}
     */
    static vertexColorsOf(mesh) {
        const colors = mesh?.vertexColors

        return Array.isArray(colors) &&
            colors.length === mesh?.vertices?.length &&
            colors.some(Boolean)
            ? colors
            : null
    }

    /**
     * Resolves the display color of a mesh for formats with one color per mesh.
     * The colors of the vertices multiply with the color of the mesh, so their
     * mean over the corners of all faces comes closest to what is seen.
     * @param {object | null | undefined} mesh Assembly mesh.
     * @returns {number[]}
     */
    static displayColorOf(mesh) {
        const color = PcbAssemblyColor.baseColorOf(mesh)
        const shade = PcbAssemblyColor.#meanVertexColor(mesh)

        return PcbAssemblyColor.toDisplay(
            [0, 1, 2].map(
                (channel) =>
                    PcbAssemblyColor.#unit(color[channel]) * shade[channel]
            )
        )
    }

    /**
     * Averages the vertex colors over the corners of all faces. A corner
     * without a color counts as white, which leaves the mesh color as it is.
     * @param {object | null | undefined} mesh Assembly mesh.
     * @returns {number[]}
     */
    static #meanVertexColor(mesh) {
        const colors = PcbAssemblyColor.vertexColorsOf(mesh)
        const sums = [0, 0, 0]
        let count = 0
        if (colors) {
            for (const index of (mesh.faces || []).flat()) {
                const color = colors[index] || [1, 1, 1]
                for (let channel = 0; channel < 3; channel += 1) {
                    sums[channel] += PcbAssemblyColor.#unit(color[channel])
                }
                count += 1
            }
        }

        return count ? sums.map((sum) => sum / count) : [1, 1, 1]
    }

    /**
     * Converts one sRGB channel to its linear value.
     * @param {number} value Display value.
     * @returns {number}
     */
    static #toLinear(value) {
        return value <= 0.04045
            ? value / 12.92
            : Math.pow((value + 0.055) / 1.055, 2.4)
    }

    /**
     * Converts one linear channel to its sRGB value.
     * @param {number} value Linear value.
     * @returns {number}
     */
    static #toSrgb(value) {
        return value <= 0.0031308
            ? value * 12.92
            : 1.055 * Math.pow(value, 1 / 2.4) - 0.055
    }

    /**
     * Clamps one channel into the unit interval.
     * @param {unknown} value Candidate value.
     * @returns {number}
     */
    static #unit(value) {
        return Math.min(Math.max(Number(value) || 0, 0), 1)
    }
}
