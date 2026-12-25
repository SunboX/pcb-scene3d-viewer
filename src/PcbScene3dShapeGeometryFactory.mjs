// SPDX-FileCopyrightText: 2010-2026 three.js authors
// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: AGPL-3.0-or-later AND MIT

import { PcbScene3dPolygonTriangulator } from './PcbScene3dPolygonTriangulator.mjs'

/**
 * Builds flat and extruded shapes with the same buffers as three.js. Shapes
 * with many holes, such as a board with all its drills, are built here,
 * because three.js needs seconds to connect their holes with the outline.
 *
 * Only the triangles of holes that reach outside of the outline can differ, see
 * `PcbScene3dPolygonTriangulator`. The order of the vertices and the way points
 * are merged come from three.js, MIT License, see NOTICE.md.
 */
export class PcbScene3dShapeGeometryFactory {
    static #MIN_HOLES = 16
    static #OVERLAP_TOLERANCE_SQUARED = 1e-10 * 1e-10

    /**
     * Builds extruded shapes without bevels.
     * @param {any} THREE Three.js namespace.
     * @param {any} shapes Shape with holes, or a list of them.
     * @param {{ depth: number, bevelEnabled: false, curveSegments: number }} options Options as for `ExtrudeGeometry`.
     * @returns {any}
     */
    static extrude(THREE, shapes, options) {
        return PcbScene3dShapeGeometryFactory.#join(
            THREE,
            [shapes]
                .flat()
                .map((shape) =>
                    PcbScene3dShapeGeometryFactory.#extrudeShape(
                        THREE,
                        shape,
                        options
                    )
                )
        )
    }

    /**
     * Builds flat shapes.
     * @param {any} THREE Three.js namespace.
     * @param {any} shapes Shape with holes, or a list of them.
     * @param {number} [curveSegments] Number of segments per curve.
     * @returns {any}
     */
    static flat(THREE, shapes, curveSegments = 12) {
        return PcbScene3dShapeGeometryFactory.#join(
            THREE,
            [shapes]
                .flat()
                .map((shape) =>
                    PcbScene3dShapeGeometryFactory.#flatShape(
                        THREE,
                        shape,
                        curveSegments
                    )
                )
        )
    }

    /**
     * Joins the geometries of several shapes.
     * @param {any} THREE Three.js namespace.
     * @param {any[]} geometries Geometries of the same kind.
     * @returns {any} A single geometry stays as it is.
     */
    static #join(THREE, geometries) {
        const [first] = geometries
        if (geometries.length === 1) return first

        const geometry = new THREE.BufferGeometry()
        geometry.type = first.type
        geometry.parameters = {
            ...first.parameters,
            shapes: geometries.map(({ parameters }) => parameters.shapes)
        }
        for (const name of Object.keys(first.attributes)) {
            geometry.setAttribute(
                name,
                new THREE.Float32BufferAttribute(
                    geometries.flatMap(({ attributes }) => [
                        ...attributes[name].array
                    ]),
                    first.attributes[name].itemSize
                )
            )
        }

        const indexes = []
        let vertices = 0
        let start = 0
        for (const { attributes, groups, index } of geometries) {
            const { count } = attributes.position
            for (const position of index?.array || []) {
                indexes.push(vertices + position)
            }
            for (const group of groups) {
                geometry.addGroup(
                    start + group.start,
                    group.count,
                    group.materialIndex
                )
            }
            vertices += count
            start += index ? index.count : count
        }
        if (first.index) geometry.setIndex(indexes)
        return geometry
    }

    /**
     * Builds one extruded shape.
     * @param {any} THREE Three.js namespace.
     * @param {any} shape Shape with holes.
     * @param {{ depth: number, bevelEnabled: false, curveSegments: number }} options Options as for `ExtrudeGeometry`.
     * @returns {any}
     */
    static #extrudeShape(THREE, shape, options) {
        if (!PcbScene3dShapeGeometryFactory.#hasManyHoles(shape)) {
            return new THREE.ExtrudeGeometry(shape, options)
        }

        const { shape: outline, holes } = shape.extractPoints(
            options.curveSegments
        )
        if (!THREE.ShapeUtils.isClockWise(outline)) {
            outline.reverse()
            PcbScene3dShapeGeometryFactory.#turnHoles(THREE, holes)
        }
        const rings = [outline, ...holes]
        rings.forEach((ring) =>
            PcbScene3dShapeGeometryFactory.#mergeOverlappingPoints(ring)
        )

        const { coordinates, triangles } =
            PcbScene3dShapeGeometryFactory.#triangulate(rings)
        const faceVertices = triangles.length * 2
        const wallVertices = coordinates.length * 3
        const target = {
            positions: new Float32Array((faceVertices + wallVertices) * 3),
            uvs: new Float32Array((faceVertices + wallVertices) * 2),
            count: 0
        }
        PcbScene3dShapeGeometryFactory.#addFaces(
            target,
            coordinates,
            triangles,
            options.depth
        )
        rings.forEach((ring) =>
            PcbScene3dShapeGeometryFactory.#addWalls(
                target,
                ring,
                options.depth
            )
        )

        const geometry = PcbScene3dShapeGeometryFactory.#createGeometry(
            THREE,
            'ExtrudeGeometry',
            { shapes: shape, options },
            target
        )
        geometry.addGroup(0, faceVertices, 0)
        geometry.addGroup(faceVertices, wallVertices, 1)
        geometry.computeVertexNormals()
        return geometry
    }

    /**
     * Builds one flat shape.
     * @param {any} THREE Three.js namespace.
     * @param {any} shape Shape with holes.
     * @param {number} curveSegments Number of segments per curve.
     * @returns {any}
     */
    static #flatShape(THREE, shape, curveSegments) {
        if (!PcbScene3dShapeGeometryFactory.#hasManyHoles(shape)) {
            return new THREE.ShapeGeometry(shape, curveSegments)
        }

        const { shape: outline, holes } = shape.extractPoints(curveSegments)
        if (!THREE.ShapeUtils.isClockWise(outline)) outline.reverse()
        PcbScene3dShapeGeometryFactory.#turnHoles(THREE, holes)
        const rings = [outline, ...holes]
        rings.forEach((ring) =>
            PcbScene3dShapeGeometryFactory.#dropRepeatedEnd(ring)
        )

        const { coordinates, triangles } =
            PcbScene3dShapeGeometryFactory.#triangulate(rings)
        const count = coordinates.length / 2
        const positions = new Float32Array(count * 3)
        const normals = new Float32Array(count * 3)
        for (let index = 0; index < count; index += 1) {
            positions[index * 3] = coordinates[index * 2]
            positions[index * 3 + 1] = coordinates[index * 2 + 1]
            normals[index * 3 + 2] = 1
        }

        const geometry = PcbScene3dShapeGeometryFactory.#createGeometry(
            THREE,
            'ShapeGeometry',
            { shapes: shape, curveSegments },
            { positions, uvs: new Float32Array(coordinates) }
        )
        geometry.setAttribute(
            'normal',
            new THREE.Float32BufferAttribute(normals, 3)
        )
        geometry.setIndex(triangles)
        return geometry
    }

    /**
     * Tells whether a shape has so many holes that three.js gets slow.
     * @param {{ holes?: any[] }} shape Shape.
     * @returns {boolean}
     */
    static #hasManyHoles(shape) {
        return shape?.holes?.length >= PcbScene3dShapeGeometryFactory.#MIN_HOLES
    }

    /**
     * Turns all holes against the direction of the outline.
     * @param {any} THREE Three.js namespace.
     * @param {any[][]} holes Points of the holes.
     * @returns {void}
     */
    static #turnHoles(THREE, holes) {
        for (const hole of holes) {
            if (THREE.ShapeUtils.isClockWise(hole)) hole.reverse()
        }
    }

    /**
     * Triangulates an outline with holes.
     * @param {{ x: number, y: number }[][]} rings Outline, followed by the holes.
     * @returns {{ coordinates: number[], triangles: number[] }}
     */
    static #triangulate(rings) {
        const coordinates = []
        const starts = []
        for (const ring of rings) {
            starts.push(coordinates.length / 2)
            for (const point of ring) coordinates.push(point.x, point.y)
        }
        return {
            coordinates,
            triangles: PcbScene3dPolygonTriangulator.triangulate(
                coordinates,
                starts.slice(1)
            )
        }
    }

    /**
     * Creates a geometry of finished buffers.
     * @param {any} THREE Three.js namespace.
     * @param {string} type Type name of the same geometry in three.js.
     * @param {object} parameters Parameters of the same geometry in three.js.
     * @param {{ positions: Float32Array, uvs: Float32Array }} buffers Vertex buffers.
     * @returns {any}
     */
    static #createGeometry(THREE, type, parameters, buffers) {
        const geometry = new THREE.BufferGeometry()
        geometry.type = type
        geometry.parameters = parameters
        geometry.setAttribute(
            'position',
            new THREE.BufferAttribute(buffers.positions, 3)
        )
        geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2))
        return geometry
    }

    /**
     * Adds the bottom and the top face.
     * @param {{ positions: Float32Array, uvs: Float32Array, count: number }} target Vertex buffers.
     * @param {number[]} coordinates Flat coordinates.
     * @param {number[]} triangles Point indices.
     * @param {number} depth Depth of the solid.
     * @returns {void}
     */
    static #addFaces(target, coordinates, triangles, depth) {
        for (let face = 0; face < triangles.length; face += 3) {
            for (let corner = 2; corner >= 0; corner -= 1) {
                const point = triangles[face + corner] * 2
                PcbScene3dShapeGeometryFactory.#addVertex(
                    target,
                    coordinates[point],
                    coordinates[point + 1],
                    0
                )
            }
        }
        for (const index of triangles) {
            PcbScene3dShapeGeometryFactory.#addVertex(
                target,
                coordinates[index * 2],
                coordinates[index * 2 + 1],
                depth
            )
        }
    }

    /**
     * Adds the walls along one ring.
     * @param {{ positions: Float32Array, uvs: Float32Array, count: number }} target Vertex buffers.
     * @param {{ x: number, y: number }[]} ring Points of the ring.
     * @param {number} depth Depth of the solid.
     * @returns {void}
     */
    static #addWalls(target, ring, depth) {
        for (let index = ring.length - 1; index >= 0; index -= 1) {
            const a = ring[index]
            const b = ring[(index || ring.length) - 1]
            // The picture runs along the axis on which the wall is longer.
            const alongX = Math.abs(a.y - b.y) < Math.abs(a.x - b.x)
            const u = alongX ? a.x : a.y
            const v = alongX ? b.x : b.y
            const add = PcbScene3dShapeGeometryFactory.#addVertex

            add(target, a.x, a.y, 0, u, 1)
            add(target, b.x, b.y, 0, v, 1)
            add(target, a.x, a.y, depth, u, 1 - depth)
            add(target, b.x, b.y, 0, v, 1)
            add(target, b.x, b.y, depth, v, 1 - depth)
            add(target, a.x, a.y, depth, u, 1 - depth)
        }
    }

    /**
     * Adds one vertex.
     * @param {{ positions: Float32Array, uvs: Float32Array, count: number }} target Vertex buffers.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {number} z Z coordinate.
     * @param {number} [u] Horizontal picture coordinate.
     * @param {number} [v] Vertical picture coordinate.
     * @returns {void}
     */
    static #addVertex(target, x, y, z, u = x, v = y) {
        const { positions, uvs, count } = target
        positions[count * 3] = x
        positions[count * 3 + 1] = y
        positions[count * 3 + 2] = z
        uvs[count * 2] = u
        uvs[count * 2 + 1] = v
        target.count += 1
    }

    /**
     * Drops the last point of a ring if it repeats the first one.
     * @param {{ x: number, y: number }[]} ring Points of the ring.
     * @returns {void}
     */
    static #dropRepeatedEnd(ring) {
        const first = ring[0]
        const last = ring[ring.length - 1]
        if (ring.length > 2 && first.x === last.x && first.y === last.y) {
            ring.pop()
        }
    }

    /**
     * Drops each point that lies on the one before it, apart from rounding.
     * @param {{ x: number, y: number }[]} points Points of the ring.
     * @returns {void}
     */
    static #mergeOverlappingPoints(points) {
        let previous = points[0]
        for (let index = 1; index <= points.length; index += 1) {
            const current = points[index % points.length]
            const dx = current.x - previous.x
            const dy = current.y - previous.y
            const scale = Math.max(
                Math.abs(current.x),
                Math.abs(current.y),
                Math.abs(previous.x),
                Math.abs(previous.y)
            )
            if (
                dx * dx + dy * dy <=
                PcbScene3dShapeGeometryFactory.#OVERLAP_TOLERANCE_SQUARED *
                    scale *
                    scale
            ) {
                points.splice(index % points.length, 1)
                index -= 1
                continue
            }
            previous = current
        }
    }
}
