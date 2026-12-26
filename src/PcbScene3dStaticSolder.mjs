import { PcbScene3dSolderPopulation } from './PcbScene3dSolderPopulation.mjs'
import { PcbScene3dSolderJoints } from './PcbScene3dSolderJoints.mjs'

/** Infers terminal footprints for simple packages drawn as a single solid. */
export class PcbScene3dStaticSolder {
    #pads
    static #SEAT = 3

    /** @param {import('./PcbScene3dContactPads.mjs').PcbScene3dContactPads} pads Shared land index. */
    constructor(pads) {
        this.#pads = pads
    }

    /**
     * Read the actual mount rig so rotated, off-center and underside outlines
     * are compared in exactly the same board frame as the copper.
     * @param {any} THREE Three.js namespace.
     * @param {object} body Detached static body in its original pose.
     * @param {PcbScene3dSolderJoints} joints Shared joints for the placement.
     * @param {number} index Verified component index for the placement.
     */
    collect(THREE, { placement, adjustmentGroup }, joints, index) {
        const side = String(placement.mountSide || 'top').toLowerCase()
        const geometry = placement.geometry
        if (
            geometry?.kind !== 'extruded-polygon' ||
            !Array.isArray(geometry.verticesMil) ||
            geometry.verticesMil.length < 4 ||
            !adjustmentGroup.updateWorldMatrix
        )
            return

        adjustmentGroup.updateWorldMatrix(true, false)
        const points = geometry.verticesMil.map(({ x, y }) =>
            new THREE.Vector3(x, y, 0).applyMatrix4(adjustmentGroup.matrixWorld)
        )
        const halfHeight = geometry.heightMil / 2
        const middle = (side === 'bottom' ? -1 : 1) * points[0].z
        const base = middle - halfHeight
        if (!Number.isFinite(base)) return

        const frame = PcbScene3dStaticSolder.#frame(points)
        if (!frame) return

        const rows = [
            [[], []],
            [[], []]
        ]
        const box = new THREE.Box3().setFromPoints(points)
        for (const land of this.#pads.query(box, side)) {
            if (
                land.pad.componentIndex !== index ||
                land.spec.hasHole ||
                land.spec.kind === 'polygon' ||
                PcbScene3dSolderPopulation.excluded(land.pad)
            )
                continue
            const edge = PcbScene3dStaticSolder.#edge(land, frame)
            if (edge) rows[edge.axis][edge.row].push(edge)
        }

        // Qualify each opposing pair independently. A row on the next side
        // of a package must not invalidate contacts on the preceding side.
        const footprints = new Map()
        const declared = Number(geometry.standoffHeightMil)
        for (const [axis, pair] of rows.entries()) {
            if (!PcbScene3dStaticSolder.#paired(pair, frame.half[1 - axis]))
                continue
            for (const { land, wall } of pair.flat()) {
                const gap = base - land.z
                // A specified standoff can leave a taller, regular row
                // above the copper. Do not follow a floating solid there.
                if (
                    Math.abs(gap) > PcbScene3dStaticSolder.#SEAT + 1e-6 &&
                    !(
                        pair[0].length > 1 &&
                        gap > 0 &&
                        gap < PcbScene3dSolderJoints.reach &&
                        gap <= declared + 1e-6 &&
                        declared - gap <= PcbScene3dStaticSolder.#SEAT
                    )
                )
                    continue
                const bounds = PcbScene3dSolderJoints.include(
                    footprints,
                    land,
                    wall.points
                )
                const { width, height } = land.spec
                bounds.minX = Math.max(bounds.minX, -width / 2)
                bounds.maxX = Math.min(bounds.maxX, width / 2)
                bounds.minY = Math.max(bounds.minY, -height / 2)
                bounds.maxY = Math.min(bounds.maxY, height / 2)
                bounds.clearance = gap
                joints.addFoot(
                    land,
                    bounds,
                    middle + halfHeight - land.z,
                    undefined,
                    true
                )
            }
        }
    }

    /**
     * Find the four straight side walls of a package in its own axes. A
     * repeated closing point, a split edge and a clipped pin-one corner
     * do not change the body axes. Keep only the straight portion at a bevel.
     * @param {any[]} points Outline in board coordinates.
     * @returns {object|null} Oriented frame with usable contact spans.
     */
    static #frame(points) {
        const u = points[0].clone().set(0, 0, 0)
        let previous = points.at(-1)
        for (const point of points) {
            if (point.distanceToSquared(previous) > u.lengthSq())
                u.subVectors(point, previous)
            previous = point
        }
        u.normalize()
        const axes = [u, u.clone().set(-u.y, u.x, 0)]
        const min = [Infinity, Infinity]
        const max = [-Infinity, -Infinity]
        const projected = points.map((point) =>
            axes.map((axis, i) => {
                const value = point.dot(axis)
                min[i] = Math.min(min[i], value)
                max[i] = Math.max(max[i], value)
                return value
            })
        )
        const half = min.map((v, i) => (max[i] - v) / 2)
        // The source may round each endpoint independently. Allow the
        // opposite wall to drift by one percent of the shorter full side.
        const tolerance = 2 * Math.min(...half) * 0.01
        if (!(tolerance > 0)) return null
        const center = min.map((v, i) => v + half[i])
        const walls = axes.map(() =>
            [0, 1].map(() => ({ start: Infinity, end: -Infinity }))
        )
        for (const point of projected) {
            let outer = false
            for (const i of [0, 1]) {
                const offset = point[i] - center[i]
                if (Math.abs(offset) < half[i] - tolerance) continue
                outer = true
                const wall = walls[i][offset < 0 ? 0 : 1]
                const along = point[1 - i] - center[1 - i]
                wall.start = Math.min(wall.start, along)
                wall.end = Math.max(wall.end, along)
            }
            if (!outer) return null
        }
        const origin = u
            .clone()
            .multiplyScalar(center[0])
            .addScaledVector(axes[1], center[1])
        for (const [i, pair] of walls.entries()) {
            for (const [row, wall] of pair.entries()) {
                if (wall.start >= 0 || wall.end <= 0) return null
                const depth = row ? half[i] : -half[i]
                wall.points = [wall.start, wall.end].flatMap((t) => {
                    const mid = origin.clone().addScaledVector(axes[1 - i], t)
                    return [mid, mid.clone().addScaledVector(axes[i], depth)]
                })
            }
        }
        return { axes, half, center, walls }
    }

    /**
     * A pad straddling a corner may touch two walls. In that case the
     * longer dimension of the pad points across its terminal row.
     * @param {object} land Exposed surface pad.
     * @param {object} frame Oriented package in board coordinates.
     * @returns {object|null} Position on a matching edge.
     */
    static #edge(land, { axes, center, half, walls }) {
        const { x, y, c, s, spec } = land
        const parallel = Math.abs(axes[0].x * c + axes[0].y * s)
        const perpendicular = Math.abs(axes[0].y * c - axes[0].x * s)
        if (Math.min(parallel, perpendicular) > 0.01) return null
        const sizes =
            parallel > perpendicular
                ? [spec.width, spec.height]
                : [spec.height, spec.width]
        const offsets = axes.map(
            ({ x: dx, y: dy }, i) => x * dx + y * dy - center[i]
        )
        for (const axis of sizes[0] >= sizes[1] ? [0, 1] : [1, 0]) {
            const distance = Math.abs(offsets[axis])
            const along = offsets[1 - axis]
            const row = offsets[axis] < 0 ? 0 : 1
            const wall = walls[axis][row]
            const width = sizes[1 - axis]
            const overlap =
                Math.min(wall.end, along + width / 2) -
                Math.max(wall.start, along - width / 2)
            if (
                distance > sizes[axis] / 2 &&
                Math.abs(distance - half[axis]) <= sizes[axis] * 0.45 &&
                overlap >= Math.min(width, wall.end - wall.start) * 0.4
            )
                return { land, axis, row, along, width, wall }
        }
        return null
    }

    /**
     * Reject incidental edge contacts on broad housings, stacked pads and
     * rows that do not face each other.
     * @param {object[][]} rows Opposing pad candidates.
     * @param {number} half Half length of the body edge.
     * @returns {boolean}
     */
    static #paired(rows, half) {
        const [a, b] = rows
        if (!a.length || a.length !== b.length) return false
        for (const row of rows) {
            row.sort((p, q) => p.along - q.along)
            const start = row[0].along - row[0].width / 2
            const end = row.at(-1).along + row.at(-1).width / 2
            if (start > -half / 3 || end < half / 3) return false
            for (let i = 1; i < row.length; i++) {
                if (
                    row[i].along - row[i - 1].along <
                    (row[i].width + row[i - 1].width) * 0.49
                )
                    return false
            }
        }
        return a.every(
            ({ along, width }, i) =>
                Math.abs(along - b[i].along) <= Math.min(width, b[i].width) / 2
        )
    }
}
