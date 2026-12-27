import earcut from 'earcut'
import { PcbScene3dCopperDrillCutoutBuilder } from './PcbScene3dCopperDrillCutoutBuilder.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'

/** A pad-confined surface deposit where a component model omits the terminal. */
export class PcbScene3dSolderDeposit {
    /**
     * Sample a rounded rectangle by perimeter distance. This gives capsules
     * and discs distinct vertices even where straight edges vanish.
     * @param {number} turn Fraction of a complete turn, starting at +X.
     * @param {number} w Half width.
     * @param {number} h Half height.
     * @param {number} r Corner radius.
     * @returns {number[]} Point in pad axes.
     */
    static contour(turn, w, h, r) {
        const quadrant = Math.floor(turn * 4)
        const fraction = turn * 4 - quadrant
        const part = quadrant % 2 === 0 ? fraction : 1 - fraction
        const distance = part * (h - r + w - r + (Math.PI * r) / 2)
        const angle = Math.min(Math.PI / 2, Math.max(0, (distance - h + r) / r))
        const x =
            w -
            r +
            r * Math.cos(angle) -
            Math.max(0, distance - h + r - (Math.PI * r) / 2)
        const y = Math.min(distance, h - r) + r * Math.sin(angle)
        return [
            quadrant === 1 || quadrant === 2 ? -x : x,
            quadrant >= 2 ? -y : y
        ]
    }

    /**
     * Place a low rounded meniscus on an exposed SMD land.
     * @param {object} land One exposed electrode in board coordinates.
     * @param {number} margin Edge inset in mils.
     * @param {object} variation Per-pad fill and wetting direction.
     * @param {number[]} positions Vertex coordinates.
     * @param {number[]} indices Triangle corners.
     */
    static append(land, margin, variation, positions, indices) {
        const { spec } = land
        const w = spec.width / 2 - margin
        const h = spec.height / 2 - margin
        const span = Math.min(w, h)
        if (!(span > 0)) return
        const rise = Math.min(4.6, span * 0.38)
        const radius = Math.min(
            span,
            Math.max(land.radius - margin, span * 0.34)
        )
        const count = 40
        // A composite terminal can have separate SMD and drilled copper
        // records. Keep the deposit on the copper left around each bore.
        const drills = land.drillLookup(land.pad, spec)
        if (spec.regions || drills.length) {
            const outline = spec.regions
                ? PcbScene3dPadOutline.inset(spec.regions, margin)
                : [
                      [
                          Array.from({ length: count }, (_, k) =>
                              this.contour(k / count, w, h, radius)
                          )
                      ]
                  ]
            const cutouts = drills.map((drill) =>
                PcbScene3dCopperDrillCutoutBuilder.cutout({
                    ...drill,
                    diameter: drill.diameter + 2 * margin,
                    slotLength:
                        drill.slotLength && drill.slotLength + 2 * margin
                }).map(({ x, y }) => [x, y])
            )
            const regions = PcbScene3dPadOutline.subtract(outline, cutouts)
            this.#islands(
                land,
                regions,
                rise * variation.amount,
                positions,
                indices
            )
            return
        }
        const first = positions.length / 3
        const rings = 7
        for (let i = 0; i < rings; i++) {
            const scale = 1 - i / rings
            const profile = Math.sqrt(1 - scale * scale)
            for (let k = 0; k < count; k++) {
                const [x, y] = this.contour(k / count, w, h, radius)
                const amount =
                    variation.amount +
                    scale * ((variation.dx * x) / w + (variation.dy * y) / h)
                this.#vertex(
                    land,
                    x * scale,
                    y * scale,
                    i === 0 ? -0.035 : rise * profile * amount,
                    positions
                )
                const a = first + i * count + k
                const b = first + i * count + ((k + 1) % count)
                if (i + 1 === rings) {
                    this.#triangle(land, indices, a, b, first + rings * count)
                } else {
                    this.#triangle(land, indices, a, b, a + count)
                    this.#triangle(land, indices, b, b + count, a + count)
                }
            }
        }
        this.#vertex(land, 0, 0, rise * variation.amount, positions)
    }

    /** Respect concavities, islands and inner cutouts of custom copper. */
    static #islands(land, regions, rise, positions, indices) {
        for (const loops of regions) {
            const points = loops.flat()
            let offset = 0
            const holes = loops
                .slice(0, -1)
                .map((loop) => (offset += loop.length))
            const triangles = earcut(points.flat(), holes)
            if (!triangles.length) continue
            const first = positions.length / 3
            for (const [x, y] of points)
                this.#vertex(land, x, y, rise * 0.6, positions)
            for (let i = 0; i < triangles.length; i += 3) {
                this.#triangle(
                    land,
                    indices,
                    first + triangles[i],
                    first + triangles[i + 1],
                    first + triangles[i + 2]
                )
            }
            // Keep the side normals independent from the flat tinned surface.
            for (const [i, loop] of loops.entries()) {
                const start = positions.length / 3
                let area = 0
                for (const [k, [x, y]] of loop.entries()) {
                    const [u, v] = loop[(k + 1) % loop.length]
                    area += x * v - y * u
                    this.#vertex(land, x, y, -0.035, positions)
                    this.#vertex(land, x, y, rise * 0.6, positions)
                }
                const forward = area > 0 === (i === 0)
                for (let k = 0; k < loop.length; k++) {
                    const u = start + 2 * k,
                        v = start + 2 * ((k + 1) % loop.length)
                    const [a, b] = forward ? [u, v] : [v, u]
                    this.#triangle(land, indices, a, b, a + 1)
                    this.#triangle(land, indices, b, b + 1, a + 1)
                }
            }
        }
    }

    /** Transform a point in pad coordinates to centered board coordinates. */
    static #vertex(land, x, y, z, positions) {
        positions.push(
            land.x + land.c * x - land.s * y,
            land.y + land.s * x + land.c * y,
            (land.side === 'top' ? 1 : -1) * (land.z + z)
        )
    }

    /** Keep the exposed surface front-facing after reflecting its height. */
    static #triangle(land, indices, a, b, c) {
        if (land.side === 'top') indices.push(a, b, c)
        else indices.push(a, c, b)
    }
}
