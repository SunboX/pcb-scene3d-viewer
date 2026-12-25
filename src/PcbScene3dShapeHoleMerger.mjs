import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'

/**
 * Merges overlapping shape holes before triangulation.
 */
export class PcbScene3dShapeHoleMerger {
    /**
     * Returns shape-hole polygons with overlapping groups merged into the area
     * that they cover together. Islands inside of a group are dropped, because
     * a hole of a shape cannot have any.
     * @param {{ x: number, y: number }[][]} holes Shape-hole polygons.
     * @returns {{ x: number, y: number }[][]}
     */
    static mergeOverlapping(holes) {
        return PcbScene3dHoleUnion.groups(
            (Array.isArray(holes) ? holes : [])
                .filter((hole) => Array.isArray(hole) && hole.length >= 3)
                .map((points) => ({ points }))
        ).flatMap((group) => {
            const joined =
                group.length > 1 ? PcbScene3dHoleUnion.join(group) : null
            return joined
                ? joined.map(([ring]) => ring)
                : group.map(({ points }) => points)
        })
    }
}
