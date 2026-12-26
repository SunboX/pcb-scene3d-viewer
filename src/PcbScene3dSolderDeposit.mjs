import earcut from 'earcut'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'

/** A pad-confined deposit where a component model omits the terminal. */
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
     * Place a low rounded meniscus without manufacturing a fictitious lead.
     * A filled barrel rises towards the bore instead of spanning to the case.
     * @param {object} land One exposed electrode in board coordinates.
     * @param {number} margin Edge inset in mils.
     * @param {object} variation Per-pad fill and wetting direction.
     * @param {number[]} positions Vertex coordinates.
     * @param {number[]} indices Triangle corners.
     */
    static append(land, margin, variation, positions, indices) {
        const { spec, drill } = land
        const w = spec.width / 2 - margin
        const h = spec.height / 2 - margin
        const span = Math.min(w, h)
        if (!(span > 0)) return
        const rise = drill
            ? Math.min(drill.diameter * 0.39, span * 0.56)
            : Math.min(4.6, span * 0.38)
        if (spec.regions) {
            this.#islands(
                land,
                margin,
                rise * variation.amount,
                positions,
                indices
            )
            return
        }
        const radius = Math.min(
            span,
            Math.max(land.radius - margin, span * 0.34)
        )
        const count = 40
        const first = positions.length / 3
        // Smooth a slightly skewed crown into the perimeter. The offset is
        // bounded by the land even for eccentric holes and slotted pins.
        const dx = drill ? drill.x - land.x : 0
        const dy = drill ? drill.y - land.y : 0
        const cx = Math.max(-w / 2, Math.min(w / 2, dx * land.c + dy * land.s))
        const cy = Math.max(-h / 2, Math.min(h / 2, dy * land.c - dx * land.s))
        const rings = 7
        for (let i = 0; i < rings; i++) {
            const t = i / rings
            const scale = 1 - t
            // SMD solder rolls off near its perimeter. The filled via has
            // a shallow toe, a steeper shoulder and a rounded crown.
            const profile = drill
                ? t * t * (3 - 2 * t)
                : Math.sqrt(1 - scale * scale)
            for (let k = 0; k < count; k++) {
                const [x, y] = this.contour(k / count, w, h, radius)
                const amount =
                    variation.amount +
                    scale * ((variation.dx * x) / w + (variation.dy * y) / h)
                this.#vertex(
                    land,
                    x * scale + cx * t,
                    y * scale + cy * t,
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
        this.#vertex(land, cx, cy, rise * variation.amount, positions)
    }

    /** Respect concavities, islands and inner cutouts of custom copper. */
    static #islands(land, margin, rise, positions, indices) {
        const regions = PcbScene3dPadOutline.inset(land.spec.regions, margin)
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
