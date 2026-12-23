/**
 * Computes the normals of separate triangles. The numbers are the same as
 * those of three.js, which measures and scales every corner on its own.
 */
export class PcbScene3dFlatNormals {
    /**
     * Sets the normals of a geometry.
     * @param {any} THREE Three.js namespace.
     * @param {any} geometry Geometry.
     * @returns {void}
     */
    static compute(THREE, geometry) {
        const position = geometry?.getAttribute?.('position')
        if (
            geometry?.index ||
            !THREE.BufferAttribute ||
            !(position?.array instanceof Float32Array) ||
            position.isInterleavedBufferAttribute ||
            position.itemSize !== 3
        ) {
            geometry?.computeVertexNormals?.()
            return
        }

        geometry.setAttribute(
            'normal',
            new THREE.BufferAttribute(
                PcbScene3dFlatNormals.#resolve(position.array),
                3
            )
        )
    }

    /**
     * Resolves the normals of separate triangles.
     * @param {Float32Array} positions Coordinates, nine per triangle.
     * @returns {Float32Array}
     */
    static #resolve(positions) {
        const normals = new Float32Array(positions.length)
        for (let index = 0; index + 8 < positions.length; index += 9) {
            const bx = positions[index + 3]
            const by = positions[index + 4]
            const bz = positions[index + 5]
            const ux = positions[index + 6] - bx
            const uy = positions[index + 7] - by
            const uz = positions[index + 8] - bz
            const vx = positions[index] - bx
            const vy = positions[index + 1] - by
            const vz = positions[index + 2] - bz
            const x = Math.fround(uy * vz - uz * vy)
            const y = Math.fround(uz * vx - ux * vz)
            const z = Math.fround(ux * vy - uy * vx)
            const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
            for (let corner = index; corner < index + 9; corner += 3) {
                normals[corner] = x * scale
                normals[corner + 1] = y * scale
                normals[corner + 2] = z * scale
            }
        }
        return normals
    }
}
