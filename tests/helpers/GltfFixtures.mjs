/** Sizes of numbers in a GLTF file, and how to read them, by their type. */
const NUMBERS = {
    5123: { size: 2, read: 'readUInt16LE' },
    5125: { size: 4, read: 'readUInt32LE' },
    5126: { size: 4, read: 'readFloatLE' }
}
/** How many numbers belong together. */
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }

/**
 * Reads the values of an accessor.
 * @param {object} gltf GLTF document that holds its data.
 * @param {number} index Accessor.
 * @returns {number[][]} Numbers of each value.
 */
export function readAccessor(gltf, index) {
    const { bufferView, componentType, count, type } = gltf.accessors[index]
    const { byteOffset = 0 } = gltf.bufferViews[bufferView]
    const bytes = Buffer.from(gltf.buffers[0].uri.split(',')[1], 'base64')
    const { size, read } = NUMBERS[componentType]
    const width = WIDTHS[type]
    return Array.from({ length: count }, (_, value) =>
        Array.from({ length: width }, (_, step) =>
            bytes[read](byteOffset + (value * width + step) * size)
        )
    )
}

/**
 * Reads the values at the corners of all triangles.
 * @param {object} gltf GLTF document that holds its data.
 * @param {{ attributes: Record<string, number>, indices: number }} primitive Part of a mesh.
 * @param {string} [use] What the values stand for.
 * @returns {number[][][]} Three values per triangle.
 */
export function readTriangles(gltf, primitive, use = 'POSITION') {
    const values = readAccessor(gltf, primitive.attributes[use])
    const corners = readAccessor(gltf, primitive.indices).map(
        ([corner]) => values[corner]
    )
    return Array.from({ length: corners.length / 3 }, (_, triangle) =>
        corners.slice(triangle * 3, triangle * 3 + 3)
    )
}
