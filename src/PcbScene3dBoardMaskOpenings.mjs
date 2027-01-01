import { PcbScene3dDrawnMaskOpenings } from './PcbScene3dDrawnMaskOpenings.mjs'
import { PcbScene3dPadCopperSide } from './PcbScene3dPadCopperSide.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPadSurfaceShape } from './PcbScene3dPadSurfaceShape.mjs'
import { PcbScene3dViaFactory } from './PcbScene3dViaFactory.mjs'
import { PcbScene3dViaLayerSpan } from './PcbScene3dViaLayerSpan.mjs'

/** Finds where an authored mask opening can expose the laminate beside copper. */
export class PcbScene3dBoardMaskOpenings {
    /**
     * Only clearances, mask-only apertures, and openings that were drawn into
     * the mask reveal substrate. When a pad
     * completely covers its aperture, its own mesh already hides the film.
     * @param {object} detail Board primitives in mils.
     * @param {'top' | 'bottom'} side Board face.
     * @param {(x:number, y:number) => {x:number, y:number}} [normalize] Scene transform.
     * @returns {{ points: { x:number, y:number }[], clearance: number }[]} Openings in board coordinates.
     */
    static resolve(detail, side, normalize = (x, y) => ({ x, y })) {
        return [...this.#apertures(detail, side, normalize)]
    }

    /**
     * Emits each aperture independently of the board contour.
     * @param {object} detail Board primitives in mils.
     * @param {'top' | 'bottom'} side Board face.
     * @param {Function} normalize Scene transform.
     * @yields {{ points: { x:number, y:number }[], clearance: number }} One aperture loop.
     */
    static *#apertures(detail, side, normalize) {
        for (const shape of detail?.maskOpenings || []) {
            if (shape.side !== side) continue
            for (const points of PcbScene3dDrawnMaskOpenings.loops(shape)) {
                yield {
                    clearance: 0,
                    points: points.map(({ x, y }) => normalize(x, y))
                }
            }
        }

        const bottom = side === 'bottom'
        const tented = bottom ? 'isTentingBottom' : 'isTentingTop'
        const open = bottom
            ? 'hasBottomSolderMaskOpening'
            : 'hasTopSolderMaskOpening'
        for (const pad of detail?.pads || []) {
            const expansion = PcbScene3dBoardMaskOpenings.#expansion(
                pad,
                bottom
            )
            if (!pad?.isSolderMaskOnly && expansion <= 0) continue
            if (
                pad?.[tented] ||
                pad?.[open] === false ||
                !PcbScene3dPadCopperSide.reaches(pad, side)
            )
                continue

            const spec = PcbScene3dPadFactory.resolvePadSurfaceSpec(pad, side)
            const regions = PcbScene3dBoardMaskOpenings.#padRegions(
                spec,
                expansion
            )
            for (const loop of PcbScene3dPadOutline.polygons(regions)) {
                const points = PcbScene3dPadOutline.placeLoop(pad, loop, spec)
                yield {
                    points: points.map(({ x, y }) => normalize(x, y)),
                    clearance:
                        pad.isSolderMaskOnly ||
                        regions.some((part) => part.length > 1)
                            ? 0
                            : expansion
                }
            }
        }

        for (const via of detail?.vias || []) {
            if (via?.[tented] !== false || via?.[open] === false) continue
            const expansion = PcbScene3dBoardMaskOpenings.#expansion(
                via,
                bottom
            )
            if (
                expansion <= 0 ||
                !PcbScene3dViaLayerSpan.reachesSide(via, side)
            )
                continue
            const copper = PcbScene3dViaFactory.outerRadius(via)
            const radius =
                expansion +
                (via.solderMaskExpansionFromHoleEdge
                    ? Number(via.holeDiameter || 0) / 2
                    : copper)
            if (radius <= copper) continue
            const loop = PcbScene3dPadSurfaceShape.roundedLoop(
                2 * radius,
                2 * radius,
                radius
            )
            yield {
                clearance: radius - copper,
                points: loop.map(([x, y]) =>
                    normalize(x + Number(via.x || 0), y + Number(via.y || 0))
                )
            }
        }
    }

    /**
     * Uses the resolved design rule before raw manual values.
     * @param {object} entry Pad or via.
     * @param {boolean} bottom Whether the reverse-side clearance applies.
     * @returns {number} Signed clearance in mils.
     */
    static #expansion(entry, bottom) {
        const back =
            bottom && !entry?.solderMaskExpansionLinked
                ? entry?.solderMaskExpansionBack
                : undefined
        const value = Number(
            back ??
                entry?.effectiveSolderMaskExpansion ??
                (entry?.solderMaskExpansionMode === 0
                    ? 0
                    : entry?.solderMaskExpansion)
        )
        return Number.isFinite(value) ? value : 0
    }

    /**
     * Expands the local pad outline before its offset and rotation are applied.
     * @param {object} spec Unrotated pad specification.
     * @param {number} expansion Signed mask clearance in mils.
     * @returns {number[][][][]} Aperture regions.
     */
    static #padRegions(spec, expansion) {
        const width = spec.width + 2 * expansion
        const height = spec.height + 2 * expansion
        if (!(width > 0 && height > 0)) return []
        if (spec.regions)
            return PcbScene3dPadOutline.inset(spec.regions, -expansion)
        const radius = spec.kind === 'circle' ? spec.radius : spec.cornerRadius
        return [
            [
                PcbScene3dPadSurfaceShape.roundedLoop(
                    width,
                    height,
                    radius > 0 ? radius + expansion : 0
                )
            ]
        ]
    }
}
