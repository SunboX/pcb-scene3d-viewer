import earcut from 'earcut'

const ANGLE_EPSILON = 1e-9
const NORMAL_EPSILON = 1e-12

/**
 * Splits planar mesh faces for assembly formats that hold triangles or expect
 * convex faces.
 */
export class PcbAssemblyPolygonTriangulator {
    /**
     * Triangulates one mesh face without assuming the polygon is convex.
     * @param {number[]} indexes Face vertex indexes.
     * @param {number[][]} vertices Mesh vertices.
     * @returns {number[][]} Triangles in the winding of the face.
     */
    static triangulateFace(indexes, vertices) {
        if (indexes.length <= 3) {
            return indexes.length === 3 ? [[...indexes]] : []
        }

        const nodes = PcbAssemblyPolygonTriangulator.#project(indexes, vertices)
        return PcbAssemblyPolygonTriangulator.#isConvex(nodes, ANGLE_EPSILON)
            ? PcbAssemblyPolygonTriangulator.#fan(indexes)
            : PcbAssemblyPolygonTriangulator.#split(nodes)
    }

    /**
     * Splits one mesh face into convex faces. A convex face stays whole.
     * @param {number[]} indexes Face vertex indexes.
     * @param {number[][]} vertices Mesh vertices.
     * @returns {number[][]} Convex faces in the winding of the face.
     */
    static convexFaces(indexes, vertices) {
        if (indexes.length <= 3) {
            return [indexes]
        }

        const nodes = PcbAssemblyPolygonTriangulator.#project(indexes, vertices)
        return PcbAssemblyPolygonTriangulator.#isConvex(nodes, -ANGLE_EPSILON)
            ? [indexes]
            : PcbAssemblyPolygonTriangulator.#split(nodes)
    }

    /**
     * Computes the normal of a polygon with Newell's method. Unlike the normal
     * of three corners it also holds for polygons that start at a notch or
     * with points on one line.
     * @param {number[][]} points Polygon points.
     * @returns {number[]} Unit normal, or zeros without an area.
     */
    static normal(points) {
        const normal = [0, 0, 0]
        const origin = points[0] || normal
        let extent = 0

        for (let index = 0; index < points.length; index += 1) {
            const current = points[index]
            const next = points[(index + 1) % points.length]
            // Places relative to the first point keep small faces far away
            // from the origin exact.
            const ax = current[0] - origin[0]
            const ay = current[1] - origin[1]
            const az = current[2] - origin[2]
            const bx = next[0] - origin[0]
            const by = next[1] - origin[1]
            const bz = next[2] - origin[2]
            normal[0] += (ay - by) * (az + bz)
            normal[1] += (az - bz) * (ax + bx)
            normal[2] += (ax - bx) * (ay + by)
            extent = Math.max(extent, ax * ax + ay * ay + az * az)
        }

        const length = Math.hypot(...normal)
        return length > extent * NORMAL_EPSILON
            ? normal.map((value) => value / length)
            : [0, 0, 0]
    }

    /**
     * Projects a face onto the plane of two axes in which it is largest, as a
     * counterclockwise polygon.
     * @param {number[]} indexes Face vertex indexes.
     * @param {number[][]} vertices Mesh vertices.
     * @returns {{ sourceIndex: number, x: number, y: number }[] & { reversed?: boolean }}
     */
    static #project(indexes, vertices) {
        const known = indexes.filter((index) => Array.isArray(vertices[index]))
        const points = known.map((index) => vertices[index])
        const normal = PcbAssemblyPolygonTriangulator.normal(points)
        const dropped = PcbAssemblyPolygonTriangulator.#droppedAxis(
            points,
            normal
        )
        const [xAxis, yAxis] = [
            [1, 2],
            [2, 0],
            [0, 1]
        ][dropped]
        const nodes = known.map((sourceIndex) => ({
            sourceIndex,
            x: Number(vertices[sourceIndex][xAxis] || 0),
            y: Number(vertices[sourceIndex][yAxis] || 0)
        }))

        // The two axes follow the dropped one, so that the sign of the normal
        // tells the direction of the projected polygon.
        if (normal[dropped] < 0) {
            nodes.reverse()
            nodes.reversed = true
        }
        return nodes
    }

    /**
     * Resolves the axis along which a face is seen best. The halves of a
     * polygon that crosses itself can cancel each other out, then the axis in
     * which the face is thinnest takes the place of its normal.
     * @param {number[][]} points Face points.
     * @param {number[]} normal Face normal.
     * @returns {number}
     */
    static #droppedAxis(points, normal) {
        const sizes = normal.map(Math.abs)
        if (sizes.some((size) => size > 0)) {
            return sizes.indexOf(Math.max(...sizes))
        }

        const extents = [0, 1, 2].map((axis) => {
            const places = points.map((point) => Number(point[axis] || 0))
            return places.reduce(
                (extent, place) =>
                    Math.max(extent, Math.abs(place - places[0])),
                0
            )
        })
        return extents.indexOf(Math.min(...extents))
    }

    /**
     * Tests whether a counterclockwise polygon turns left at every corner and
     * runs around only once.
     * @param {{ x: number, y: number }[]} nodes Polygon nodes.
     * @param {number} minimumSine Sine of the smallest accepted turn.
     * @returns {boolean}
     */
    static #isConvex(nodes, minimumSine) {
        const count = nodes.length
        let turnsX = 0
        let turnsY = 0
        let signX = 0
        let signY = 0

        // The first edge is visited again at the end, which closes the round.
        for (let index = 0; index <= count; index += 1) {
            const previous = nodes[(index + count - 1) % count]
            const current = nodes[index % count]
            const next = nodes[(index + 1) % count]
            const beforeX = current.x - previous.x
            const beforeY = current.y - previous.y
            const afterX = next.x - current.x
            const afterY = next.y - current.y
            const scale = Math.sqrt(
                (beforeX * beforeX + beforeY * beforeY) *
                    (afterX * afterX + afterY * afterY)
            )
            if (beforeX * afterY - beforeY * afterX < minimumSine * scale) {
                return false
            }

            if (afterX && Math.sign(afterX) !== signX) {
                turnsX += signX ? 1 : 0
                signX = Math.sign(afterX)
            }
            if (afterY && Math.sign(afterY) !== signY) {
                turnsY += signY ? 1 : 0
                signY = Math.sign(afterY)
            }
        }

        // One round goes forth and back once in each axis.
        return turnsX <= 2 && turnsY <= 2
    }

    /**
     * Splits a counterclockwise polygon of any shape into triangles.
     * @param {{ sourceIndex: number, x: number, y: number }[] & { reversed?: boolean }} nodes Polygon nodes.
     * @returns {number[][]}
     */
    static #split(nodes) {
        const corners = earcut(nodes.flatMap(({ x, y }) => [x, y]))
        const triangles = []
        for (let index = 0; index < corners.length; index += 3) {
            triangles.push(corners.slice(index, index + 3))
        }

        return PcbAssemblyPolygonTriangulator.#withEdgePoints(
            triangles,
            nodes
        ).map((triangle) => {
            const [a, b, c] = triangle.map((index) => nodes[index].sourceIndex)
            return nodes.reversed ? [a, c, b] : [a, b, c]
        })
    }

    /**
     * Puts points back that lie on a straight edge. The triangulation leaves
     * them out, but the neighboring faces use them, and the body would have
     * open edges without them.
     * @param {number[][]} triangles Counterclockwise triangles of node positions.
     * @param {{ x: number, y: number }[]} nodes Polygon nodes.
     * @returns {number[][]}
     */
    static #withEdgePoints(triangles, nodes) {
        const used = new Set(triangles.flat())
        if (!used.size || used.size === nodes.length) {
            return triangles
        }

        const count = nodes.length
        const owners = new Map()
        const register = (triangle, position) =>
            triangle.forEach((from, corner) =>
                owners.set(from * count + triangle[(corner + 1) % 3], position)
            )
        triangles.forEach(register)

        for (const start of used) {
            let from = start
            let end = (start + 1) % count
            while (!used.has(end)) end = (end + 1) % count

            for (
                let point = (start + 1) % count;
                point !== end;
                point = (point + 1) % count
            ) {
                const position = owners.get(from * count + end)
                if (
                    position === undefined ||
                    !PcbAssemblyPolygonTriangulator.#isOnEdge(
                        nodes[point],
                        nodes[from],
                        nodes[end]
                    )
                ) {
                    continue
                }

                const tip = triangles[position].find(
                    (corner) => corner !== from && corner !== end
                )
                triangles[position] = [from, point, tip]
                register(triangles[position], position)
                register(
                    [point, end, tip],
                    triangles.push([point, end, tip]) - 1
                )
                from = point
            }
        }

        return triangles
    }

    /**
     * Tests whether a point lies between the ends of a straight edge.
     * @param {{ x: number, y: number }} point Candidate point.
     * @param {{ x: number, y: number }} from Edge start.
     * @param {{ x: number, y: number }} to Edge end.
     * @returns {boolean}
     */
    static #isOnEdge(point, from, to) {
        const edge = { x: to.x - from.x, y: to.y - from.y }
        const way = { x: point.x - from.x, y: point.y - from.y }
        const lengthSquared = edge.x * edge.x + edge.y * edge.y
        const along = edge.x * way.x + edge.y * way.y

        return (
            along > 0 &&
            along < lengthSquared &&
            Math.abs(edge.x * way.y - edge.y * way.x) <=
                ANGLE_EPSILON * lengthSquared
        )
    }

    /**
     * Splits a convex face from its first corner.
     * @param {number[]} indexes Face vertex indexes.
     * @returns {number[][]}
     */
    static #fan(indexes) {
        return indexes
            .slice(1, -1)
            .map((index, position) => [
                indexes[0],
                index,
                indexes[position + 2]
            ])
    }
}
