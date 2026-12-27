import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dDetailCoordinateNormalizer } from './PcbScene3dDetailCoordinateNormalizer.mjs'
import { PcbScene3dDrillPathFactory } from './PcbScene3dDrillPathFactory.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
import { PcbScene3dPadSurfaceStack } from './PcbScene3dPadSurfaceStack.mjs'
import { PcbScene3dPreparedPolygon } from './PcbScene3dPreparedPolygon.mjs'

/** Finds exposed lands beneath model terminals in the centered board frame. */
export class PcbScene3dContactPads {
    #scene
    #drillLookup
    #faces = new Map()
    #owners = new Map()

    /** @param {object} sceneDescription Normalized scene in mils. */
    constructor(sceneDescription) {
        this.#scene = sceneDescription
    }

    /**
     * Use the same land objects for geometry matching and footprint completion.
     * Both faces of a plated barrel refer to the same physical pad.
     * @param {number} index Component index.
     * @returns {object[]} All visible copper faces of that owner.
     */
    owned(index) {
        if (!Number.isInteger(index) || index < 0) return []
        for (const side of ['top', 'bottom']) {
            if (!this.#faces.has(side)) this.#faces.set(side, this.#index(side))
        }
        return this.#owners.get(index) || []
    }

    /**
     * Tests only the footprint. The caller checks the mounting height.
     * @param {import('three').Box3} box Candidate model part in board coordinates.
     * @param {'top' | 'bottom'} side Mounting face.
     * @returns {boolean}
     */
    matches(box, side) {
        return this.match(box, side) !== null
    }

    /**
     * Lists the lands whose bounds touch the projected box, before checking
     * individual contours or the size of the contact.
     * @param {import('three').Box3} box Candidate model part in board coordinates.
     * @param {'top' | 'bottom'} side Mounting face.
     * @returns {object[]} Indexed lands in centered board coordinates.
     */
    query(box, side) {
        const { min, max } = box
        const width = max.x - min.x
        const depth = max.y - min.y
        if (!(width >= 0 && depth >= 0 && Number.isFinite(width + depth)))
            return []

        if (!this.#faces.has(side)) this.#faces.set(side, this.#index(side))
        const bounds = { minX: min.x, maxX: max.x, minY: min.y, maxY: max.y }
        return this.#faces.get(side).query(bounds)
    }

    /**
     * Finds the nearest fitting land, preferring the uppermost of stacked
     * faces that share a center. The returned height is positive on both sides.
     * @param {import('three').Box3} box Candidate model part in board coordinates.
     * @param {'top' | 'bottom'} side Mounting face.
     * @returns {object | null} Matched land with original pad and face geometry.
     */
    match(box, side) {
        const { min, max } = box
        const width = max.x - min.x
        const depth = max.y - min.y
        let nearest = null
        let distance = Infinity
        for (const pad of this.query(box, side)) {
            const ratioX = width / (pad.bounds.maxX - pad.bounds.minX)
            const ratioY = depth / (pad.bounds.maxY - pad.bounds.minY)
            // Bent leads can stretch well beyond one end of the land. A whole
            // housing spanning several lands is too broad or long to be a lead.
            if (Math.max(ratioX, ratioY) > 3 || ratioX * ratioY > 1.8) continue

            // Probe towards the pad, inset from the ends to ignore a body
            // that only grazes a neighboring land.
            const x = Math.max(
                min.x + width * 0.2,
                Math.min(pad.x, max.x - width * 0.2)
            )
            const y = Math.max(
                min.y + depth * 0.2,
                Math.min(pad.y, max.y - depth * 0.2)
            )
            if (!PcbScene3dContactPads.#contains(pad, x - pad.x, y - pad.y))
                continue
            const separation = Math.hypot(
                min.x + width / 2 - pad.x,
                min.y + depth / 2 - pad.y
            )
            if (
                !nearest ||
                separation < distance ||
                (separation === distance && pad.z > nearest.z)
            ) {
                nearest = pad
                distance = separation
            }
        }
        return nearest
    }

    /**
     * Builds each face on first use. Drill-only holes have no copper annulus.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {PcbScene3dAabbIndex}
     */
    #index(side) {
        const normalize = PcbScene3dDetailCoordinateNormalizer.create(
            this.#scene
        )
        const entries = []
        const pads = this.#scene?.detail?.pads
        this.#drillLookup ??= PcbScene3dPadFactory.drillLookup(pads)
        const stack = new PcbScene3dPadSurfaceStack()
        for (const pad of Array.isArray(pads) ? pads : []) {
            if (!PcbScene3dPadFactory.hasVisibleSurface(pad, side)) continue
            const spec = PcbScene3dPadFactory.resolvePadSurfaceSpec(pad, side)
            const point = normalize(pad.x, pad.y)
            const angle = (Number(pad.rotation || 0) * Math.PI) / 180
            const c = Math.cos(angle)
            const s = Math.sin(angle)
            const x = point.x + c * spec.offsetX - s * spec.offsetY
            const y = point.y + s * spec.offsetX + c * spec.offsetY
            const radius =
                spec.kind === 'circle' ? spec.radius : spec.cornerRadius
            const halfX = spec.width / 2 - radius
            const halfY = spec.height / 2 - radius
            const dx = Math.abs(c) * halfX + Math.abs(s) * halfY + radius
            const dy = Math.abs(s) * halfX + Math.abs(c) * halfY + radius
            if (![x, y, dx, dy].every(Number.isFinite)) continue
            // Replay every visible pad in drawing order. The board frame
            // already undoes the underside mirror used while building meshes.
            const lift = stack.resolveLift(point, pad, spec, false)
            if (
                spec.hasHole &&
                Math.max(spec.width, spec.height) <= spec.holeDiameter &&
                !pad.isPlated
            )
                continue
            const [drill] = spec.hasHole
                ? PcbScene3dDrillPathFactory.resolveBoardDrillSpecs({
                      pads: [pad]
                  })
                : []
            const regions = spec.regions?.map((loops) =>
                loops.map(
                    (loop) =>
                        new PcbScene3dPreparedPolygon(
                            loop.map(([x, y]) => ({ x, y }))
                        )
                )
            )
            entries.push({
                pad,
                spec,
                drillLookup: this.#drillLookup,
                side,
                z: PcbScene3dPadFactory.surfaceZ(this.#scene.board, lift),
                drill: drill
                    ? { ...drill, ...normalize(drill.x, drill.y) }
                    : null,
                x,
                y,
                c,
                s,
                halfX,
                halfY,
                radius,
                regions,
                bounds: {
                    minX: x - dx,
                    maxX: x + dx,
                    minY: y - dy,
                    maxY: y + dy
                }
            })
        }
        for (const land of entries) {
            const index = land.pad.componentIndex
            if (!Number.isInteger(index) || index < 0) continue
            if (!this.#owners.has(index)) this.#owners.set(index, [])
            this.#owners.get(index).push(land)
        }
        return new PcbScene3dAabbIndex(entries)
    }

    /**
     * Checks the probe in the unturned axes of the copper, including custom
     * outlines. The bore of a plated pad is where its pin belongs.
     * @param {object} pad Indexed land.
     * @param {number} dx Probe relative to the land center.
     * @param {number} dy Probe relative to the land center.
     * @returns {boolean}
     */
    static #contains(pad, dx, dy) {
        const x = dx * pad.c + dy * pad.s
        const y = dy * pad.c - dx * pad.s
        if (pad.regions) {
            const point = { x, y }
            return pad.regions.some(
                ([outer, ...holes]) =>
                    outer.containsPointOrBoundary(point) &&
                    !holes.some((hole) => hole.containsPointStrict(point))
            )
        }
        return (
            Math.hypot(
                Math.max(0, Math.abs(x) - pad.halfX),
                Math.max(0, Math.abs(y) - pad.halfY)
            ) <=
            pad.radius + 0.001
        )
    }
}
