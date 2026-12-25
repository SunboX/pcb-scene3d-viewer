import { CircuitJsonUnits } from 'circuitjson-toolkit'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'

/**
 * Resolves the outlines of the pads of one board. Boards have thousands of pads
 * but only few different ones, so equal outlines are worked out once and pads
 * refer to the same regions. Messages between threads contain them once then,
 * and equal pads can share their meshes.
 */
export class PcbScene3dPadOutlineResolver {
    /**
     * Points that are closer than this, which is 25 nanometers, are equal.
     * Places on the board are rounded, so equal pads differ a little.
     */
    static #TOLERANCE_MIL = 0.001
    /** @type {Map<string, { loop: number[][], shape: ReturnType<typeof PcbScene3dPadOutline.shape> }[]>} */
    #known = new Map()

    /**
     * Resolves a board-space outline.
     * @param {unknown} points Outline points in board millimeters.
     * @param {number} rotationDeg Turn of the pad on the board.
     * @returns {{ center: { x: number, y: number }, size: { width: number, height: number }, fields: { outlineRegions?: number[][][][] } } | null}
     */
    resolve(points, rotationDeg) {
        const loop = PcbAssemblyMeshUtils.cleanLoop(
            (Array.isArray(points) ? points : [])
                .map((point) => CircuitJsonUnits.optionalPoint(point))
                .filter(Boolean)
                .map((point) => {
                    const mil = CircuitJsonUnits.pointMmToMil(point)
                    return PcbScene3dPadOutline.rotate(
                        [mil.x, mil.y],
                        -rotationDeg
                    )
                })
        )
        if (loop.length < 3) return null

        const { middle } = PcbScene3dPadOutline.box([[loop]])
        const shape = this.#shape(
            loop.map(([x, y]) => [x - middle[0], y - middle[1]])
        )
        if (!shape) return null

        const [x, y] = PcbScene3dPadOutline.rotate(
            [middle[0] + shape.middle[0], middle[1] + shape.middle[1]],
            rotationDeg
        )
        return {
            center: { x, y },
            size: shape.size,
            fields: shape.regions ? { outlineRegions: shape.regions } : {}
        }
    }

    /**
     * Resolves the shape of one outline, or the known one of an equal outline.
     * @param {number[][]} loop Outline around the middle of its box.
     * @returns {ReturnType<typeof PcbScene3dPadOutline.shape>}
     */
    #shape(loop) {
        // An outline at the border of two groups can become known twice.
        const { width, height } = PcbScene3dPadOutline.box([[loop]]).size
        const group = [
            loop.length,
            Math.round(width),
            Math.round(height)
        ].join()
        if (!this.#known.has(group)) this.#known.set(group, [])

        const known = this.#known.get(group)
        let entry = known.find((one) =>
            PcbScene3dPadOutlineResolver.#isEqual(one.loop, loop)
        )
        if (!entry) {
            entry = { loop, shape: PcbScene3dPadOutline.shape(loop) }
            known.push(entry)
        }
        return entry.shape
    }

    /**
     * Returns true for outlines with the same points in the same order.
     * @param {number[][]} one Outline.
     * @param {number[][]} other Outline with as many points.
     * @returns {boolean}
     */
    static #isEqual(one, other) {
        return one.every(([x, y], index) => {
            const [otherX, otherY] = other[index]
            return (
                Math.abs(x - otherX) <
                    PcbScene3dPadOutlineResolver.#TOLERANCE_MIL &&
                Math.abs(y - otherY) <
                    PcbScene3dPadOutlineResolver.#TOLERANCE_MIL
            )
        })
    }
}
