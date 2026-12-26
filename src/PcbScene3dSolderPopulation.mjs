/** Decides when a footprint can supply a joint missing from the solid model. */
export class PcbScene3dSolderPopulation {
    /** Exclude mechanical features, test targets, and explicitly omitted parts. */
    static excluded(entry) {
        return Boolean(
            entry?.doNotPopulate ||
            entry?.dnp ||
            entry?.dns ||
            entry?.do_not_place ||
            entry?.do_not_populate ||
            entry?.populated === false ||
            entry?.isSolderMaskOnly ||
            entry?.isTestPoint ||
            entry?.testPoint ||
            entry?.isFiducial ||
            entry?.isMechanical ||
            entry?.isMountingHole ||
            entry?.body?.family === 'test-point' ||
            Number(entry?.bodyOpacity ?? entry?.geometry?.bodyOpacity ?? 1) < 1
        )
    }

    /** A terminal can legitimately be unconnected, including IC pins. */
    static #connected(pad) {
        return (
            (Number.isInteger(pad.netIndex) && pad.netIndex >= 0) ||
            Boolean(pad.netName)
        )
    }

    /**
     * Find the component's exposed terminals, keeping the two faces of a
     * plated barrel together. Extra metal around a mounting hole can appear
     * as undrilled multi-layer pads with a paste opening on both sides.
     * @param {object[]} lands Indexed copper faces for one owner.
     * @param {'top'|'bottom'} side Mounted face.
     * @returns {object[]} Candidates for footprint-based solder.
     */
    static terminals(lands, side) {
        const candidates = []
        const names = new Map()
        const physical = new Set()
        for (const land of lands) {
            const { pad, spec, drill } = land
            if (this.excluded(pad)) continue
            const name = String(pad.name ?? '').trim()
            const wired = this.#connected(pad)
            if (spec.hasHole) {
                if (
                    !drill ||
                    pad.isPlated === false ||
                    !(
                        drill.diameter > 0 &&
                        Math.min(spec.width, spec.height) > drill.diameter
                    ) ||
                    (!name && !wired && pad.isPlated !== true)
                )
                    continue
            } else {
                if (land.side !== side) continue
                const paste =
                    side === 'top'
                        ? pad.hasTopPasteMaskOpening
                        : pad.hasBottomPasteMaskOpening
                if (
                    paste === false ||
                    (!name && !wired && !paste) ||
                    (pad.hasTopPasteMaskOpening &&
                        pad.hasBottomPasteMaskOpening)
                )
                    continue
            }
            candidates.push(land)
            if (!physical.has(pad)) {
                physical.add(pad)
                if (name) names.set(name, (names.get(name) || 0) + 1)
            }
        }

        // Detached registration dots can be part of the footprint itself.
        // Look for repeated, netless circles outside the terminal field.
        // A genuine array of circular contacts must remain intact.
        const dots = new Set()
        const field = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        for (const land of candidates) {
            const { pad, spec, bounds } = land
            if (
                !spec.hasHole &&
                spec.kind === 'circle' &&
                !this.#connected(pad)
            ) {
                if (physical.size === 1) return []
                if (names.get(String(pad.name ?? '').trim()) > 1) {
                    dots.add(land)
                    continue
                }
            }
            field.minX = Math.min(field.minX, bounds.minX)
            field.minY = Math.min(field.minY, bounds.minY)
            field.maxX = Math.max(field.maxX, bounds.maxX)
            field.maxY = Math.max(field.maxY, bounds.maxY)
        }
        if (!dots.size || dots.size === candidates.length) return candidates
        return candidates.filter(
            (land) =>
                !dots.has(land) ||
                (land.x >= field.minX && land.x <= field.maxX) ||
                (land.y >= field.minY && land.y <= field.maxY)
        )
    }
}
