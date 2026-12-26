import { PcbScene3dArcUtils } from './PcbScene3dArcUtils.mjs'
import { PcbScene3dStrokeJoints } from './PcbScene3dStrokeJoints.mjs'
import { PcbScene3dStrokeSampler } from './PcbScene3dStrokeSampler.mjs'
import { PcbScene3dTriangleBuffer } from './PcbScene3dTriangleBuffer.mjs'

/**
 * Builds the triangles of widened tracks, arcs, and text lines, either flat or
 * with walls. Walls run along the outline only, not between the triangles, and
 * round ends that lie inside of other strokes are left out.
 */
export class PcbScene3dStrokeBuilder {
    static #FULL_CIRCLE_EPSILON = 0.001
    static #MIN_LENGTH = 0.001
    static #MIN_RADIUS = 0.8
    static #DEFAULT_WIDTH = 1
    /** Coordinates that are cut at once. */
    static #PORTION_LENGTH = 9 * 2400

    #strokes = []
    #triangles = new PcbScene3dTriangleBuffer()
    #topZ
    #bottomZ
    #hasLowerSide
    #minWidth
    #joints
    #cutter
    #profile

    /**
     * Creates a builder without any strokes.
     * @param {object} options Options.
     * @param {typeof import('./PcbScene3dInkProfile.mjs').PcbScene3dInkProfile} [options.profile] Optional printed stroke profile.
     * @param {number} options.topZ Height of the upper side.
     * @param {number | null} [options.bottomZ] Lower end of the walls, or null for flat strokes.
     * @param {boolean} [options.hasLowerSide] Whether strokes with walls get a lower side as well.
     * @param {number} [options.minWidth] Smallest width.
     * @param {PcbScene3dStrokeJoints} [options.joints] Common joints of several builders. All of them get their strokes before the first one builds.
     * @param {import('./PcbScene3dPrismCutter.mjs').PcbScene3dPrismCutter} [options.cutter] Cutter that the triangles go through afterwards. Round ends of tracks and arcs that it takes away as a whole, mostly in pads and drills, are not built.
     */
    constructor({
        topZ,
        profile,
        bottomZ = null,
        hasLowerSide = true,
        minWidth = PcbScene3dStrokeBuilder.#DEFAULT_WIDTH,
        joints = new PcbScene3dStrokeJoints(),
        cutter = null
    }) {
        this.#topZ = topZ
        this.#profile = profile
        this.#bottomZ = bottomZ
        this.#hasLowerSide = hasLowerSide && bottomZ !== null
        this.#minWidth = minWidth
        this.#joints = joints
        this.#cutter = cutter
    }

    /**
     * Adds a track.
     * @param {{ x: number, y: number }} start Start point.
     * @param {{ x: number, y: number }} end End point.
     * @param {number} width Width.
     * @param {{ capStartRound?: boolean, capEndRound?: boolean, capStartSideWall?: boolean, capEndSideWall?: boolean }} [caps] Ends that get no cap or no wall.
     * @returns {void}
     */
    addTrack(start, end, width, caps = {}) {
        const radius = this.#width(width) / 2
        const dx = end.x - start.x
        const dy = end.y - start.y
        const length = Math.hypot(dx, dy)
        if (length <= PcbScene3dStrokeBuilder.#MIN_LENGTH) {
            this.#strokes.push({ center: start, radius })
            return
        }

        const x = dx / length
        const y = dy / length
        const isStartRound = caps?.capStartRound !== false
        const isEndRound = caps?.capEndRound !== false
        this.#strokes.push({
            start,
            end,
            radius,
            x,
            y,
            hasStartWall: caps?.capStartSideWall !== false,
            hasEndWall: caps?.capEndSideWall !== false,
            startJoint: this.#joints.add(
                start,
                x,
                y,
                radius,
                length,
                isStartRound
            ),
            endJoint: this.#joints.add(end, -x, -y, radius, length, isEndRound)
        })
    }

    /**
     * Adds an arc.
     * @param {{ x: number, y: number }} center Center.
     * @param {{ radius?: number, width?: number, startAngle?: number, endAngle?: number, sweepAngle?: number }} arc Arc.
     * @param {boolean} mirrorY Whether the arc runs mirrored.
     * @param {number} [fullCircleEpsilon] Angle in degrees by which an arc may miss a full circle, or have no sweep at all, to become one.
     * @returns {void}
     */
    addArc(
        center,
        arc,
        mirrorY,
        fullCircleEpsilon = PcbScene3dStrokeBuilder.#FULL_CIRCLE_EPSILON
    ) {
        const halfWidth = this.#width(arc?.width) / 2
        const radius = Math.max(
            Number(arc?.radius || 0),
            halfWidth,
            PcbScene3dStrokeBuilder.#MIN_RADIUS
        )
        const start = (Number(arc?.startAngle || 0) * Math.PI) / 180
        const degrees = PcbScene3dArcUtils.resolveArcSweepDelta(arc)
        const isCircle =
            Math.abs(degrees) <= fullCircleEpsilon ||
            Math.abs(degrees) >= 360 - fullCircleEpsilon
        const sweep = isCircle ? Math.PI * 2 : (degrees * Math.PI) / 180
        const directionY = mirrorY ? -1 : 1
        const ends = []
        if (!isCircle) {
            const direction = sweep < 0 ? -1 : 1
            const reach =
                radius * Math.sin(Math.min(Math.abs(sweep), Math.PI / 2))
            for (const [angle, inward] of [
                [start, direction],
                [start + sweep, -direction]
            ]) {
                const point = {
                    x: center.x + Math.cos(angle) * radius,
                    y: center.y + Math.sin(angle) * radius * directionY
                }
                const x = -Math.sin(angle) * inward
                const y = Math.cos(angle) * directionY * inward
                ends.push({
                    point,
                    x: -x,
                    y: -y,
                    joint: this.#joints.add(point, x, y, halfWidth, reach)
                })
            }
        }
        this.#strokes.push({
            center,
            radius: halfWidth,
            ends,
            innerRadius: Math.max(radius - halfWidth, 0),
            outerRadius: radius + halfWidth,
            angle: start,
            sweep,
            directionY
        })
    }

    /**
     * Adds a line of any number of points, for example a stroke of a letter.
     * @param {{ x: number, y: number }[]} points Points.
     * @param {number} width Width.
     * @returns {void}
     */
    addLine(points, width) {
        if (points.length < 2) return

        const path = [points[0]]
        for (const point of points) {
            const previous = path[path.length - 1]
            if (
                Math.hypot(point.x - previous.x, point.y - previous.y) >
                PcbScene3dStrokeBuilder.#MIN_LENGTH
            ) {
                path.push(point)
            }
        }
        const radius = this.#width(width) / 2
        this.#strokes.push(
            path.length > 1 ? { path, radius } : { center: path[0], radius }
        )
    }

    /**
     * Builds the triangles of all strokes.
     * @returns {Float32Array} Coordinates, nine per triangle.
     */
    build() {
        for (const stroke of this.#strokes) this.#buildStroke(stroke)
        this.#strokes = []
        return this.#triangles.values
    }

    /**
     * Builds the triangles of all strokes and cuts them, a few at a time.
     * Cutting takes most of the time, so whoever follows the strokes sees how
     * much of the work is over.
     * @param {(strokes: object[]) => Iterable<object>} [follow] Passes the strokes on one by one.
     * @returns {Float32Array} Coordinates that remain, nine per triangle.
     */
    buildCut(follow = (strokes) => strokes) {
        if (!this.#cutter) {
            this.#strokes = follow(this.#strokes)
            return this.build()
        }

        const remaining = new PcbScene3dTriangleBuffer()
        const cut = () => {
            remaining.append(this.#cutter.remaining(this.#triangles.values))
            this.#triangles.clear()
        }
        for (const stroke of follow(this.#strokes)) {
            this.#buildStroke(stroke)
            if (
                this.#triangles.length >=
                PcbScene3dStrokeBuilder.#PORTION_LENGTH
            ) {
                cut()
            }
        }
        cut()
        this.#strokes = []
        return remaining.values
    }

    /**
     * Builds the triangles of one stroke.
     * @param {object} stroke Stroke.
     * @returns {void}
     */
    #buildStroke(stroke) {
        if (stroke.path) this.#buildLine(stroke)
        else if (stroke.ends) this.#buildArc(stroke)
        else if (stroke.startJoint) this.#buildTrack(stroke)
        else this.#buildDisc(stroke)
    }

    /**
     * Resolves a valid width.
     * @param {unknown} width Width.
     * @returns {number}
     */
    #width(width) {
        return Math.max(
            Number(width) || PcbScene3dStrokeBuilder.#DEFAULT_WIDTH,
            Number(this.#minWidth) || PcbScene3dStrokeBuilder.#DEFAULT_WIDTH
        )
    }

    /**
     * Builds a track with those parts of its round ends that can be seen.
     * @param {object} stroke Track.
     * @returns {void}
     */
    #buildTrack(stroke) {
        const { start, end, radius, x, y } = stroke
        this.#addStraight(start, end, x, y, radius)
        this.#addCap(
            start,
            radius,
            -x,
            -y,
            this.#opening(start, radius, stroke.startJoint),
            stroke.hasStartWall
        )
        this.#addCap(
            end,
            radius,
            x,
            y,
            this.#opening(end, radius, stroke.endJoint),
            stroke.hasEndWall
        )
    }

    /**
     * Builds an arc with those parts of its round ends that can be seen.
     * @param {object} stroke Arc.
     * @returns {void}
     */
    #buildArc(stroke) {
        this.#addBand(stroke)
        for (const { point, x, y, joint } of stroke.ends) {
            this.#addCap(
                point,
                stroke.radius,
                x,
                y,
                this.#opening(point, stroke.radius, joint)
            )
        }
    }

    /**
     * Resolves which part of a round end is needed.
     * @param {{ x: number, y: number }} point End point.
     * @param {number} radius Half of the width.
     * @param {object} joint End as the joints know it.
     * @returns {{ from: number, to: number } | null} Null when nothing of it can be seen.
     */
    #opening(point, radius, joint) {
        const opening = this.#joints.opening(joint)
        return opening && this.#cutter?.takesCircle(point.x, point.y, radius)
            ? null
            : opening
    }

    /**
     * Builds a line with wedges between its pieces and round ends.
     * @param {{ path: { x: number, y: number }[], radius: number }} stroke Line.
     * @returns {void}
     */
    #buildLine({ path, radius }) {
        let previousX = 0
        let previousY = 0
        for (let index = 1; index < path.length; index += 1) {
            const start = path[index - 1]
            const end = path[index]
            const length = Math.hypot(end.x - start.x, end.y - start.y)
            const x = (end.x - start.x) / length
            const y = (end.y - start.y) / length
            this.#addStraight(start, end, x, y, radius)
            if (index === 1) {
                this.#addCap(
                    start,
                    radius,
                    -x,
                    -y,
                    PcbScene3dStrokeSampler.HALF_CIRCLE
                )
            } else {
                this.#addCap(
                    start,
                    radius,
                    previousX,
                    previousY,
                    PcbScene3dStrokeJoints.bend(previousX, previousY, x, y)
                )
            }
            previousX = x
            previousY = y
        }
        this.#addCap(
            path[path.length - 1],
            radius,
            previousX,
            previousY,
            PcbScene3dStrokeSampler.HALF_CIRCLE
        )
    }

    /**
     * Builds the dot of a stroke without any length.
     * @param {{ center: { x: number, y: number }, radius: number }} stroke Dot.
     * @returns {void}
     */
    #buildDisc({ center, radius }) {
        this.#addBand({
            center,
            innerRadius: 0,
            outerRadius: radius,
            angle: 0,
            sweep: Math.PI * 2,
            directionY: 1
        })
    }

    /**
     * Adds the straight part of a stroke.
     * @param {{ x: number, y: number }} start Start point.
     * @param {{ x: number, y: number }} end End point.
     * @param {number} x X coordinate of the direction, one long.
     * @param {number} y Y coordinate of the direction, one long.
     * @param {number} radius Half of the width.
     * @returns {void}
     */
    #addStraight(start, end, x, y, radius) {
        const normalX = -y * radius
        const normalY = x * radius
        if (this.#profile) {
            this.#profile.straight(
                this.#triangles,
                this.#topZ,
                start,
                end,
                normalX,
                normalY,
                radius
            )
            return
        }
        const ax = start.x + normalX
        const ay = start.y + normalY
        const bx = end.x + normalX
        const by = end.y + normalY
        const cx = end.x - normalX
        const cy = end.y - normalY
        const dx = start.x - normalX
        const dy = start.y - normalY
        this.#addFace(ax, ay, bx, by, cx, cy)
        this.#addFace(ax, ay, cx, cy, dx, dy)
        this.#addWall(ax, ay, bx, by)
        this.#addWall(cx, cy, dx, dy)
    }

    /**
     * Adds the band between two radii.
     * @param {{ center: { x: number, y: number }, innerRadius: number, outerRadius: number, angle: number, sweep: number, directionY: number }} band Band with its first angle and the angle that it covers.
     * @returns {void}
     */
    #addBand({ center, innerRadius, outerRadius, angle, sweep, directionY }) {
        const { x, y } = center
        const isPie = innerRadius <= PcbScene3dStrokeBuilder.#MIN_LENGTH
        const segments = PcbScene3dStrokeSampler.segmentCount(
            outerRadius,
            sweep
        )
        let cos = Math.cos(angle)
        let sin = Math.sin(angle)
        for (let index = 1; index <= segments; index += 1) {
            const ax = x + cos * outerRadius
            const ay = y + sin * outerRadius * directionY
            const dx = x + cos * innerRadius
            const dy = y + sin * innerRadius * directionY
            const next = angle + (sweep * index) / segments
            cos = Math.cos(next)
            sin = Math.sin(next)
            const bx = x + cos * outerRadius
            const by = y + sin * outerRadius * directionY
            if (this.#profile) {
                if (isPie)
                    this.#profile.cap(
                        this.#triangles,
                        this.#topZ,
                        x,
                        y,
                        ax,
                        ay,
                        bx,
                        by,
                        outerRadius
                    )
                else
                    this.#profile.band(
                        this.#triangles,
                        this.#topZ,
                        ax,
                        ay,
                        bx,
                        by,
                        x + cos * innerRadius,
                        y + sin * innerRadius * directionY,
                        dx,
                        dy,
                        (outerRadius - innerRadius) / 2
                    )
                continue
            }
            if (isPie) {
                this.#addFace(x, y, ax, ay, bx, by)
                this.#addWall(ax, ay, bx, by)
                continue
            }

            const cx = x + cos * innerRadius
            const cy = y + sin * innerRadius * directionY
            this.#addFace(ax, ay, bx, by, cx, cy)
            this.#addFace(ax, ay, cx, cy, dx, dy)
            this.#addWall(ax, ay, bx, by)
            this.#addWall(cx, cy, dx, dy)
        }
    }

    /**
     * Adds the part of a round end that sticks out.
     * @param {{ x: number, y: number }} point End point.
     * @param {number} radius Half of the width.
     * @param {number} outwardX X coordinate of the direction out of the stroke, one long.
     * @param {number} outwardY Y coordinate of the direction out of the stroke, one long.
     * @param {{ from: number, to: number } | null} opening Part that is needed.
     * @param {boolean} [hasWall] Whether the end gets a wall.
     * @returns {void}
     */
    #addCap(point, radius, outwardX, outwardY, opening, hasWall = true) {
        if (!opening) return

        const { x, y } = point
        PcbScene3dStrokeSampler.cap(
            x,
            y,
            radius,
            outwardX,
            outwardY,
            opening,
            (startX, startY, endX, endY) => {
                if (this.#profile) {
                    this.#profile.cap(
                        this.#triangles,
                        this.#topZ,
                        x,
                        y,
                        startX,
                        startY,
                        endX,
                        endY,
                        radius
                    )
                    return
                }
                this.#addFace(x, y, startX, startY, endX, endY)
                if (hasWall) this.#addWall(startX, startY, endX, endY)
            }
        )
    }

    /**
     * Adds a triangle of the upper side, with its counterpart on the lower one.
     * @param {number} ax First corner.
     * @param {number} ay First corner.
     * @param {number} bx Second corner.
     * @param {number} by Second corner.
     * @param {number} cx Third corner.
     * @param {number} cy Third corner.
     * @returns {void}
     */
    #addFace(ax, ay, bx, by, cx, cy) {
        const z = this.#topZ
        this.#triangles.appendTriangle(ax, ay, z, bx, by, z, cx, cy, z)
        if (!this.#hasLowerSide) return

        const lower = this.#bottomZ
        this.#triangles.appendTriangle(
            cx,
            cy,
            lower,
            bx,
            by,
            lower,
            ax,
            ay,
            lower
        )
    }

    /**
     * Adds an upright wall below an edge of the outline.
     * @param {number} ax Start of the edge.
     * @param {number} ay Start of the edge.
     * @param {number} bx End of the edge.
     * @param {number} by End of the edge.
     * @returns {void}
     */
    #addWall(ax, ay, bx, by) {
        const upper = this.#topZ
        const lower = this.#bottomZ
        if (lower === null) return

        this.#triangles.appendTriangle(
            ax,
            ay,
            upper,
            bx,
            by,
            upper,
            bx,
            by,
            lower
        )
        this.#triangles.appendTriangle(
            ax,
            ay,
            upper,
            bx,
            by,
            lower,
            ax,
            ay,
            lower
        )
    }
}
