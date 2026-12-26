import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dPadCopperSide } from './PcbScene3dPadCopperSide.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPadSurfaceShape } from './PcbScene3dPadSurfaceShape.mjs'
import { PcbScene3dViaFactory } from './PcbScene3dViaFactory.mjs'
import { PcbScene3dViaLayerSpan } from './PcbScene3dViaLayerSpan.mjs'

/** Opens the raised mask relief exactly to the edges of the exposed metal. */
export class PcbScene3dPadOcclusions {
    /**
     * Resolve both faces in source coordinates. The copper factory applies
     * board centering and the underside mirror to every cutout together.
     * @param {{ pads?: object[], vias?: object[] }} detail Board features.
     * @param {Set<object>} coveredVias Annuli supplied by the mask relief group.
     * @returns {{ top: object[][], bottom: object[][] }} Outlines on each face.
     */
    static openings(detail, coveredVias = new Set()) {
        const areas = {
            top: this.resolve(detail?.pads, 'top'),
            bottom: this.resolve(detail?.pads, 'bottom')
        }

        // Every separate ring, bare or covered, owns its full footprint.
        // Cut the track to its exact boundary to avoid a second surface
        // crossing the lip or a hanging wall over the bore.
        const circles = new Map()
        for (const via of Array.isArray(detail?.vias) ? detail.vias : []) {
            if (
                via?.barrelOnly ||
                !(via?.holeDiameter > 0 && via.diameter > via.holeDiameter)
            )
                continue
            const top =
                (coveredVias.has(via) || via.isTentingTop === false) &&
                PcbScene3dViaLayerSpan.reachesSide(via, 'top')
            const bottom =
                (coveredVias.has(via) || via.isTentingBottom === false) &&
                PcbScene3dViaLayerSpan.reachesSide(via, 'bottom')
            if (!top && !bottom) continue
            const radius = PcbScene3dViaFactory.outerRadius(via)
            let loop = circles.get(radius)
            if (!loop) {
                loop = this.#rounded(
                    radius * 2,
                    radius * 2,
                    radius,
                    PcbScene3dViaFactory.curveSegments(radius)
                )
                circles.set(radius, loop)
            }
            const ring = loop.map(([x, y]) => ({
                x: x + Number(via.x || 0),
                y: y + Number(via.y || 0)
            }))
            if (top) areas.top.push(ring)
            if (bottom) areas.bottom.push(ring)
        }
        return areas
    }

    /**
     * Resolve the complete pad contours, including narrow lands and holes.
     * @param {object[] | undefined} pads Normalized board pads.
     * @param {'top' | 'bottom'} side Board face.
     * @param {boolean} [covered] Return explicitly mask-covered pads instead.
     * @returns {{ x: number, y: number }[][]} Simple loops in board coordinates.
     */
    static resolve(pads, side, covered = false) {
        const areas = []
        const shapes = new Map()
        const opening =
            side === 'top'
                ? 'hasTopSolderMaskOpening'
                : 'hasBottomSolderMaskOpening'
        let corners
        for (const pad of Array.isArray(pads) ? pads : []) {
            const eligible = covered
                ? pad?.[opening] === false &&
                  !pad.isSolderMaskOnly &&
                  PcbScene3dPadCopperSide.reaches(pad, side)
                : PcbScene3dPadFactory.hasVisibleSurface(pad, side)
            if (!eligible) continue
            const spec = PcbScene3dPadFactory.resolvePadSurfaceSpec(pad, side)
            if (
                spec.hasHole &&
                spec.kind === 'circle' &&
                spec.radius * 2 <= spec.holeDiameter
            )
                continue
            corners ??= PcbScene3dPadFactory.cornerSampler(pads)
            const pieces = corners(pad, spec)
            const key =
                spec.regions ||
                [
                    spec.kind,
                    spec.width,
                    spec.height,
                    spec.cornerRadius,
                    pieces
                ].join()
            let shape = shapes.get(key)
            if (!shape) {
                shape = spec.regions
                    ? PcbScene3dPadOutline.polygons(spec.regions)
                    : [
                          this.#rounded(
                              spec.width,
                              spec.height,
                              spec.kind === 'circle'
                                  ? spec.radius
                                  : spec.cornerRadius,
                              pieces
                          )
                      ]
                shapes.set(key, shape)
            }
            for (const loop of shape) {
                areas.push(PcbScene3dPadOutline.placeLoop(pad, loop, spec))
            }
        }
        return areas
    }

    /** Remove coincident ends where neighboring round corners meet. */
    static #rounded(width, height, radius, pieces) {
        return PcbAssemblyMeshUtils.cleanLoop(
            PcbScene3dPadSurfaceShape.roundedLoop(width, height, radius, pieces)
        )
    }
}
