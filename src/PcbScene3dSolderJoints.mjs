import { PcbScene3dSolderDeposit } from './PcbScene3dSolderDeposit.mjs'
import { PcbScene3dSolderPopulation } from './PcbScene3dSolderPopulation.mjs'
import { PcbScene3dCastellation } from './PcbScene3dCastellation.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dThroughHoleFillet } from './PcbScene3dThroughHoleFillet.mjs'
import { PcbScene3dSurfaceGrain } from './PcbScene3dSurfaceGrain.mjs'

/** Accumulates separate wetting footprints and draws one mesh per placement. */
export class PcbScene3dSolderJoints {
    #feet = new Map()
    #pins = new Map()
    #owner

    static #STEPS = 8
    static #MAX_RISE = 9

    /** Upper search limit above the board, allowing for copper and seat clearance. */
    static get reach() {
        return this.#MAX_RISE + 3
    }

    /** @param {number|undefined} owner Component index, when supplied. */
    constructor(owner) {
        this.#owner = owner
    }

    /**
     * Reported component ownership takes precedence over geometric overlap.
     * @param {object} land One exposed copper face.
     * @returns {boolean} Whether this placement can wet this land.
     */
    #accepts({ pad }) {
        return (
            !PcbScene3dSolderPopulation.excluded(pad) &&
            !(
                this.#owner >= 0 &&
                pad.componentIndex >= 0 &&
                Number(pad.componentIndex) !== Number(this.#owner)
            )
        )
    }

    /**
     * Extend the footprint of a lead at a particular height in pad axes.
     * @param {Map} feet Accumulated footprints at this height.
     * @param {object} land Indexed land.
     * @param {object[]} points Vertices in centered board coordinates.
     * @param {object} [key] Optional source when multiple solids reach one land.
     * @returns {object} Accumulated footprint.
     */
    static include(feet, land, points, key = land) {
        let foot = feet.get(key)
        if (!foot) {
            foot = {
                minX: Infinity,
                maxX: -Infinity,
                minY: Infinity,
                maxY: -Infinity
            }
            feet.set(key, foot)
        }
        for (const point of points) {
            const dx = point.x - land.x
            const dy = point.y - land.y
            const x = dx * land.c + dy * land.s
            const y = dy * land.c - dx * land.s
            if (points.length === 3) {
                foot.points ??= []
                foot.points.push([x, y])
                foot.clearance = Math.min(
                    foot.clearance ?? Infinity,
                    (land.side === 'top' ? point.z : -point.z) - land.z
                )
            }
            foot.minX = Math.min(foot.minX, x)
            foot.maxX = Math.max(foot.maxX, x)
            foot.minY = Math.min(foot.minY, y)
            foot.maxY = Math.max(foot.maxY, y)
        }
        return foot
    }

    /**
     * Record a segment of the actual cross section of a through lead.
     * @param {object} land One exposed plated pad.
     * @param {object[]} points Endpoints in centered board coordinates.
     * @param {number} height Available pin height above the copper face.
     * @param {object} [source] Mesh whose material groups form one solid.
     */
    addPin(land, points, height, source) {
        const { spec, drill, pad } = land
        if (
            !this.#accepts(land) ||
            pad.isPlated === false ||
            Math.min(spec.width, spec.height) <= drill.diameter
        )
            return
        if (!this.#pins.has(land)) this.#pins.set(land, new Map())
        const foot = PcbScene3dSolderJoints.include(
            this.#pins.get(land),
            land,
            points,
            source
        )
        const edge = []
        for (const { x, y } of points) {
            edge.push(
                (x - land.x) * land.c + (y - land.y) * land.s,
                (y - land.y) * land.c - (x - land.x) * land.s
            )
        }
        if (!foot.edges) foot.edges = []
        foot.edges.push(edge)
        foot.height = Math.min(foot.height ?? Infinity, height)
    }

    /**
     * Test each piece before merging colors. A housing sharing a pad edge
     * with a metal end cap must not enlarge or suppress that cap's joint.
     * @param {object} land One exposed pad.
     * @param {object} bounds Footprint of one material group in pad axes.
     * @returns {boolean} Whether most of the projected span meets copper.
     */
    static fits(land, bounds) {
        const { width, height } = land.spec
        const { minX, maxX, minY, maxY } = bounds
        const overlapX = Math.min(maxX, width / 2) - Math.max(minX, -width / 2)
        const overlapY =
            Math.min(maxY, height / 2) - Math.max(minY, -height / 2)
        return (
            overlapX >= (maxX - minX) * 0.4 && overlapY >= (maxY - minY) * 0.4
        )
    }

    /**
     * Combine facets of one surface-mount terminal from different materials.
     * @param {object} land Exposed land.
     * @param {object} bounds Footprint at board height.
     * @param {number} height Available contact height.
     * @param {number[][][]} [roofs] Upper terminal facets relative to the land.
     * @param {boolean} plated Whether the model part fits the lands as a whole.
     * @returns {boolean} Whether a terminal was identified.
     */
    addFoot(land, bounds, height, roofs, plated) {
        if (
            !this.#accepts(land) ||
            !(height > 0) ||
            land.spec.hasHole ||
            land.spec.kind === 'polygon'
        )
            return false
        // Some modules have more edge contacts than host pads. The
        // measured recess identifies a contact independently of the row.
        const notch = PcbScene3dCastellation.measure(land, bounds, height)
        if (!notch && (!plated || !PcbScene3dSolderJoints.fits(land, bounds)))
            return false
        const foot = this.#feet.get(land)
        if (!foot) {
            this.#feet.set(land, { ...bounds, height, roofs, notch })
            return true
        }
        foot.minX = Math.min(foot.minX, bounds.minX)
        foot.maxX = Math.max(foot.maxX, bounds.maxX)
        foot.minY = Math.min(foot.minY, bounds.minY)
        foot.maxY = Math.max(foot.maxY, bounds.maxY)
        foot.height = Math.max(foot.height, height)
        foot.clearance = Math.min(foot.clearance ?? 0, bounds.clearance ?? 0)
        foot.notch ??= notch
        if (roofs) foot.roofs = (foot.roofs || []).concat(roofs)
        return true
    }

    /**
     * One indexed draw call for every joint of the part, including both
     * board faces of through pins. No change to source copper or models.
     * @param {any} THREE Three.js namespace.
     * @param {object[]} [terminals] Confirmed lands of this footprint.
     * @param {'top'|'bottom'} [side] Component side.
     * @returns {any|null} A board-space mesh or no additional geometry.
     */
    build(THREE, terminals = [], side = 'top') {
        const positions = []
        const indices = []
        // Only surface pads can carry solder without a lead. A through hole
        // needs a measured pin section that the fillet solver can close.
        const missing = new Map()
        for (const land of terminals) {
            if (!land.spec.hasHole && land.side === side && this.#accepts(land))
                missing.set(land.pad, land)
        }
        for (const [land, foot] of this.#feet) {
            const before = indices.length
            PcbScene3dSolderJoints.#append(land, foot, positions, indices)
            if (indices.length > before) missing.delete(land.pad)
        }
        for (const [land, sections] of this.#pins) {
            // A second solid grazing a slot must not move the measured
            // center of its lead. Draw at most one fillet per copper face.
            const before = indices.length
            for (const foot of sections.values()) {
                PcbScene3dSolderJoints.#append(land, foot, positions, indices)
                if (indices.length > before) break
            }
            // Some models split a single closed pin across separate meshes.
            if (sections.size > 1 && indices.length === before) {
                const combined = PcbScene3dSolderJoints.#combine(sections)
                PcbScene3dSolderJoints.#append(
                    land,
                    combined,
                    positions,
                    indices
                )
            }
        }
        for (const land of missing.values()) {
            const variation = PcbScene3dSolderJoints.#variation(land.pad)
            const margin = PcbScene3dSolderJoints.#margin(land, variation)
            PcbScene3dSolderDeposit.append(
                land,
                margin,
                variation,
                positions,
                indices
            )
        }
        if (!indices.length) return null
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        geometry.setIndex(indices)
        geometry.computeVertexNormals()
        const material = new THREE.MeshStandardMaterial({
            ...PcbScene3dMaterialFinish.solderProperties(),
            // Match the copper depth bias so thin solder remains visible
            // when the entire board is framed.
            polygonOffset: true,
            polygonOffsetFactor: 0,
            polygonOffsetUnits: -2
        })
        PcbScene3dSurfaceGrain.apply(material)
        const mesh = new THREE.Mesh(geometry, material)
        mesh.name = 'solder-joints'
        return mesh
    }

    /** Join partial contours without extending the shortest exposed segment. */
    static #combine(sections) {
        const merged = { ...sections.values().next().value, edges: [] }
        for (const foot of sections.values()) {
            merged.minX = Math.min(merged.minX, foot.minX)
            merged.minY = Math.min(merged.minY, foot.minY)
            merged.maxX = Math.max(merged.maxX, foot.maxX)
            merged.maxY = Math.max(merged.maxY, foot.maxY)
            merged.height = Math.min(merged.height, foot.height)
            for (const edge of foot.edges) merged.edges.push(edge)
        }
        return merged
    }

    /**
     * Stable, small changes of volume and wetting direction. Both ends of
     * the same barrel share a sample. Use board coordinates before centering
     * so changes of camera, draw order or board framing have no effect.
     * @param {object} pad Land in mils.
     * @returns {object} Mean height factor and a slight directional bias.
     */
    static #variation(pad) {
        const x = Math.round(pad.x * 100)
        const y = Math.round(pad.y * 100)
        const seed = Math.imul(x, 73856093) ^ Math.imul(y, 19349663)
        const mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b)
        const phase = ((mixed >>> 16) / 65536) * Math.PI * 2
        return {
            amount: 0.92 + (0.16 * (mixed & 65535)) / 65535,
            dx: 0.035 * Math.cos(phase),
            dy: 0.035 * Math.sin(phase)
        }
    }

    /**
     * Sample the metal above the wetting point using barycentric coordinates.
     * A high shoulder elsewhere in the mesh must never pull solder through
     * the thin, horizontal tip of a bent lead.
     * @param {object} foot Contact including its local upper triangles.
     * @param {number} x Horizontal displacement from the land center.
     * @param {number} y Vertical displacement from the land center.
     * @returns {number} Local terminal thickness above copper.
     */
    static #ceiling(foot, x, y) {
        let height = foot.height
        if (!foot.roofs) return height
        for (const [a, b, c] of foot.roofs) {
            const dx = x - a[0],
                dy = y - a[1]
            const ux = b[0] - a[0],
                uy = b[1] - a[1]
            const vx = c[0] - a[0],
                vy = c[1] - a[1]
            const det = ux * vy - uy * vx
            const u = (dx * vy - dy * vx) / det
            const v = (dy * ux - dx * uy) / det
            if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue
            const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])
            if (z > 0) height = Math.min(height, z)
        }
        return height
    }

    /** Preserve a narrow copper rim and respect mask-defined openings. */
    static #margin({ spec, pad }, variation) {
        const span = Math.min(spec.width, spec.height)
        return (
            Math.min(span * 0.017, 0.55) * (1 + (1 - variation.amount) * 3) +
            Math.max(0, -Number(pad.effectiveSolderMaskExpansion || 0))
        )
    }

    /**
     * Sweep matching rounded contours from the pad boundary to the lead.
     * The contact can be offset, for example towards the heel of a gull wing.
     * @param {object} land Exposed pad.
     * @param {object} foot Contact limits in pad axes.
     * @param {number[]} positions Vertex coordinates.
     * @param {number[]} indices Triangle corners.
     */
    static #append(land, foot, positions, indices) {
        const { spec, drill, c, s } = land
        const width = foot.maxX - foot.minX
        const depth = foot.maxY - foot.minY
        const span = Math.min(spec.width, spec.height)
        const variation = this.#variation(land.pad)
        const margin = this.#margin(land, variation)
        const halfX = spec.width / 2 - margin
        const halfY = spec.height / 2 - margin
        if (!(width > 0.1 && depth > 0.1 && halfX > 0 && halfY > 0)) return

        const first = positions.length / 3
        const sign = land.side === 'bottom' ? -1 : 1
        if (drill) {
            const count = PcbScene3dThroughHoleFillet.append(
                land,
                foot,
                margin,
                variation,
                positions
            )
            this.#stitch(
                first,
                sign,
                count,
                PcbScene3dThroughHoleFillet.stride,
                indices
            )
            return
        }

        if (foot.notch) {
            const profiles = PcbScene3dCastellation.profiles(
                land,
                foot,
                margin,
                variation
            )
            for (const profile of profiles)
                this.#arc(land, ...profile, positions)
            this.#stitch(
                first,
                sign,
                profiles.length,
                this.#STEPS + 1,
                indices,
                false
            )
            return
        }

        // A terminal can overhang the copper, but a neighboring case just
        // grazing an edge is not a contact. Avoid large bare thermal lands.
        const x0 = Math.max(foot.minX, -halfX)
        const x1 = Math.min(foot.maxX, halfX)
        const y0 = Math.max(foot.minY, -halfY)
        const y1 = Math.min(foot.maxY, halfY)
        if (
            x1 - x0 <= 0.1 ||
            y1 - y0 <= 0.1 ||
            Math.max((x1 - x0) / halfX, (y1 - y0) / halfY) < 0.36
        )
            return
        const innerX = (x1 - x0) * 0.46
        const innerY = (y1 - y0) * 0.46
        const x = (x0 + x1) / 2
        const y = (y0 + y1) / 2
        const innerRadius = Math.min(innerX, innerY) * 0.22
        const outerRadius = Math.min(
            halfX,
            halfY,
            Math.max(land.radius - margin, span * 0.17)
        )
        const gap = Math.max(0, foot.clearance || 0)
        const height = Math.min(
            (foot.height - gap) * 0.82,
            this.#MAX_RISE - gap,
            span * 0.36
        )
        if (!(height > 0.35)) return
        const count = 48
        for (let k = 0; k < count; k++) {
            const [ox, oy] = PcbScene3dSolderDeposit.contour(
                k / count,
                halfX,
                halfY,
                outerRadius
            )
            const [tx, ty] = PcbScene3dSolderDeposit.contour(
                k / count,
                innerX,
                innerY,
                innerRadius
            )
            let ix = x + tx
            let iy = y + ty
            // Keep the entire wetting curve inside circular and oval pads.
            const rx = Math.max(0, Math.abs(ix) - halfX + outerRadius)
            const ry = Math.max(0, Math.abs(iy) - halfY + outerRadius)
            const length = Math.hypot(rx, ry)
            if (length > outerRadius) {
                ix -= Math.sign(ix) * rx * (1 - outerRadius / length)
                iy -= Math.sign(iy) * ry * (1 - outerRadius / length)
            }
            const run = Math.hypot(ix - ox, iy - oy)
            const ceiling = this.#ceiling(
                foot,
                c * ix - s * iy,
                s * ix + c * iy
            )
            const scale =
                variation.amount +
                (variation.dx * ox) / halfX +
                (variation.dy * oy) / halfY
            // Bridge each lead's actual gap. A narrow land can leave
            // little room for a horizontal run beside a raised terminal.
            const thickness = Math.max(0, ceiling - gap)
            const climb = Math.min(height, run * 0.88 + 0.25, thickness * 0.76)
            const rise = gap + Math.min(thickness * 0.82, climb * scale)
            this.#arc(land, ox, oy, ix, iy, run, rise, positions)
        }
        this.#stitch(first, sign, count, this.#STEPS + 1, indices)
    }

    /**
     * Approximate the solder surface between a pad edge and a wettable
     * vertical face by a circular arc of constant sectional curvature.
     * Limit the two tangent angles to keep the surface monotone for
     * shallow toes and narrow gaps beside the contact.
     * @param {object} land Pad in board coordinates.
     * @param {number} ox Outer X.
     * @param {number} oy Outer Y.
     * @param {number} ix Inner X.
     * @param {number} iy Inner Y.
     * @param {number} run Horizontal gap.
     * @param {number} rise Height on the terminal.
     * @param {number[]} positions Vertex coordinates.
     */
    static #arc(land, ox, oy, ix, iy, run, rise, positions) {
        const { c, s } = land
        const sign = land.side === 'bottom' ? -1 : 1
        const angle = Math.atan2(rise, run)
        const turn = Math.min(0.41, angle * 0.84, (Math.PI / 2 - angle) * 0.84)
        const radius = 0.5 / Math.sin(Math.max(turn, 0.001))
        const base = Math.sqrt(radius * radius - 0.25)
        for (let i = 0; i <= this.#STEPS; i++) {
            const fraction = i / this.#STEPS
            const sag =
                Math.sqrt(radius * radius - (fraction - 0.5) ** 2) - base
            const t = fraction + (sag * rise) / Math.max(run, 0.001)
            const px = ox + (ix - ox) * t
            const py = oy + (iy - oy) * t
            // A thin wetted film rounds off the toe of long, shallow lands.
            const film = Math.min(0.75, rise * 0.24) * (1 - fraction)
            const z =
                i === 0 || !rise ? -0.035 : rise * fraction - sag * run + film
            positions.push(
                land.x + c * px - s * py,
                land.y + s * px + c * py,
                sign * (land.z + z)
            )
        }
    }

    /** Stitch successive profiles with outward winding on either board face. */
    static #stitch(first, sign, count, stride, indices, closed = true) {
        for (let i = 0; i < count - (closed ? 0 : 1); i++) {
            for (let j = 0; j < stride - 1; j++) {
                const a = first + i * stride + j
                const b = first + ((i + 1) % count) * stride + j
                if (sign > 0) indices.push(a, b, a + 1, b, b + 1, a + 1)
                else indices.push(a, a + 1, b, b, a + 1, b + 1)
            }
        }
    }
}
