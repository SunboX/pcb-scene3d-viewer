import { PcbAssemblyAreaCut } from './PcbAssemblyAreaCut.mjs'
import { PcbAssemblyBoardHoles } from './PcbAssemblyBoardHoles.mjs'
import { PcbAssemblyOpening } from './PcbAssemblyOpening.mjs'
import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'
import { PcbScene3dViaLayerSpan } from './PcbScene3dViaLayerSpan.mjs'

/** @typedef {import('./PcbAssemblyAreaCut.mjs').Area} Area */

/**
 * Keeps the holes of an exported board open. Copper, silkscreen, and solder
 * paste are bodies of their own on its faces, so each of them has to lose the
 * holes that it would cover.
 */
export class PcbAssemblyOpenings {
    /** @type {PcbScene3dAabbIndex} */
    #index

    /**
     * @param {number[][][]} holes Loops of the holes, which may overlap each other.
     * @param {Area[]} [body] Areas of the board body. It stays whole where its holes would leave nothing of it, and so does all that lies on it there.
     */
    constructor(holes, body = []) {
        const openings = PcbAssemblyOpenings.#joined(holes)
        const isSolid = PcbAssemblyOpenings.#solidityOf(body)
        this.#index = new PcbScene3dAabbIndex(
            openings.filter(({ middle }) => !isSolid(...middle)),
            { resolveBounds: ({ bounds }) => bounds }
        )
    }

    /**
     * Resolves the openings of a board. Blind vias open only the face that they
     * reach.
     * @param {object} sceneDescription Prepared scene description.
     * @param {Area[]} body Areas of the board body.
     * @returns {{ top: PcbAssemblyOpenings, bottom: PcbAssemblyOpenings, through: PcbAssemblyOpenings }} Openings of each face, and those of holes that go through the board.
     */
    static ofBoard(sceneDescription, body) {
        const resolve = (sides) =>
            new PcbAssemblyOpenings(
                PcbAssemblyBoardHoles.loops(sceneDescription, sides),
                body
            )
        const vias = sceneDescription?.detail?.vias
        const through = resolve(['top', 'bottom'])
        const isBlind = (via) =>
            PcbScene3dViaLayerSpan.renderMode(via) !== 'through'
        return Array.isArray(vias) && vias.some(isBlind)
            ? { top: resolve(['top']), bottom: resolve(['bottom']), through }
            : { top: through, bottom: through, through }
    }

    /**
     * Cuts the holes out of the areas of one body.
     * @param {Area[]} areas Areas.
     * @returns {Area[]} The areas themselves if they cover no hole.
     */
    cut(areas) {
        const parts = areas.map((area) => {
            const near = this.#index.query(
                PcbAssemblyOpening.boundsOf(area.outer)
            )
            return near.length ? PcbAssemblyAreaCut.cut(area, near) : [area]
        })
        return parts.every(
            (list, index) => list.length === 1 && list[0] === areas[index]
        )
            ? areas
            : parts.flat()
    }

    /**
     * Divides the areas of one body at the edges of the openings.
     * @param {Area[]} areas Areas.
     * @returns {{ outside: Area[], inside: Area[] }} Outside are the areas themselves if they cover no opening.
     */
    split(areas) {
        const inside = []
        const outside = areas.flatMap((area) => {
            const near = this.#index.query(
                PcbAssemblyOpening.boundsOf(area.outer)
            )
            if (!near.length) return [area]

            const parts = PcbAssemblyAreaCut.split(area, near)
            inside.push(...parts.inside)
            return parts.outside
        })
        return inside.length ? { outside, inside } : { outside: areas, inside }
    }

    /**
     * Builds a finder for places where a board has material.
     * @param {Area[]} body Areas of the board body.
     * @returns {(x: number, y: number) => boolean}
     */
    static #solidityOf(body) {
        const pieces = body.map(({ outer, holes }) => ({
            outline: new PcbScene3dContourIndex(
                outer.map(([x, y]) => ({ x, y }))
            ),
            holes: new PcbScene3dAabbIndex(holes, {
                resolveBounds: PcbAssemblyOpening.boundsOf
            })
        }))
        return (x, y) =>
            pieces.some(
                ({ outline, holes }) =>
                    outline.containsPoint(x, y) &&
                    !holes
                        .query({ minX: x, minY: y, maxX: x, maxY: y })
                        .some((hole) => PcbAssemblyOpening.isInRing(hole, x, y))
            )
    }

    /**
     * Joins the holes that overlap each other.
     * @param {number[][][]} holes Loops of the holes.
     * @returns {PcbAssemblyOpening[]} Openings that lie apart from each other.
     */
    static #joined(holes) {
        const entries = holes.map((loop) => ({
            loop,
            points: loop.map(([x, y]) => ({ x, y }))
        }))
        return PcbScene3dHoleUnion.groups(entries).flatMap((group) => {
            const loops = group.map(({ loop }) => loop)
            const single = loops.map((loop) => new PcbAssemblyOpening([loop]))
            const joined = group.length > 1 && PcbScene3dHoleUnion.join(group)
            if (!joined) return single

            return joined.map((polygon) => {
                const rings = polygon.map((ring) =>
                    ring.map(({ x, y }) => [x, y])
                )
                // Holes that only touch each other stay apart.
                return new PcbAssemblyOpening(
                    rings,
                    loops.filter((_, index) =>
                        PcbAssemblyOpening.isInRing(
                            rings[0],
                            ...single[index].middle
                        )
                    )
                )
            })
        })
    }
}
