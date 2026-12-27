import { PcbAssemblyPolygonTriangulator } from './PcbAssemblyPolygonTriangulator.mjs'

/**
 * Joins the faces of a solid that lie side by side in one plane, such as the
 * triangles between the holes of a board. The solid then has one flat face with
 * inner edges there, as CAD programs draw it.
 */
export class PcbAssemblyFlatFaces {
    /** Distance that corners may have from the plane of their face. */
    static #TOLERANCE = 1e-6

    /** Least cosine of the angle between faces that look the same way. */
    static #SAME_WAY = 0.999

    /** @type {number[][]} */
    #faces

    /** @type {number[][]} */
    #points

    /** @type {number[][]} Normal of each face, zeros for faces without a size. */
    #normals

    /** @type {Map<number, number[]>} Faces at each directed edge. */
    #edges = new Map()

    /** @type {number[]} Group of each face, or -1. */
    #groups

    /**
     * Joins the faces of one solid.
     * @param {number[][]} faces Corners of the faces. Corners in the same place have the same index.
     * @param {number[][]} points Places of the corners.
     * @returns {number[][][]} Rings of corners per face: the outline, then the edges of holes.
     */
    static join(faces, points) {
        const flat = new PcbAssemblyFlatFaces(
            PcbAssemblyFlatFaces.#withoutPairs(faces),
            points
        )
        return flat.#joined()
    }

    /**
     * @param {number[][]} faces Corners of the faces.
     * @param {number[][]} points Places of the corners.
     */
    constructor(faces, points) {
        this.#faces = faces
        this.#points = points
        this.#groups = faces.map(() => -1)
        this.#normals = faces.map((face) =>
            PcbAssemblyPolygonTriangulator.normal(
                face.map((corner) => points[corner])
            )
        )
        for (const [index, face] of faces.entries()) {
            for (const [from, to] of PcbAssemblyFlatFaces.#sidesOf(face)) {
                const key = this.#key(from, to)
                const known = this.#edges.get(key)
                if (known) known.push(index)
                else this.#edges.set(key, [index])
            }
        }
    }

    /**
     * Leaves out faces that lie back to back, such as both walls of a slit
     * without a width. There is nothing between them.
     * @param {number[][]} faces Corners of the faces.
     * @returns {number[][]}
     */
    static #withoutPairs(faces) {
        const known = new Map()
        const left = new Set()
        for (const [index, face] of faces.entries()) {
            const lowest = face.indexOf(Math.min(...face))
            const ring = [...face.slice(lowest), ...face.slice(0, lowest)]
            const back = known.get([ring[0], ...ring.slice(1).reverse()].join())
            if (back?.length) {
                left.add(index).add(back.pop())
                continue
            }

            const key = ring.join()
            known.set(key, [...(known.get(key) || []), index])
        }
        return left.size ? faces.filter((_, index) => !left.has(index)) : faces
    }

    /**
     * Returns the sides of a ring from corner to corner.
     * @param {number[]} ring Corners.
     * @returns {number[][]}
     */
    static #sidesOf(ring) {
        return ring.map((from, index) => [
            from,
            ring[(index + 1) % ring.length]
        ])
    }

    /**
     * Joins all faces.
     * @returns {number[][][]}
     */
    #joined() {
        return this.#faces.flatMap((_, index) => {
            if (this.#groups[index] >= 0) return []

            const group = this.#groupAt(index)
            const rings = this.#ringsOf(group, index)
            return rings
                ? [rings]
                : group.map((member) => [this.#faces[member]])
        })
    }

    /**
     * Collects the faces around a face that lie in its plane.
     * @param {number} first Index of the face.
     * @returns {number[]} Indexes of the faces, whose group has the index of the first.
     */
    #groupAt(first) {
        const group = [first]
        this.#groups[first] = first
        if (!this.#hasSize(first)) return group

        for (const member of group) {
            for (const [from, to] of PcbAssemblyFlatFaces.#sidesOf(
                this.#faces[member]
            )) {
                for (const other of this.#edges.get(this.#key(to, from)) ||
                    []) {
                    if (this.#groups[other] >= 0) continue
                    if (!this.#liesIn(other, first)) continue
                    this.#groups[other] = first
                    group.push(other)
                }
            }
        }
        return group
    }

    /**
     * Tells whether a face has a size and therefore a plane.
     * @param {number} index Index of the face.
     * @returns {boolean}
     */
    #hasSize(index) {
        return this.#normals[index].some((value) => value !== 0)
    }

    /**
     * Tells whether a face lies in the plane of another and looks the same way.
     * @param {number} index Index of the face.
     * @param {number} first Index of the other face.
     * @returns {boolean}
     */
    #liesIn(index, first) {
        const normal = this.#normals[first]
        const origin = this.#points[this.#faces[first][0]]
        const along = (vector) =>
            vector[0] * normal[0] +
            vector[1] * normal[1] +
            vector[2] * normal[2]
        const height = along(origin)
        return (
            (!this.#hasSize(index) ||
                along(this.#normals[index]) > PcbAssemblyFlatFaces.#SAME_WAY) &&
            this.#faces[index].every(
                (corner) =>
                    Math.abs(along(this.#points[corner]) - height) <=
                    PcbAssemblyFlatFaces.#TOLERANCE
            )
        )
    }

    /**
     * Finds the rings around a group of faces.
     * @param {number[]} group Indexes of the faces.
     * @param {number} first Index of the face whose plane they lie in.
     * @returns {number[][] | null} Null if the group is not one face with holes.
     */
    #ringsOf(group, first) {
        const next = new Map()
        for (const member of group) {
            for (const [from, to] of PcbAssemblyFlatFaces.#sidesOf(
                this.#faces[member]
            )) {
                const others = this.#edges.get(this.#key(to, from)) || []
                if (others.some((other) => this.#groups[other] === first)) {
                    continue
                }
                // Rings that touch each other in a corner are not told apart.
                if (next.has(from)) return null
                next.set(from, to)
            }
        }

        const rings = []
        for (const start of next.keys()) {
            const ring = []
            let corner = start
            while (next.has(corner)) {
                ring.push(corner)
                const to = next.get(corner)
                next.delete(corner)
                corner = to
            }
            if (corner !== start || ring.length < 3) return null
            rings.push(ring)
        }
        return this.#sorted(rings, first)
    }

    /**
     * Puts the outline before the holes, which run the other way round.
     * @param {number[][]} rings Rings of corners.
     * @param {number} first Index of the face whose plane they lie in.
     * @returns {number[][] | null} Null unless there is one outline.
     */
    #sorted(rings, first) {
        const normal = this.#normals[first]
        const isOutline = (ring) => {
            const own = PcbAssemblyPolygonTriangulator.normal(
                ring.map((corner) => this.#points[corner])
            )
            return (
                own.reduce(
                    (sum, value, axis) => sum + value * normal[axis],
                    0
                ) > 0
            )
        }
        const outlines = rings.filter(isOutline)
        return outlines.length === 1
            ? [outlines[0], ...rings.filter((ring) => ring !== outlines[0])]
            : null
    }

    /**
     * Returns the key of a directed edge.
     * @param {number} from First corner.
     * @param {number} to Second corner.
     * @returns {number}
     */
    #key(from, to) {
        return from * this.#points.length + to
    }
}
