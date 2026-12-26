import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPadSurfaceShape } from './PcbScene3dPadSurfaceShape.mjs'

/**
 * A gravity-free Young–Laplace approximation for plated through holes.
 * Integrate radial sections between the actual lead and wettable land,
 * then smooth around the perimeter for noncircular pins. This is a visual
 * equilibrium estimate, not a process simulation or a measured solder volume.
 */
export class PcbScene3dThroughHoleFillet {
    // Representative wetting angle for lead-free solder. See Krammer,
    // Varga and Dusek, doi:10.1108/SSMT-11-2016-0032.
    static #ANGLE = (22 * Math.PI) / 180
    static #SPOKES = 40
    static #STEPS = 10

    /**
     * Intersect a ray from (x,y) with a collection of section segments.
     * @param {number[][]} edges Unordered pairs of endpoints.
     * @param {number} x Pin center.
     * @param {number} y Pin center.
     * @param {number} u Unit direction.
     * @param {number} v Unit direction.
     * @returns {number} Radius or infinity for an open section.
     */
    static #radius(edges, x, y, u, v) {
        let radius = Infinity
        for (const [ax, ay, bx, by] of edges) {
            const dx = bx - ax
            const dy = by - ay
            const det = u * dy - v * dx
            if (Math.abs(det) < 1e-10) continue
            const s = ((ax - x) * v - (ay - y) * u) / det
            if (s < -1e-6 || s > 1 + 1e-6) continue
            const r = ((ax - x) * dy - (ay - y) * dx) / det
            if (r > 0) radius = Math.min(radius, r)
        }
        return radius
    }

    /**
     * The radial slope variable q = -h'/sqrt(1+h'^2) obeys
     * (r q)' = constant * r for a surface of constant mean curvature.
     * The two contact angles determine q at each end. Integrating the
     * slope places the toe on the pad and gives the climb up the lead.
     * @param {number} inner Lead radius along this ray.
     * @param {number} outer Pad radius along this ray.
     * @param {number} available Exposed pin length.
     * @param {number} amount Local relative fill.
     * @returns {object[]} Radius and height from pad edge to pin.
     */
    static #section(inner, outer, available, amount) {
        const pin = Math.cos(this.#ANGLE)
        const pad = Math.sin(this.#ANGLE)
        const a = (outer * pad - inner * pin) / (outer * outer - inner * inner)
        const b = inner * (pin - a * inner)
        const profile = [{ r: outer, h: -0.06 }]
        let height = 0
        let last = outer
        for (let i = 1; i <= this.#STEPS; i++) {
            // Smaller steps near the steep contact with the pin.
            const r = inner + (outer - inner) * (1 - i / this.#STEPS) ** 1.5
            const mid = (r + last) / 2
            const q = Math.min(0.999, a * mid + b / mid)
            height += ((last - r) * q) / Math.sqrt(1 - q * q)
            profile.push({ r, h: height })
            last = r
        }
        const factor = Math.min(amount, available / height)
        // Bury the last vertex slightly in the metal to close tangential seams.
        const neck = profile.at(-1)
        neck.r *= 0.985
        for (const p of profile) {
            p.h *= factor
            // A corner of a stamped pin can project farther than the smoothed
            // ring beside it. Keep half the original clearance to each fixed
            // boundary. Both limits preserve the radial order along the ray.
            p.minR = (p.r + neck.r) / 2
            p.maxR = (p.r + outer) / 2
        }
        return profile
    }

    /**
     * CAD shanks can be dimensioned across corners or rounded up to the
     * drill size. Bound them by the diagonal of the drill's box, require
     * the center in the bore and leave copper on each side. The radial
     * solver also checks the actual inset contour on every spoke.
     * @param {object} land One exposed annulus.
     * @param {object} foot Pin bounds in unrotated land coordinates.
     * @returns {boolean} Whether a pin fits the drill and land bounds.
     */
    static fits(land, foot) {
        const { spec, drill, c, s } = land
        const x = (foot.maxX + foot.minX) / 2
        const y = (foot.maxY + foot.minY) / 2
        const width = foot.maxX - foot.minX
        const depth = foot.maxY - foot.minY
        const error = Math.hypot(
            land.x + c * x - s * y - drill.x,
            land.y + s * x + c * y - drill.y
        )
        const diagonal = Math.hypot(
            drill.slotLength || drill.width || drill.diameter,
            drill.height || drill.diameter
        )
        return (
            error <= drill.diameter / 2 &&
            Math.max(width, depth) <= diagonal &&
            2 * Math.abs(x) + width < spec.width &&
            2 * Math.abs(y) + depth < spec.height
        )
    }

    /**
     * @param {object} land One exposed annulus.
     * @param {object} foot Measured intersection with the lead.
     * @param {number} margin Edge inset in mils.
     * @param {object} variation Per-pad fill and wetting direction.
     * @param {number[]} positions Output in centered board coordinates.
     * @returns {number} Number of meridians, or zero when no closed pin fits.
     */
    static append(land, foot, margin, variation, positions) {
        if (!this.fits(land, foot)) return 0
        const { spec, c, s } = land
        const x = (foot.maxX + foot.minX) / 2
        const y = (foot.maxY + foot.minY) / 2

        const loops = spec.regions
            ? PcbScene3dPadOutline.inset(spec.regions, margin).flat()
            : [
                  PcbScene3dPadSurfaceShape.roundedLoop(
                      spec.width - 2 * margin,
                      spec.height - 2 * margin,
                      Math.max(
                          land.radius - margin,
                          0.12 * Math.min(spec.width, spec.height)
                      )
                  )
              ]
        const edges = loops.flatMap((loop) =>
            loop.map((point, i) => [...point, ...loop[(i + 1) % loop.length]])
        )
        const rays = []
        for (let i = 0; i < this.#SPOKES; i++) {
            const angle = (2 * Math.PI * i) / this.#SPOKES
            const u = Math.cos(angle)
            const v = Math.sin(angle)
            const inner = this.#radius(foot.edges, x, y, u, v)
            const outer = this.#radius(edges, x, y, u, v)
            if (!Number.isFinite(outer) || !(inner + 0.12 < outer)) return 0
            const amount =
                variation.amount + variation.dx * u + variation.dy * v
            rays.push({
                u,
                v,
                curve: this.#section(inner, outer, foot.height * 0.94, amount)
            })
        }
        // The pad and pin boundaries stay fixed. Neighboring profiles share
        // the change in curvature at the corners of a stamped or square pin.
        // Reuse a single ring for the relaxation steps on each pin.
        const ring = new Float64Array(2 * rays.length)
        for (let pass = 0; pass < 4; pass++) {
            for (let j = 1; j < this.#STEPS; j++) {
                for (let i = 0; i < rays.length; i++) {
                    const p = rays[i].curve[j]
                    ring[i * 2] = p.r
                    ring[i * 2 + 1] = p.h
                }
                for (let i = 0; i < rays.length; i++) {
                    const p = rays[i].curve[j]
                    const left = 2 * ((i + rays.length - 1) % rays.length)
                    const right = 2 * ((i + 1) % rays.length)
                    const r = 0.6 * p.r + 0.2 * (ring[left] + ring[right])
                    p.r = Math.max(p.minR, Math.min(p.maxR, r))
                    p.h = 0.6 * p.h + 0.2 * (ring[left + 1] + ring[right + 1])
                }
            }
        }
        const sign = land.side === 'bottom' ? -1 : 1
        for (const { u, v, curve } of rays) {
            for (const { r, h } of curve) {
                const px = x + r * u
                const py = y + r * v
                positions.push(
                    land.x + c * px - s * py,
                    land.y + s * px + c * py,
                    sign * (land.z + h)
                )
            }
        }
        return rays.length
    }

    /** Number of samples in a wetting profile, including both boundaries. */
    static get stride() {
        return this.#STEPS + 1
    }
}
