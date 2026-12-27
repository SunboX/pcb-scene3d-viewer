import { PcbAssemblyDrilledStrokeOutline } from './PcbAssemblyDrilledStrokeOutline.mjs'
import { PcbAssemblyLineOutline } from './PcbAssemblyLineOutline.mjs'

/**
 * Joins the tracks of an exported board whose ends meet, so that a line becomes
 * one body. Files state lines piece by piece, and round ones have many short
 * pieces. As bodies of their own, all of them had round ends that lay inside of
 * each other.
 *
 * @typedef {{ x1?: number, y1?: number, x2?: number, y2?: number, startX?: number, startY?: number, endX?: number, endY?: number, width?: number, holes?: unknown[][] }} Track
 * @typedef {{ width: number, holes: unknown[][] | null, ends: number[][], links: ({ stroke: Stroke, end: number } | null)[], isUsed: boolean }} Stroke Track with its two ends, and the ends of other tracks that go on there.
 */
export class PcbAssemblyTrackLines {
    /** Ends that lie in the same step of this many mils meet. */
    static #STEP = 0.001

    /**
     * Part of a step by which the borders of all steps are moved. Plain numbers
     * lie away from the borders then, where the rounding of computed
     * coordinates would tell equal places apart.
     */
    static #BORDER = 0.37

    /** Smallest width in mils. */
    static #MIN_WIDTH = 0.001

    /** @type {(Stroke | null)[]} Strokes by the position of their track. */
    #strokes

    /**
     * @param {Track[]} tracks Tracks.
     * @param {(track: Track) => unknown} [faceOf] Names the board face of a track, null for a track that lies on none.
     */
    constructor(tracks, faceOf = () => '') {
        const joined = []
        const keys = []
        this.#strokes = tracks.map((track) => {
            const face = faceOf(track)
            if (face === null) return null

            const stroke = PcbAssemblyTrackLines.#strokeOf(track)
            if (!stroke.holes) {
                joined.push(stroke)
                keys.push(PcbAssemblyTrackLines.#keysOf(stroke, face))
            }
            return stroke
        })
        PcbAssemblyTrackLines.#link(joined, keys)
    }

    /**
     * Resolves the areas of the line that a track belongs to.
     * @param {number} index Position of the track.
     * @returns {import('./PcbAssemblyLineOutline.mjs').Area[]} Empty if the line was resolved for another one of its tracks before.
     */
    take(index) {
        const stroke = this.#strokes[index]
        if (!stroke || stroke.isUsed) return []
        if (stroke.holes) return PcbAssemblyTrackLines.#drilledAreas(stroke)

        return PcbAssemblyLineOutline.resolve(
            PcbAssemblyTrackLines.#follow(stroke),
            stroke.width / 2
        )
    }

    /**
     * Links the ends that meet, two by two. Tracks that lie on another one add
     * nothing, and neither do dots at the ends of a line.
     * @param {Stroke[]} strokes Strokes.
     * @param {string[][]} keys Places of their ends.
     * @returns {void}
     */
    static #link(strokes, keys) {
        const pieces = new Set()
        const places = new Set()
        const waiting = new Map()
        const dots = []
        strokes.forEach((stroke, position) => {
            const piece = [...keys[position]].sort().join(' ')
            stroke.isUsed = pieces.has(piece)
            if (stroke.isUsed) return

            pieces.add(piece)
            const [start, end] = keys[position]
            if (start === end) {
                dots.push({ stroke, key: start })
                return
            }
            keys[position].forEach((key, end) => {
                const other = waiting.get(key)
                places.add(key)
                if (!other) {
                    waiting.set(key, { stroke, end })
                    return
                }
                stroke.links[end] = other
                other.stroke.links[other.end] = { stroke, end }
                waiting.delete(key)
            })
        })
        for (const { stroke, key } of dots) stroke.isUsed = places.has(key)
    }

    /**
     * Returns the points of the line that a stroke belongs to.
     * @param {Stroke} stroke Stroke that no line holds yet.
     * @returns {number[][]} Points. The first one of a closed line comes again at the end.
     */
    static #follow(stroke) {
        let current = stroke
        let end = 0
        for (
            let link = current.links[end];
            link && link.stroke !== stroke;
            link = current.links[end]
        ) {
            current = link.stroke
            end = 1 - link.end
        }
        if (current.links[end]) {
            // The way back led around a closed line.
            current = stroke
            end = 0
        }

        const points = [current.ends[end]]
        while (!current.isUsed) {
            current.isUsed = true
            points.push(current.ends[1 - end])
            const link = current.links[1 - end]
            if (!link) break
            current = link.stroke
            end = link.end
        }
        return points
    }

    /**
     * Resolves the areas of a track that names holes.
     * @param {Stroke} stroke Stroke.
     * @returns {import('./PcbAssemblyLineOutline.mjs').Area[]}
     */
    static #drilledAreas({ ends, width, holes }) {
        const [[x1, y1], [x2, y2]] = ends
        return PcbAssemblyDrilledStrokeOutline.track({
            x1,
            y1,
            x2,
            y2,
            width,
            holes
        })
    }

    /**
     * Reads the ends, the width, and the holes of a track.
     * @param {Track} track Track.
     * @returns {Stroke}
     */
    static #strokeOf(track) {
        const start = [
            track?.x1 ?? track?.startX,
            track?.y1 ?? track?.startY
        ].map((value) => Number(value) || 0)
        const end = [
            track?.x2 ?? track?.endX ?? start[0],
            track?.y2 ?? track?.endY ?? start[1]
        ].map((value) => Number(value) || 0)

        return {
            width: Math.max(
                Number(track?.width) || 1,
                PcbAssemblyTrackLines.#MIN_WIDTH
            ),
            holes: PcbAssemblyDrilledStrokeOutline.hasHoles(track)
                ? track.holes
                : null,
            ends: [start, end],
            links: [null, null],
            isUsed: false
        }
    }

    /**
     * Names the places of both ends. Only strokes of one width and one board
     * face go on in each other.
     * @param {Stroke} stroke Stroke.
     * @param {unknown} face Board face.
     * @returns {string[]}
     */
    static #keysOf({ ends, width }, face) {
        const stepOf = (value) =>
            Math.floor(
                value / PcbAssemblyTrackLines.#STEP +
                    PcbAssemblyTrackLines.#BORDER
            )
        return ends.map(([x, y]) =>
            [face, stepOf(width), stepOf(x), stepOf(y)].join(':')
        )
    }
}
