import { PcbScene3dCopperOcclusionPlanes } from './PcbScene3dCopperOcclusionPlanes.mjs'
import { PcbScene3dPrismIndex } from './PcbScene3dPrismIndex.mjs'

/** Separate the portions of an unplated edge below each mask opening. */
export class PcbScene3dLaminateCoverage {
    static #EDGE_MATERIAL = 1

    /**
     * Both board extrusion paths emit six unindexed vertices per wall.
     * The shader treats a missing attribute as uninterrupted lacquer.
     * @param {any} THREE Three.js namespace.
     * @param {any} geometry Fresh board extrusion with plated groups assigned.
     * @param {{ top?: object[], bottom?: object[] }} openings Normalized face apertures.
     */
    static apply(THREE, geometry, openings) {
        const position = geometry?.attributes?.position
        if (
            !position?.count ||
            geometry.index ||
            !geometry.setAttribute ||
            !THREE.BufferAttribute ||
            !geometry.groups?.length
        )
            return
        const faces = [openings?.top, openings?.bottom].map((face) =>
            face?.length
                ? new PcbScene3dPrismIndex(
                      face.map(({ points }) => points),
                      {
                          exactContourCount: face.length
                      }
                  )
                : null
        )
        if (!faces.some(Boolean)) return

        const changes = []
        let extra = 0
        for (const group of geometry.groups) {
            const start = group.start
            const end = start + group.count
            group.start += extra
            if (group.materialIndex !== this.#EDGE_MATERIAL) continue
            for (let i = start; i + 5 < end; i += 6) {
                const spans = this.#spans(position.array, 3 * i, faces)
                if (!spans) continue
                changes.push({ index: i, target: i + extra, spans })
                const added = 6 * (spans.length - 1)
                extra += added
                group.count += added
            }
        }
        if (!changes.length) return
        const count = position.count + extra
        if (extra) this.#split(THREE, geometry, changes, count)
        const values = new Uint8Array(2 * count).fill(255)
        for (const { target, spans } of changes) {
            let k = target * 2
            for (const { top, bottom } of spans) {
                for (let i = 0; i < 6; ++i) {
                    values[k++] = top
                    values[k++] = bottom
                }
            }
        }
        geometry.setAttribute(
            'laminateCoverage',
            new THREE.BufferAttribute(values, 2, true)
        )
    }

    /**
     * Sweep entry and exit events from both sides. Adjacent spans of equal
     * coverage merge, including overlaps and decomposed concave apertures.
     * @param {Float32Array} points Positions of the extrusion.
     * @param {number} offset Beginning of a wall in the position buffer.
     * @param {Array<PcbScene3dPrismIndex|null>} faces Top and bottom masks.
     * @returns {object[]|null} Constant-coverage spans along the wall.
     */
    static #spans(points, offset, faces) {
        const ax = points[offset],
            ay = points[offset + 1]
        const bx = points[offset + 3],
            by = points[offset + 4]
        const bounds = {
            minX: Math.min(ax, bx),
            maxX: Math.max(ax, bx),
            minY: Math.min(ay, by),
            maxY: Math.max(ay, by)
        }
        const events = []
        for (let side = 0; side < 2; ++side) {
            if (!faces[side]) continue
            for (const { planes } of faces[side].near(bounds)) {
                let enter = 0,
                    leave = 1
                for (
                    let p = 0;
                    p < planes.length && enter < leave;
                    p += PcbScene3dCopperOcclusionPlanes.PLANE_LENGTH
                ) {
                    const x = planes[p],
                        y = planes[p + 1]
                    const a = x * ax + y * ay - planes[p + 2]
                    const b = x * bx + y * by - planes[p + 2]
                    if (a < 0 && b < 0) {
                        leave = 0
                    } else if (a < 0) {
                        enter = Math.max(enter, a / (a - b))
                    } else if (b < 0) {
                        leave = Math.min(leave, a / (a - b))
                    } else if (
                        a === 0 &&
                        b === 0 &&
                        y * (bx - ax) < x * (by - ay)
                    ) {
                        // Only the left of the directed wall lies within the board.
                        leave = 0
                    }
                }
                if (enter < leave)
                    events.push([enter, side, 1], [leave, side, -1])
            }
        }
        if (!events.length) return null
        events.sort((a, b) => a[0] - b[0])
        events.push([1, 0, 0])
        const depth = [0, 0]
        const spans = []
        let from = 0
        for (const [to, side, delta] of events) {
            if (to - from > 1e-10) {
                const top = depth[0] ? 0 : 255
                const bottom = depth[1] ? 0 : 255
                const last = spans.at(-1)
                if (last?.top === top && last.bottom === bottom) last.to = to
                else spans.push({ from, to, top, bottom })
            }
            depth[side] += delta
            from = to
        }
        return spans
    }

    /**
     * Subdivide only the changed wall quads. Attributes at both heights use
     * the same fractions so positions, UVs and normals stay aligned.
     * @param {any} THREE Three.js namespace.
     * @param {any} geometry Non-indexed extrusion.
     * @param {object[]} changes Walls intersected by openings.
     * @param {number} count Final vertex count.
     */
    static #split(THREE, geometry, changes, count) {
        for (const [name, attribute] of Object.entries(geometry.attributes)) {
            const { array, itemSize: size, normalized } = attribute
            const result = new array.constructor(count * size)
            let cursor = 0,
                out = 0
            for (const { index, spans } of changes) {
                if (spans.length === 1) continue
                const start = index * size
                result.set(array.subarray(cursor, start), out)
                out += start - cursor
                for (const { from, to } of spans) {
                    // Lower A, lower B, upper A, lower B, upper B, upper A.
                    for (let v = 0; v < 6; ++v) {
                        const t = v === 0 || v === 2 || v === 5 ? from : to
                        const upper = v === 2 || v >= 4
                        const a = start + (upper ? 2 * size : 0)
                        const b = start + (upper ? 4 * size : size)
                        for (let c = 0; c < size; ++c) {
                            result[out++] =
                                (1 - t) * array[a + c] + t * array[b + c]
                        }
                    }
                }
                cursor = start + 6 * size
            }
            result.set(array.subarray(cursor), out)
            geometry.setAttribute(
                name,
                new THREE.BufferAttribute(result, size, normalized)
            )
        }
    }
}
