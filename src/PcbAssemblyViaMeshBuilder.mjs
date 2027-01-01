import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'

/**
 * Builds the bodies of vias for assembly exports.
 */
export class PcbAssemblyViaMeshBuilder {
    /** Sides of a round body. */
    static #SEGMENTS = 24
    static #MIN_RADIUS = 1
    /** Thickness in mils of the copper on the wall of a plated hole. */
    static #WALL = 1

    /**
     * Builds the bodies of one via, which reach through the board. Holes that
     * overlap its own one stay open as well.
     * @param {string} name Mesh name.
     * @param {{ x?: number, y?: number, diameter?: number, holeDiameter?: number, barrelOnly?: boolean }} via Via primitive.
     * @param {number} height Height in mils.
     * @param {number[]} color Mesh color.
     * @param {import('./PcbAssemblyOpenings.mjs').PcbAssemblyOpenings} openings Holes that go through the board.
     * @param {number} [inset] Move the plating towards the drill axis by this many mils.
     * @param {number} [z] Center Z, for a body that only reaches one face.
     * @returns {object[]}
     */
    static build(name, via, height, color, openings, inset = 0, z = 0) {
        const x = Number(via?.x || 0)
        const y = Number(via?.y || 0)
        const innerRadius = Math.max(Number(via?.holeDiameter || 0) / 2, 0)
        const outerRadius = PcbAssemblyViaMeshBuilder.#outerRadius(
            via,
            innerRadius
        )
        const [outer, inner] = [outerRadius, innerRadius].map((radius) =>
            PcbAssemblyMeshUtils.circlePoints(
                x,
                y,
                radius,
                PcbAssemblyViaMeshBuilder.#SEGMENTS
            )
        )
        const areas = [{ outer, holes: innerRadius > 0 ? [inner] : [] }]
        const open = openings.cut(areas)

        const meshes =
            innerRadius > 0 && open === areas
                ? [
                      PcbAssemblyMeshUtils.ringCylinder(name, {
                          x,
                          y,
                          z,
                          outerRadius,
                          innerRadius,
                          height,
                          segments: PcbAssemblyViaMeshBuilder.#SEGMENTS,
                          color
                      })
                  ]
                : PcbAssemblyMeshUtils.areaPrisms(name, open, z, height, color)

        // Cut first so the drill does not remove the inset. Even split walls
        // share the original drill axis. Keep very small holes open.
        if (inset > 0 && innerRadius > 0) {
            for (const mesh of meshes) {
                for (const vertex of mesh.vertices) {
                    const dx = vertex[0] - x
                    const dy = vertex[1] - y
                    const scale = 1 - inset / Math.max(Math.hypot(dx, dy), 1)
                    vertex[0] = x + dx * scale
                    vertex[1] = y + dy * scale
                }
            }
        }
        return meshes
    }

    /**
     * Returns the outline of the copper of a via.
     * @param {object} via Via primitive.
     * @returns {number[][]} Loop in board coordinates.
     */
    static loop(via) {
        return PcbAssemblyMeshUtils.circlePoints(
            Number(via?.x || 0),
            Number(via?.y || 0),
            PcbAssemblyViaMeshBuilder.#outerRadius(
                via,
                Math.max(Number(via?.holeDiameter || 0) / 2, 0)
            ),
            PcbAssemblyViaMeshBuilder.#SEGMENTS
        )
    }

    /**
     * Resolves how far the copper of a via reaches. The wall of a plated hole
     * is all that a via adds to a pad, which has bodies of its own on both
     * faces, and all that is left where the hole is as wide as the copper.
     * @param {{ diameter?: number, barrelOnly?: boolean }} via Via primitive.
     * @param {number} holeRadius Radius of its hole in mils.
     * @returns {number}
     */
    static #outerRadius(via, holeRadius) {
        const radius = Math.max(
            Number(via?.diameter || 0) / 2,
            PcbAssemblyViaMeshBuilder.#MIN_RADIUS
        )
        return holeRadius > 0 && (via?.barrelOnly || holeRadius >= radius)
            ? holeRadius + PcbAssemblyViaMeshBuilder.#WALL
            : radius
    }
}
