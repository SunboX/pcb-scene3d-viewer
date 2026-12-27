import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyOpening } from './PcbAssemblyOpening.mjs'

/**
 * Resolves the outline of a widened line of straight pieces for exported
 * boards. The ends of the line are round, and so are its sharp bends.
 *
 * The outline runs along both sides of the pieces. It is only used where it
 * does not touch itself. A line that comes too close to itself is stated as
 * several areas that overlap each other at their round ends.
 *
 * @typedef {{ outer: number[][], holes: number[][][] }} Area Outline of an area and of its holes.
 * @typedef {{ x: number, y: number, length: number }} Piece Direction, one long, and length of a straight piece.
 * @typedef {{ isLeft: boolean, angle: number, cut: number, x: number, y: number }} Bend Bend between two pieces: its angle, how much of both pieces its inner side takes away, and the way from its point to the corner on the left side.
 * @typedef {{ corners: number[][], pieces: number[] }} Outline Corners, and the piece that the side after each of them belongs to.
 */
export class PcbAssemblyLineOutline {
    /** Sides of a round end. */
    static #CAP_SEGMENTS = 12
    /** Largest bend with a single corner, as wide as one side of a round end. */
    static #CORNER_BEND = Math.PI / PcbAssemblyLineOutline.#CAP_SEGMENTS
    /** Points and sides within this many mils touch each other. */
    static #NEAR = 0.001
    /** Rounding of an angle or of a direction. */
    static #ROUNDING = 1e-9
    /** Pieces of the first try to find the end of an area. */
    static #FIRST_PIECES = 16
    /** Most pieces of an area. Larger ones take long to be cut into triangles. */
    static #MAX_PIECES = 256

    /** @type {number[][]} */
    #points

    /** @type {number} */
    #radius

    /** @type {Piece[]} */
    #pieces

    /** @type {Bend[]} Bends by the piece that follows them. The first one closes the line. */
    #bends

    /**
     * Resolves the areas of a line.
     * @param {number[][]} points Points of the line. It is closed if its ends meet.
     * @param {number} radius Half of the width.
     * @returns {Area[]}
     */
    static resolve(points, radius) {
        const path = PcbAssemblyLineOutline.#withoutRepeats(points)
        const [first] = path
        const last = path.at(-1)
        if (path.length < 3) {
            return [
                {
                    outer: PcbAssemblyMeshUtils.capsulePoints(
                        ...first,
                        ...last,
                        radius
                    ),
                    holes: []
                }
            ]
        }

        const isClosed =
            path.length > 3 &&
            path.length <= PcbAssemblyLineOutline.#MAX_PIECES + 1 &&
            PcbAssemblyLineOutline.#areNear(first, last)
        const ring = isClosed
            ? PcbAssemblyLineOutline.#ring(path.slice(0, -1), radius)
            : null
        return ring
            ? [ring]
            : new PcbAssemblyLineOutline(path, radius).#openAreas()
    }

    /**
     * @param {number[][]} points Points, all of them apart from the one before.
     * @param {number} radius Half of the width.
     */
    constructor(points, radius) {
        this.#points = points
        this.#radius = radius
        this.#pieces = points.slice(1).map(([x, y], index) => {
            const wayX = x - points[index][0]
            const wayY = y - points[index][1]
            const length = Math.hypot(wayX, wayY)
            return { x: wayX / length, y: wayY / length, length }
        })
        this.#bends = this.#pieces.map((piece, index) =>
            PcbAssemblyLineOutline.#bendOf(
                this.#pieces.at(index - 1),
                piece,
                radius
            )
        )
    }

    /**
     * Resolves the area of a closed line.
     * @param {number[][]} corners Points without a repeated one.
     * @param {number} radius Half of the width.
     * @returns {Area | null} Null if the line comes too close to itself.
     */
    static #ring(corners, radius) {
        // The inner side is the left one then.
        const points = PcbAssemblyOpening.turned(corners, true)
        const line = new PcbAssemblyLineOutline([...points, points[0]], radius)
        const outer = line.#around(false)
        const inner = line.#around(true)
        const isFitting = line.#pieces.every((_, piece) =>
            line.#fits(
                piece,
                line.#bends[piece],
                line.#bends[(piece + 1) % line.#pieces.length]
            )
        )
        if (line.#isConvex()) {
            const hole = isFitting ? inner.corners : line.#shrunk()
            return { outer: outer.corners, holes: hole ? [hole] : [] }
        }

        const isRing =
            isFitting &&
            PcbAssemblyLineOutline.#firstTouch([outer, inner]) === Infinity &&
            line.#distanceTo(inner.corners[0]) >
                radius - PcbAssemblyLineOutline.#NEAR
        return isRing ? { outer: outer.corners, holes: [inner.corners] } : null
    }

    /**
     * Resolves the areas of an open line, each of them as long as possible.
     * @returns {Area[]}
     */
    #openAreas() {
        const areas = []
        for (let start = 0; start < this.#pieces.length; ) {
            const last = Math.min(
                start + PcbAssemblyLineOutline.#MAX_PIECES,
                this.#pieces.length
            )
            let end = start + 1
            for (
                let count = PcbAssemblyLineOutline.#FIRST_PIECES;
                end < last;
                count *= 2
            ) {
                const wanted = Math.min(start + count, last)
                const reached = this.#reachedEnd(start, wanted)
                end = Math.max(end, reached)
                if (reached < wanted) break
            }
            areas.push({
                outer: this.#outline(start, end).corners,
                holes: []
            })
            start = end
        }
        return areas
    }

    /**
     * Returns the end of the longest area from a point on that does not touch
     * itself.
     * @param {number} start First piece.
     * @param {number} wanted Piece behind the last one, if possible.
     * @returns {number} Piece behind the last one.
     */
    #reachedEnd(start, wanted) {
        let end = start + 1
        while (
            end < wanted &&
            this.#fits(
                end - 1,
                end - 1 > start ? this.#bends[end - 1] : null,
                this.#bends[end]
            ) &&
            this.#fits(end, this.#bends[end], null)
        ) {
            end += 1
        }

        while (end > start + 1) {
            const touch = PcbAssemblyLineOutline.#firstTouch([
                this.#outline(start, end)
            ])
            if (touch === Infinity) break
            end = Math.max(Math.min(touch, end - 1), start + 1)
        }
        return end
    }

    /**
     * Tells whether the inner sides of bends leave something of a piece.
     * @param {number} piece Piece.
     * @param {Bend | null} from Bend at its start.
     * @param {Bend | null} to Bend at its end.
     * @returns {boolean}
     */
    #fits(piece, from, to) {
        const cutOf = (bend, isLeft) => (bend?.isLeft === isLeft ? bend.cut : 0)
        const length = this.#pieces[piece].length - PcbAssemblyLineOutline.#NEAR
        return (
            cutOf(from, true) + cutOf(to, true) < length &&
            cutOf(from, false) + cutOf(to, false) < length
        )
    }

    /**
     * Follows an open line around: along its right side, around its end, back
     * along its left side, and around its start.
     * @param {number} start First piece.
     * @param {number} end Piece behind the last one.
     * @returns {Outline}
     */
    #outline(start, end) {
        const outline = { corners: [], pieces: [] }
        if (end - start === 1) {
            outline.corners = PcbAssemblyMeshUtils.capsulePoints(
                ...this.#points[start],
                ...this.#points[end],
                this.#radius
            )
            outline.pieces = outline.corners.map(() => start)
            return outline
        }

        const add = (corners, piece, lastPiece = piece) =>
            corners.forEach((corner, index) => {
                outline.corners.push(corner)
                outline.pieces.push(
                    index === corners.length - 1 ? lastPiece : piece
                )
            })
        const angleOf = (piece) =>
            Math.atan2(this.#pieces[piece].y, this.#pieces[piece].x)
        const half = Math.PI / 2

        add([this.#arc(start, angleOf(start) - half, 0, 0)[0]], start)
        for (let bend = start + 1; bend < end; bend += 1) {
            add(this.#cornersOf(bend, false), bend)
        }
        add(
            this.#arc(
                end,
                angleOf(end - 1) - half,
                Math.PI,
                PcbAssemblyLineOutline.#CAP_SEGMENTS
            ),
            end - 1
        )
        for (let bend = end - 1; bend > start; bend -= 1) {
            add(this.#cornersOf(bend, true).reverse(), bend, bend - 1)
        }
        add(
            this.#arc(
                start,
                angleOf(start) + half,
                Math.PI,
                PcbAssemblyLineOutline.#CAP_SEGMENTS
            ).slice(0, -1),
            start
        )
        return outline
    }

    /**
     * Follows one side of a closed line around.
     * @param {boolean} isLeft Whether it is the left side.
     * @returns {Outline}
     */
    #around(isLeft) {
        const outline = { corners: [], pieces: [] }
        for (let bend = 0; bend < this.#bends.length; bend += 1) {
            for (const corner of this.#cornersOf(bend, isLeft)) {
                outline.corners.push(corner)
                outline.pieces.push(bend)
            }
        }
        return outline
    }

    /**
     * Returns the corners of one side at a bend. The outer side of a sharp bend
     * is round.
     * @param {number} index Bend.
     * @param {boolean} isLeft Whether it is the left side.
     * @returns {number[][]}
     */
    #cornersOf(index, isLeft) {
        const bend = this.#bends[index]
        const size = Math.abs(bend.angle)
        const sign = isLeft ? 1 : -1
        if (
            bend.isLeft === isLeft ||
            size <=
                PcbAssemblyLineOutline.#CORNER_BEND +
                    PcbAssemblyLineOutline.#ROUNDING
        ) {
            const [x, y] = this.#points[index]
            return [[x + sign * bend.x, y + sign * bend.y]]
        }

        const { x, y } = this.#pieces.at(index - 1)
        return this.#arc(
            index,
            Math.atan2(sign * x, -sign * y),
            bend.angle,
            Math.ceil(
                size / PcbAssemblyLineOutline.#CORNER_BEND -
                    PcbAssemblyLineOutline.#ROUNDING
            )
        )
    }

    /**
     * Returns the corners of an arc around a point.
     * @param {number} index Point.
     * @param {number} from First angle.
     * @param {number} sweep Angle that it covers.
     * @param {number} segments Number of its sides.
     * @returns {number[][]}
     */
    #arc(index, from, sweep, segments) {
        const [x, y] = this.#points[index]
        return Array.from({ length: segments + 1 }, (_, step) => {
            const angle = from + (segments && (sweep * step) / segments)
            return [
                x + Math.cos(angle) * this.#radius,
                y + Math.sin(angle) * this.#radius
            ]
        })
    }

    /**
     * Tells whether a closed line bends to the left only and runs around once.
     * @returns {boolean}
     */
    #isConvex() {
        const rounding = PcbAssemblyLineOutline.#ROUNDING
        const turn = this.#bends.reduce((sum, { angle }) => sum + angle, 0)
        return (
            turn < Math.PI * 3 &&
            this.#bends.every(({ angle }) => angle > -rounding)
        )
    }

    /**
     * Returns the hole of a convex closed line whose inner side has fewer
     * corners than its path, because its round corners are tighter than half of
     * its width.
     * @returns {number[][] | null} Null if the line covers all inside of it.
     */
    #shrunk() {
        let rest = this.#points.slice(0, -1)
        for (const [index, { x, y }] of this.#pieces.entries()) {
            const [startX, startY] = this.#points[index]
            const depths = rest.map(
                (corner) =>
                    x * (corner[1] - startY) -
                    y * (corner[0] - startX) -
                    this.#radius
            )
            rest = rest.flatMap((corner, place) => {
                const next = (place + 1) % rest.length
                const isKept = depths[place] >= 0
                if (isKept === depths[next] >= 0) return isKept ? [corner] : []

                const share = depths[place] / (depths[place] - depths[next])
                const border = corner.map(
                    (value, axis) => value + (rest[next][axis] - value) * share
                )
                return isKept ? [corner, border] : [border]
            })
        }
        const hole = PcbAssemblyMeshUtils.cleanLoop(rest)
        return hole.length > 2 ? hole : null
    }

    /**
     * Returns the distance between a point and the middle of the line.
     * @param {number[]} point Point.
     * @returns {number}
     */
    #distanceTo(point) {
        return this.#pieces.reduce(
            (distance, _, piece) =>
                Math.min(
                    distance,
                    PcbAssemblyLineOutline.#distanceBetween(
                        point,
                        this.#points[piece],
                        this.#points[piece + 1]
                    )
                ),
            Infinity
        )
    }

    /**
     * Resolves the bend between two pieces.
     * @param {Piece} before Piece before it.
     * @param {Piece} after Piece after it.
     * @param {number} radius Half of the width.
     * @returns {Bend}
     */
    static #bendOf(before, after, radius) {
        const cross = before.x * after.y - before.y * after.x
        const dot = before.x * after.x + before.y * after.y
        // Zero for a line that goes back the way it came.
        const share = Math.max(1 + dot, 0)
        const isTurnedBack = share < PcbAssemblyLineOutline.#ROUNDING
        const size = isTurnedBack ? 0 : radius / share
        const angle = Math.atan2(cross, dot)
        return {
            isLeft: angle > 0,
            angle,
            cut: isTurnedBack ? Infinity : Math.abs(cross) * size,
            x: -(before.y + after.y) * size,
            y: (before.x + after.x) * size
        }
    }

    /**
     * Finds sides of closed outlines that touch each other apart from their
     * common corners.
     * @param {Outline[]} outlines Outlines.
     * @returns {number} First piece at which the line would have to end so that nothing touches, or infinity.
     */
    static #firstTouch(outlines) {
        const near = PcbAssemblyLineOutline.#NEAR
        const sides = outlines
            .flatMap(({ corners, pieces }) =>
                corners.map((from, index) => {
                    const next = (index + 1) % corners.length
                    const to = corners[next]
                    return {
                        from,
                        to,
                        piece: pieces[index],
                        minX: Math.min(from[0], to[0]),
                        maxX: Math.max(from[0], to[0]) + near,
                        minY: Math.min(from[1], to[1]),
                        maxY: Math.max(from[1], to[1]) + near
                    }
                })
            )
            .sort((first, second) => first.minX - second.minX)

        let found = Infinity
        for (let index = 0; index < sides.length; index += 1) {
            const side = sides[index]
            for (
                let place = index + 1;
                place < sides.length && sides[place].minX <= side.maxX;
                place += 1
            ) {
                const other = sides[place]
                const piece = Math.max(side.piece, other.piece)
                if (
                    piece < found &&
                    other.minY <= side.maxY &&
                    side.minY <= other.maxY &&
                    side.from !== other.to &&
                    side.to !== other.from &&
                    PcbAssemblyLineOutline.#doTouch(side, other)
                ) {
                    found = piece
                }
            }
        }
        return found
    }

    /**
     * Tells whether two sides cross or touch each other.
     * @param {{ from: number[], to: number[] }} first Side.
     * @param {{ from: number[], to: number[] }} second Side.
     * @returns {boolean}
     */
    static #doTouch(first, second) {
        const near = PcbAssemblyLineOutline.#NEAR
        const distance = PcbAssemblyLineOutline.#distanceBetween
        if (
            distance(first.from, second.from, second.to) < near ||
            distance(first.to, second.from, second.to) < near ||
            distance(second.from, first.from, first.to) < near ||
            distance(second.to, first.from, first.to) < near
        ) {
            return true
        }

        // The ends of sides that cross lie clearly on both sides of each other
        // here. Those of sides in one line do so by rounding only.
        const areOnBothSides = ({ from, to }, other) => {
            const wayX = to[0] - from[0]
            const wayY = to[1] - from[1]
            const border = near * Math.hypot(wayX, wayY)
            const [start, end] = [other.from, other.to].map(
                ([x, y]) => wayX * (y - from[1]) - wayY * (x - from[0])
            )
            return (
                Math.min(start, end) < -border && Math.max(start, end) > border
            )
        }
        return areOnBothSides(first, second) && areOnBothSides(second, first)
    }

    /**
     * Returns the distance between a point and a straight way.
     * @param {number[]} point Point.
     * @param {number[]} from Start of the way.
     * @param {number[]} to End of the way.
     * @returns {number}
     */
    static #distanceBetween([x, y], [fromX, fromY], [toX, toY]) {
        const wayX = toX - fromX
        const wayY = toY - fromY
        const share =
            ((x - fromX) * wayX + (y - fromY) * wayY) /
            (wayX * wayX + wayY * wayY || 1)
        const place = Math.min(Math.max(share, 0), 1)
        return Math.hypot(x - fromX - wayX * place, y - fromY - wayY * place)
    }

    /**
     * Tells whether two points are the same apart from rounding.
     * @param {number[]} first Point.
     * @param {number[]} second Point.
     * @returns {boolean}
     */
    static #areNear(first, second) {
        const near = PcbAssemblyLineOutline.#NEAR
        return (
            Math.abs(first[0] - second[0]) < near &&
            Math.abs(first[1] - second[1]) < near
        )
    }

    /**
     * Leaves out points that lie where the last one before them does.
     * @param {number[][]} points Points.
     * @returns {number[][]}
     */
    static #withoutRepeats(points) {
        const path = [points[0]]
        for (const point of points) {
            if (!PcbAssemblyLineOutline.#areNear(point, path.at(-1))) {
                path.push(point)
            }
        }
        return path
    }
}
