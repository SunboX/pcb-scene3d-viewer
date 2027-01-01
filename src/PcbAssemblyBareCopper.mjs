import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'

/** @typedef {import('./PcbAssemblyAreaCut.mjs').Area} Area */

/**
 * Collects the pieces of covered copper that show in openings of the solder
 * mask. Tracks and fills often meet at a pad, and each of them leaves a piece
 * there. Pieces on each other become one body.
 */
export class PcbAssemblyBareCopper {
    /** @type {{ top: Area[], bottom: Area[] }} */
    #areas = { top: [], bottom: [] }

    /**
     * Adds pieces of one shape.
     * @param {'top' | 'bottom'} side Board face.
     * @param {Area[]} areas Pieces.
     * @returns {void}
     */
    add(side, areas) {
        this.#areas[side].push(...areas)
    }

    /**
     * Builds the bodies of all pieces.
     * @param {number} z Center Z on the upper face.
     * @param {number} thickness Thickness in mils.
     * @param {number[]} color Linear RGB.
     * @returns {object[]}
     */
    meshes(z, thickness, color) {
        return Object.entries(this.#areas).flatMap(([side, areas]) =>
            PcbAssemblyBareCopper.#joined(areas).flatMap((area, index) =>
                PcbAssemblyMeshUtils.areaPrisms(
                    'copper-' + side + '-bare-' + (index + 1),
                    [area],
                    side === 'bottom' ? -z : z,
                    thickness,
                    color
                )
            )
        )
    }

    /**
     * Joins the areas that overlap each other.
     * @param {Area[]} areas Areas.
     * @returns {Area[]}
     */
    static #joined(areas) {
        const entries = areas.map((area) => ({
            area,
            points: area.outer.map(([x, y]) => ({ x, y }))
        }))
        return PcbScene3dHoleUnion.groups(entries).flatMap((group) => {
            const pieces = group.map(({ area }) => area)
            const polygons =
                pieces.length > 1 &&
                PcbScene3dHoleUnion.combine(
                    'union',
                    pieces.map(({ outer, holes }) => [[outer, ...holes]])
                )
            if (!polygons) return pieces

            return polygons
                .map((rings) =>
                    rings
                        .map(PcbAssemblyMeshUtils.cleanLoop)
                        .filter((ring) => ring.length > 2)
                )
                .filter((rings) => rings.length)
                .map(([outer, ...holes]) => ({ outer, holes }))
        })
    }
}
