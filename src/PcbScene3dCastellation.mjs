/** Finds an open recess on the edge of a surface mount terminal. */
export class PcbScene3dCastellation {
    static #SAMPLES = 40

    /**
     * Scan from the exposed end of the host pad. Only the frontmost
     * boundary counts. A closed drill behind it cannot become a notch.
     * @param {number[][]} points Triangles projected into pad coordinates.
     * @param {number} u Inward axis X.
     * @param {number} v Inward axis Y.
     * @param {number} t Distance along the edge.
     * @returns {number} First point on the edge or infinity.
     */
    static #front(points, u, v, t) {
        let front = Infinity
        for (let i = 0; i < points.length; i++) {
            const [x, y] = points[i]
            const [endX, endY] = points[i % 3 === 2 ? i - 2 : i + 1]
            const start = u * y - v * x
            const end = u * endY - v * endX
            if (t < Math.min(start, end) || t >= Math.max(start, end)) continue
            const f = (t - start) / (end - start)
            front = Math.min(
                front,
                u * (x + (endX - x) * f) + v * (y + (endY - y) * f)
            )
        }
        return front
    }

    /**
     * Estimate the two shoulders and the depth of the recess from the
     * underside of the contact. No cylinder metadata is needed for faceted
     * STEP models. A flat edge and a gap between feet both fail this test.
     * @param {object} land One exposed host pad.
     * @param {object} foot Projected low triangles of its terminal.
     * @param {number} height Available height on the vertical plating.
     * @returns {object|null} Measured cutout in pad coordinates.
     */
    static measure(land, foot, height) {
        const { minX, maxX, minY, maxY, points } = foot
        if (!points || points.length < 9) return null
        const { width, height: depth } = land.spec
        const horizontal =
            Math.abs((minX + maxX) / width) > Math.abs((minY + maxY) / depth)
        const u = horizontal ? Math.sign(minX + maxX) : 0
        const v = horizontal ? 0 : Math.sign(minY + maxY)
        const across = horizontal ? depth : width
        const along = horizontal ? width : depth
        const front = horizontal ? (u > 0 ? minX : -maxX) : v > 0 ? minY : -maxY
        const back = horizontal ? (u > 0 ? maxX : -minX) : v > 0 ? maxY : -minY
        if (
            Math.abs(front) > along * 0.26 ||
            back < along * 0.3 ||
            height < across * 0.12
        )
            return null
        const a = horizontal ? u * minY : -v * minX
        const b = horizontal ? u * maxY : -v * maxX
        const lo = Math.max(Math.min(a, b), -across / 2)
        const hi = Math.min(Math.max(a, b), across / 2)
        if (hi - lo < across * 0.5 || !(lo < 0 && hi > 0)) return null

        const wall = []
        let peak = 0
        const step = (hi - lo) / this.#SAMPLES
        for (let i = 0; i <= this.#SAMPLES; i++) {
            const t =
                lo + step * Math.min(this.#SAMPLES - 0.01, Math.max(0.01, i))
            const d = this.#front(points, u, v, t) - front
            if (!Number.isFinite(d) || front + d > along * 0.48) return null
            wall.push(d)
            if (d > wall[peak]) peak = i
        }
        const recess = wall[peak]
        if (
            recess < across * 0.1 ||
            wall[0] > recess * 0.2 ||
            wall.at(-1) > recess * 0.2
        )
            return null
        // Require a continuous pocket straddling the pad center.
        const first = wall.findIndex((d) => d > recess * 0.15)
        const last = wall.findLastIndex((d) => d > recess * 0.15)
        if (
            lo + step * first >= 0 ||
            lo + step * last <= 0 ||
            (last - first) * step < across * 0.25
        )
            return null
        for (let i = first; i <= last; i++) {
            if (wall[i] < recess * 0.15) return null
        }
        const center = lo + (step * (first + last)) / 2
        return { u, v, lo, step, front, wall, recess, across, along, center }
    }

    /**
     * Sweep from the host copper to the plated wall. The meniscus rises
     * inside the recess and tapers into the thin film at the shoulders.
     * @param {object} land Host pad.
     * @param {object} foot Contact including its measured recess.
     * @param {number} margin Edge inset in mils.
     * @param {object} variation Per-pad fill and wetting direction.
     * @returns {number[][]} Cross sections ordered with outward winding.
     */
    static profiles(land, foot, margin, variation) {
        const { u, v, lo, step, front, wall, recess, across, along, center } =
            foot.notch
        const half = across / 2 - margin
        const length = along / 2 - margin
        const radius = Math.min(
            half,
            length,
            Math.max(land.radius - margin, across * 0.13)
        )
        const rise = Math.min(foot.height * 0.77, recess * 1.35, length * 0.65)
        const profiles = []
        for (let i = this.#SAMPLES; i >= 0; i--) {
            const t = lo + i * step
            if (Math.abs(t) > half) continue
            const offset = Math.max(0, Math.abs(t) - half + radius)
            const outer =
                -length +
                radius -
                Math.sqrt(Math.max(0, radius * radius - offset * offset))
            const inner = Math.min(-outer, front + wall[i] + recess * 0.035)
            if (inner <= outer) continue
            const amount =
                variation.amount +
                ((variation.dy * u - variation.dx * v) * t) / half
            // The liquid spreads sideways below the mouth. Taper the
            // common surface smoothly so facets in the rim do not leave
            // ridges across the exposed part of the pad.
            const distance = Math.min(
                1,
                Math.abs((t - center) / (half - Math.sign(t - center) * center))
            )
            const spread = 1 - distance * distance
            const climb = (inner - outer) / (front + recess - outer)
            const h = rise * amount * spread * climb ** 1.8
            profiles.push([
                u * outer - v * t,
                v * outer + u * t,
                u * inner - v * t,
                v * inner + u * t,
                inner - outer,
                h
            ])
        }
        if (profiles.length > 1) {
            profiles[0][5] = 0
            profiles.at(-1)[5] = 0
        }
        return profiles
    }
}
