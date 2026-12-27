import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dBoardShapeFactory } from './PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dStaticMeshes } from './PcbScene3dStaticMeshes.mjs'

/**
 * Trim finished ink triangles in the board plane. A stroke can reach over
 * the edge even when every point of its center line is on the board.
 */
export class PcbScene3dInkClipper {
    #three
    #edges
    #faces
    #nearby = []

    /**
     * Use the same board pieces and routed openings as the solid. Drills
     * and exposed pads have their own cut in the ink factories.
     * @param {any} THREE Three.js namespace.
     * @param {object} board Aggregate board description.
     * @param {object} detail Board features, including edge drills.
     * @param {Function} normalizePoint Normalize detail coordinates.
     * @returns {PcbScene3dInkClipper | undefined}
     */
    static prepare(THREE, board, detail, normalizePoint) {
        if (!board || !THREE.ShapeUtils?.triangulateShape || !THREE.Box3) return
        const shapes = PcbScene3dBoardShapeFactory.boardContours(board)
            .filter(
                (part) =>
                    part.segments?.length ||
                    (part.widthMil > 0 && part.heightMil > 0)
            )
            .flatMap((part) =>
                PcbScene3dBoardShapeFactory.buildShapes(
                    THREE,
                    part,
                    detail,
                    normalizePoint,
                    { omitInnerCircles: true }
                )
            )
        const faces = [],
            edges = []
        for (const shape of shapes) {
            const rings = shape.extractPoints(
                PcbScene3dBoardShapeFactory.curveSegments
            )
            const triangles = THREE.ShapeUtils.triangulateShape(
                rings.shape,
                rings.holes
            )
            const points = [rings.shape, ...rings.holes].flat()
            for (const ring of [rings.shape, ...rings.holes]) {
                let last = ring.at(-1)
                for (const point of ring) {
                    edges.push({ bounds: this.#bounds(last, point, point) })
                    last = point
                }
            }
            for (const [i, j, k] of triangles) {
                const a = points[i],
                    b = points[j],
                    c = points[k]
                if (this.#side(a, b, c) > 0)
                    faces.push({ a, b, c, bounds: this.#bounds(a, b, c) })
            }
        }
        if (faces.length) return new this(THREE, edges, faces)
    }

    /** Index the board once for all batches on both sides. */
    constructor(THREE, edges, faces) {
        this.#three = THREE
        this.#edges = new PcbScene3dAabbIndex(edges)
        this.#faces = new PcbScene3dAabbIndex(faces)
    }

    /** Work before attachment, so camera presets never enter the transform. */
    apply(group) {
        if (!group.children.length) return
        group.updateMatrixWorld(true)
        const empty = new Set()
        group.traverse((mesh) => {
            if (!mesh.isMesh) return
            const data = mesh.userData
            let variants = data.scene3dViewCompensationGeometries
            if (
                !variants &&
                data.scene3dViewCompensation &&
                data.scene3dViewCompensationAxes?.y
            ) {
                // A single font plane normally turns by scale. Each orientation
                // needs its own cut about the insertion point, like a text sheet.
                const turned = mesh.geometry.clone().scale(1, -1, 1)
                turned.index.array.reverse()
                variants = data.scene3dViewCompensationGeometries = {
                    upright: mesh.geometry,
                    turned
                }
            }
            if (variants) {
                for (const name of ['upright', 'turned']) {
                    variants[name] = this.#clip(
                        variants[name],
                        mesh.matrixWorld
                    )
                }
                mesh.geometry = variants.upright
                if (variants.turned.attributes.position.count) return
            } else {
                mesh.geometry = this.#clip(mesh.geometry, mesh.matrixWorld)
            }
            if (!mesh.geometry.attributes.position.count) empty.add(mesh)
        })
        PcbScene3dStaticMeshes.removeEmptyGroups(group, empty)
    }

    /** A box clear of every boundary has the same coverage as its center. */
    #coverage(bounds) {
        const near = this.#nearby
        near.length = 0
        if (this.#edges.queryInto(bounds, near, { limit: 1 }).length) return 0
        const x = (bounds.minX + bounds.maxX) / 2
        const y = (bounds.minY + bounds.maxY) / 2
        const p = { x, y }
        // A center on a shared diagonal may round to opposite sides in
        // the adjacent faces. No actual board edge crosses this box.
        const side = PcbScene3dInkClipper.#side
        const tolerance = 1e-8
        for (const { a, b, c } of this.#faces.queryInto(
            { minX: x, maxX: x, minY: y, maxY: y },
            near
        )) {
            if (
                side(a, b, p) >= -tolerance &&
                side(b, c, p) >= -tolerance &&
                side(c, a, p) >= -tolerance
            )
                return 1
        }
        return -1
    }

    /** Keep interior batches and their indexed buffers intact. */
    #clip(geometry, matrix) {
        if (!geometry.boundingBox) geometry.computeBoundingBox()
        const { min, max } = geometry.boundingBox.clone().applyMatrix4(matrix)
        const coverage = this.#coverage({
            minX: min.x,
            maxX: max.x,
            minY: min.y,
            maxY: max.y
        })
        if (coverage > 0) return geometry
        const vertices = [],
            indices = []
        if (coverage === 0) {
            const position = geometry.attributes.position
            const index = geometry.index?.array
            const count = index?.length ?? position.count
            const point = new this.#three.Vector3()
            const points = Array.from(
                { length: position.count },
                (_, source) => {
                    const { x, y } = point
                        .fromBufferAttribute(position, source)
                        .applyMatrix4(matrix)
                    return { x, y, source }
                }
            )
            for (let i = 0; i + 2 < count; i += 3) {
                const a = points[index?.[i] ?? i]
                const b = points[index?.[i + 1] ?? i + 1]
                const c = points[index?.[i + 2] ?? i + 2]
                this.#triangle(a, b, c, vertices, indices)
            }
        }
        const result = new this.#three.BufferGeometry()
        for (const [name, attribute] of Object.entries(geometry.attributes)) {
            const { array, itemSize, normalized } = attribute
            const values = new array.constructor(vertices.length * itemSize)
            let out = 0
            for (const vertex of vertices) {
                for (let j = 0; j < itemSize; j++) {
                    values[out++] = PcbScene3dInkClipper.#value(
                        vertex,
                        array,
                        itemSize,
                        j
                    )
                }
            }
            result.setAttribute(
                name,
                new this.#three.BufferAttribute(values, itemSize, normalized)
            )
        }
        result.setIndex(indices)
        return result
    }

    /** Interpolate local coordinates, ink normals and texture coordinates alike. */
    static #value(vertex, array, stride, channel) {
        if (vertex.source !== undefined)
            return array[vertex.source * stride + channel]
        const { from, to, t } = vertex
        return (
            this.#value(from, array, stride, channel) * (1 - t) +
            this.#value(to, array, stride, channel) * t
        )
    }

    /** Clip only boundary triangles against nearby non-overlapping board faces. */
    #triangle(a, b, c, vertices, indices) {
        const bounds = PcbScene3dInkClipper.#bounds(a, b, c)
        const coverage = this.#coverage(bounds)
        if (coverage < 0) return
        if (coverage > 0) {
            PcbScene3dInkClipper.#append(a, b, c, vertices, indices)
            return
        }
        for (const face of this.#faces.query(bounds)) {
            let polygon = [a, b, c]
            polygon = PcbScene3dInkClipper.#inside(polygon, face.a, face.b)
            polygon = PcbScene3dInkClipper.#inside(polygon, face.b, face.c)
            polygon = PcbScene3dInkClipper.#inside(polygon, face.c, face.a)
            for (let i = 2; i < polygon.length; i++) {
                PcbScene3dInkClipper.#append(
                    polygon[0],
                    polygon[i - 1],
                    polygon[i],
                    vertices,
                    indices
                )
            }
        }
    }

    /** Keep the half-plane to the left of a counterclockwise face edge. */
    static #inside(polygon, a, b) {
        if (!polygon.length) return polygon
        const result = []
        let from = polygon.at(-1)
        let d = this.#side(a, b, from)
        for (const to of polygon) {
            const e = this.#side(a, b, to)
            if ((d < 0 && e > 0) || (d > 0 && e < 0)) {
                const t = d / (d - e)
                result.push({
                    x: from.x + t * (to.x - from.x),
                    y: from.y + t * (to.y - from.y),
                    from,
                    to,
                    t
                })
            }
            if (e >= 0) result.push(to)
            from = to
            d = e
        }
        return result
    }

    /** Compact the result so unused off-board points cannot enlarge its bounds. */
    static #append(a, b, c, vertices, indices) {
        if (!this.#side(a, b, c)) return
        for (const point of [a, b, c]) {
            point.id ??= vertices.push(point) - 1
            indices.push(point.id)
        }
    }

    /** Signed double area in board coordinates. */
    static #side(a, b, p) {
        return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
    }

    /** Bounds in the board plane, independent of ink height. */
    static #bounds(a, b, c) {
        return {
            minX: Math.min(a.x, b.x, c.x),
            maxX: Math.max(a.x, b.x, c.x),
            minY: Math.min(a.y, b.y, c.y),
            maxY: Math.max(a.y, b.y, c.y)
        }
    }
}
