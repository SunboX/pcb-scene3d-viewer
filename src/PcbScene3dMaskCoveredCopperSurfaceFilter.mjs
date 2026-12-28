/**
 * Keeps only the outward-facing surface of solder-mask-covered copper relief.
 */
export class PcbScene3dMaskCoveredCopperSurfaceFilter {
    static #Z_EPSILON = 0.001

    /**
     * Removes hidden underside and side-wall triangles from one mesh.
     * @param {any | null} mesh Copper relief mesh.
     * @returns {void}
     */
    static keepOuterSurface(mesh) {
        PcbScene3dMaskCoveredCopperSurfaceFilter.#filterOuterTriangles(mesh, {
            keepSideWalls: false
        })
    }

    /**
     * Removes the hidden underside while keeping shallow edge walls.
     * @param {any | null} mesh Copper relief mesh.
     * @returns {void}
     */
    static keepOuterRelief(mesh) {
        PcbScene3dMaskCoveredCopperSurfaceFilter.#filterOuterTriangles(mesh, {
            keepSideWalls: true
        })
    }

    /**
     * Keeps only triangles that are visible above the solder mask. The normals
     * of the mesh have to be computed anew afterwards.
     * @param {any | null} mesh Copper relief mesh.
     * @param {{ keepSideWalls?: boolean }} options Filter options.
     * @returns {void}
     */
    static #filterOuterTriangles(mesh, options) {
        const geometry = mesh?.geometry
        const position = geometry?.getAttribute?.('position')
        const source = position?.array
        if (!source || position.itemSize !== 3) {
            return
        }

        const zBounds =
            PcbScene3dMaskCoveredCopperSurfaceFilter.#zBounds(source)
        // Caps and walls already reach the outside unless clipping left a
        // triangle entirely below the surface. Avoid scanning those meshes twice.
        if (options.keepSideWalls && zBounds.lowestTop === zBounds.maxZ) return
        let length = 0
        for (let index = 0; index + 8 < source.length; index += 9) {
            if (
                !PcbScene3dMaskCoveredCopperSurfaceFilter.#keepsTriangle(
                    source,
                    index,
                    zBounds,
                    options
                )
            ) {
                continue
            }
            if (length < index) source.copyWithin(length, index, index + 9)
            length += 9
        }

        if (!length || length === source.length) {
            return
        }

        geometry.setAttribute(
            'position',
            new position.constructor(
                ArrayBuffer.isView(source)
                    ? source.subarray(0, length)
                    : source.slice(0, length),
                position.itemSize,
                position.normalized
            )
        )
        geometry.deleteAttribute?.('normal')
    }

    /**
     * Checks whether one triangle should stay in the visible relief mesh.
     * @param {ArrayLike<number>} source Position buffer.
     * @param {number} index Triangle start index.
     * @param {{ minZ: number, maxZ: number }} zBounds Geometry Z bounds.
     * @param {{ keepSideWalls?: boolean }} options Filter options.
     * @returns {boolean}
     */
    static #keepsTriangle(source, index, zBounds, options) {
        const a = Number(source[index + 2])
        const b = Number(source[index + 5])
        const c = Number(source[index + 8])
        const epsilon = PcbScene3dMaskCoveredCopperSurfaceFilter.#Z_EPSILON
        const hasTop =
            Math.abs(a - zBounds.maxZ) <= epsilon ||
            Math.abs(b - zBounds.maxZ) <= epsilon ||
            Math.abs(c - zBounds.maxZ) <= epsilon
        if (!hasTop || options?.keepSideWalls === true) return hasTop
        const hasBottom =
            Math.abs(a - zBounds.minZ) <= epsilon ||
            Math.abs(b - zBounds.minZ) <= epsilon ||
            Math.abs(c - zBounds.minZ) <= epsilon
        return !hasBottom
    }

    /**
     * Finds the Z bounds and the lowest triangle peak in one packed XYZ buffer.
     * @param {ArrayLike<number>} source Position buffer.
     * @returns {{ minZ: number, maxZ: number, lowestTop: number }}
     */
    static #zBounds(source) {
        let minZ = Infinity
        let maxZ = -Infinity
        let lowestTop = Infinity
        for (let index = 2; index + 6 < source.length; index += 9) {
            const a = source[index]
            const b = source[index + 3]
            const c = source[index + 6]
            const top = Math.max(a, b, c)
            minZ = Math.min(minZ, a, b, c)
            maxZ = Math.max(maxZ, top)
            lowestTop = Math.min(lowestTop, top)
        }
        return { minZ, maxZ, lowestTop }
    }
}
