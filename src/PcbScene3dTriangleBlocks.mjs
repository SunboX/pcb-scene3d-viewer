/**
 * Lets rays skip most triangles of large meshes. Three.js looks at every
 * triangle of a mesh whose box a ray meets, which takes many milliseconds for
 * a detailed model, each time the pointer moves. Triangles that follow each
 * other mostly lie close to each other, so blocks of them get boxes, and only
 * those blocks are looked at whose box the ray meets.
 */
export class PcbScene3dTriangleBlocks {
    /** Number of corners per block. */
    static #BLOCK_LENGTH = 3 * 128
    /** Keeps hits on the border of a box, as a share of the coordinates. */
    static #ROUNDING = 1e-6

    /** @type {WeakMap<object, Float64Array>} */
    static #boxes = new WeakMap()

    /**
     * Prepares all large meshes below a node for rays. Their triangles must not
     * change afterwards.
     * @param {any} root Node.
     * @returns {void}
     */
    static attach(root) {
        root?.traverse?.((node) => {
            if (PcbScene3dTriangleBlocks.#isLargeMesh(node)) {
                PcbScene3dTriangleBlocks.#attachTo(node)
            }
        })
    }

    /**
     * Tells whether a mesh has several blocks that keep their place.
     * @param {any} node Node.
     * @returns {boolean}
     */
    static #isLargeMesh(node) {
        return (
            Boolean(node.isMesh) &&
            typeof node.raycast === 'function' &&
            !node.isInstancedMesh &&
            !node.isSkinnedMesh &&
            !node.isBatchedMesh &&
            !node.morphTargetInfluences?.length &&
            node.geometry?.drawRange?.count === Infinity &&
            PcbScene3dTriangleBlocks.#cornerCount(node.geometry) >
                2 * PcbScene3dTriangleBlocks.#BLOCK_LENGTH
        )
    }

    /**
     * Replaces the test of all triangles of a mesh.
     * @param {any} mesh Mesh.
     * @returns {void}
     */
    static #attachTo(mesh) {
        const { raycast } = mesh
        mesh.raycast = (raycaster, hits) => {
            const { geometry } = mesh
            const { start, count } = geometry.drawRange
            try {
                for (const range of PcbScene3dTriangleBlocks.#findRanges(
                    mesh,
                    raycaster.ray
                )) {
                    geometry.setDrawRange(range.start, range.count)
                    raycast.call(mesh, raycaster, hits)
                }
            } finally {
                geometry.setDrawRange(start, count)
            }
        }
    }

    /**
     * Finds the blocks whose box a ray meets.
     * @param {any} mesh Mesh.
     * @param {any} ray Ray in the coordinates of the scene.
     * @returns {{ start: number, count: number }[]} Corners of blocks that follow each other.
     */
    static #findRanges({ geometry, matrixWorld }, ray) {
        const { origin, direction } = ray
            .clone()
            .applyMatrix4(matrixWorld.clone().invert())
        const boxes = PcbScene3dTriangleBlocks.#boxesOf(geometry)
        const length = PcbScene3dTriangleBlocks.#BLOCK_LENGTH
        const ranges = []
        for (let index = 0; index < boxes.length; index += 6) {
            if (
                !PcbScene3dTriangleBlocks.#meetsBox(
                    boxes,
                    index,
                    origin,
                    direction
                )
            ) {
                continue
            }

            const start = (index / 6) * length
            const last = ranges.at(-1)
            if (last && last.start + last.count === start) last.count += length
            else ranges.push({ start, count: length })
        }
        return ranges
    }

    /**
     * Tells whether a ray meets a box.
     * @param {Float64Array} boxes Smallest and largest coordinates of all boxes.
     * @param {number} index Start of the box.
     * @param {{ x: number, y: number, z: number }} origin Start of the ray.
     * @param {{ x: number, y: number, z: number }} direction Direction of the ray.
     * @returns {boolean}
     */
    static #meetsBox(boxes, index, origin, direction) {
        let near = 0
        let far = Infinity
        for (const [axis, name] of ['x', 'y', 'z'].entries()) {
            const low = boxes[index + axis] - origin[name]
            const high = boxes[index + axis + 3] - origin[name]
            const step = direction[name]
            if (step === 0) {
                if (low > 0 || high < 0) return false
                continue
            }
            near = Math.max(near, (step > 0 ? low : high) / step)
            far = Math.min(far, (step > 0 ? high : low) / step)
            if (near > far) return false
        }
        return true
    }

    /**
     * Returns the boxes of a geometry, which copies of a model share.
     * @param {any} geometry Geometry.
     * @returns {Float64Array} Smallest and largest coordinates per block.
     */
    static #boxesOf(geometry) {
        let boxes = PcbScene3dTriangleBlocks.#boxes.get(geometry)
        if (!boxes) {
            boxes = PcbScene3dTriangleBlocks.#measureBlocks(geometry)
            PcbScene3dTriangleBlocks.#boxes.set(geometry, boxes)
        }
        return boxes
    }

    /**
     * Measures the boxes of all blocks.
     * @param {any} geometry Geometry.
     * @returns {Float64Array} Smallest and largest coordinates per block.
     */
    static #measureBlocks({ index, attributes: { position } }) {
        const length = PcbScene3dTriangleBlocks.#BLOCK_LENGTH
        const total = (index ?? position).count
        const boxes = new Float64Array(Math.ceil(total / length) * 6)
        for (let start = 0; start < total; start += length) {
            const low = [Infinity, Infinity, Infinity]
            const high = [-Infinity, -Infinity, -Infinity]
            const end = Math.min(start + length, total)
            for (let corner = start; corner < end; corner += 1) {
                const vertex = index ? index.getX(corner) : corner
                for (let axis = 0; axis < 3; axis += 1) {
                    const value = position.getComponent(vertex, axis)
                    if (value < low[axis]) low[axis] = value
                    if (value > high[axis]) high[axis] = value
                }
            }
            for (let axis = 0; axis < 3; axis += 1) {
                const margin =
                    PcbScene3dTriangleBlocks.#ROUNDING *
                    Math.max(1, Math.abs(low[axis]), Math.abs(high[axis]))
                boxes[(start / length) * 6 + axis] = low[axis] - margin
                boxes[(start / length) * 6 + axis + 3] = high[axis] + margin
            }
        }
        return boxes
    }

    /**
     * Counts the corners of all triangles.
     * @param {any} geometry Geometry.
     * @returns {number}
     */
    static #cornerCount({ index, attributes }) {
        return (index ?? attributes?.position)?.count ?? 0
    }
}
