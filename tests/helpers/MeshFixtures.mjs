import * as THREE from 'three'

/**
 * Builds made-up meshes and finds out what a view from above shows of them.
 */
export class MeshFixtures {
    /**
     * Builds a flat rectangle.
     * @param {number} left Left side.
     * @param {number} low Lower side.
     * @param {number} width Width.
     * @param {number} height Height.
     * @param {number} [z] Height above the board.
     * @returns {any} Geometry with indexes and normals.
     */
    static plate(left, low, width, height, z = 0) {
        return new THREE.PlaneGeometry(width, height).translate(
            left + width / 2,
            low + height / 2,
            z
        )
    }

    /**
     * Builds a lit material.
     * @param {number} color Color.
     * @param {object} [options] More properties.
     * @returns {any}
     */
    static material(color, options = {}) {
        return new THREE.MeshStandardMaterial({ color, ...options })
    }

    /**
     * Lists all meshes below a node.
     * @param {any} root Node.
     * @returns {any[]}
     */
    static meshes(root) {
        const meshes = []
        root.traverse((node) => {
            if (node.isMesh) meshes.push(node)
        })
        return meshes
    }

    /**
     * Finds the colors that a view from above shows. Like in three.js, opaque
     * surfaces are drawn by their render order and the number of their
     * material, and at the same height the last one is seen.
     * @param {any} root Node.
     * @param {{ x: number, y: number }[]} points Places to look at.
     * @returns {(string | null)[]} Colors, or null where nothing is drawn.
     */
    static seenFromAbove(root, points) {
        const triangles = MeshFixtures.#drawnTriangles(root)
        return points.map(({ x, y }) => {
            let highest = -Infinity
            let color = null
            for (const triangle of triangles) {
                const height = triangle.heightAt(x, y)
                if (height === null || height < highest - 1e-6) continue
                highest = height
                color = triangle.color
            }
            return color
        })
    }

    /**
     * Lists the opaque triangles in the order in which they are drawn.
     * @param {any} root Node.
     * @returns {{ color: string, heightAt: (x: number, y: number) => number | null }[]}
     */
    static #drawnTriangles(root) {
        root.updateMatrixWorld(true)
        const items = []
        root.traverseVisible((node) => {
            if (!node.isMesh) return
            const { geometry, material } = node
            const total = (geometry.index ?? geometry.attributes.position).count
            const groups = Array.isArray(material)
                ? geometry.groups
                : [{ start: 0, count: total, materialIndex: 0 }]
            for (const { start, count, materialIndex } of groups) {
                const surface = [material].flat()[materialIndex]
                if (surface.transparent || surface.transmission > 0) continue
                items.push({ node, surface, start, count })
            }
        })
        items.sort(
            (left, right) =>
                left.node.renderOrder - right.node.renderOrder ||
                left.surface.id - right.surface.id ||
                left.node.id - right.node.id
        )
        return items.flatMap((item) => MeshFixtures.#trianglesOf(item))
    }

    /**
     * Lists the triangles of one material of a mesh.
     * @param {{ node: any, surface: any, start: number, count: number }} item Part of a mesh.
     * @returns {{ color: string, heightAt: (x: number, y: number) => number | null }[]}
     */
    static #trianglesOf({ node, surface, start, count }) {
        const { index, attributes } = node.geometry
        const places = node.isInstancedMesh
            ? Array.from({ length: node.count }, (_, instance) => {
                  const place = new THREE.Matrix4()
                  node.getMatrixAt(instance, place)
                  return place.premultiply(node.matrixWorld)
              })
            : [node.matrixWorld]
        return places.flatMap((place) =>
            Array.from({ length: count / 3 }, (_, triangle) => {
                const vertices = [0, 1, 2].map((corner) => {
                    const place = start + triangle * 3 + corner
                    return index ? index.getX(place) : place
                })
                const color = surface.color.clone()
                if (surface.vertexColors) {
                    const shade = new THREE.Color(0, 0, 0)
                    if (attributes.color) {
                        shade.fromBufferAttribute(attributes.color, vertices[0])
                    }
                    color.multiply(shade)
                }
                return {
                    color: color.getHexString(),
                    heightAt: MeshFixtures.#heightFinder(
                        vertices.map((vertex) =>
                            new THREE.Vector3()
                                .fromBufferAttribute(
                                    attributes.position,
                                    vertex
                                )
                                .applyMatrix4(place)
                        )
                    )
                }
            })
        )
    }

    /**
     * Prepares a triangle for looking up its height.
     * @param {any[]} corners Corners.
     * @returns {(x: number, y: number) => number | null} Returns null beside the triangle.
     */
    static #heightFinder([a, b, c]) {
        const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)
        return (x, y) => {
            const second = (x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)
            const third = (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)
            const [u, v] = [second / area, third / area]
            if (!(u >= 0 && v >= 0 && u + v <= 1)) return null
            return a.z + u * (b.z - a.z) + v * (c.z - a.z)
        }
    }
}
