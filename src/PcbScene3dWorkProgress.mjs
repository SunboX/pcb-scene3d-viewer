/** Reports completed source records without flooding worker messages. */
export class PcbScene3dWorkProgress {
    /** @param {object} scene Normalized scene. @returns {object} Estimated record counts by workload. */
    static estimate(scene) {
        const d = scene.detail || {}
        const count = (obj, keys) =>
            keys.reduce((n, key) => n + (obj?.[key]?.length || 0), 0)
        let artwork = 0
        for (const layer of [d.silkscreen, d.paste]) {
            for (const side of ['top', 'bottom'])
                artwork += count(layer?.[side], [
                    'tracks',
                    'arcs',
                    'fills',
                    'texts'
                ])
        }
        return {
            board:
                1 +
                (d.vias?.length || 0) +
                (d.pads || []).filter(
                    (pad) => pad.holeSizeMil > 0 || pad.holeDiameterMil > 0
                ).length,
            artwork: Math.max(1, artwork),
            copper: Math.max(
                1,
                count(d, ['tracks', 'arcs', 'fills', 'polygons', 'pads'])
            ),
            models: (scene.externalPlacements || []).length
        }
    }

    /** @param {object} detail Primitive collections. @param {object} options Renderer hooks. @returns {Function} Measured collection reader. */
    static forDetail(detail, options) {
        return (key) => this.items(detail?.[key] || [], key, options.onProgress)
    }

    /**
     * Iterates a measured batch. Each acknowledgement follows the consumer's work.
     * @param {Array} rows Source records.
     * @param {string} stage Operation identifier.
     * @param {Function} [report] Progress observer.
     * @returns {Iterable} Original records in processing order.
     */
    static items(rows, stage, report) {
        if (!report || !rows.length) return rows
        return this.#measure(rows, stage, report)
    }

    /** @param {Array} rows @param {string} stage @param {Function} report @returns {Generator} */
    static *#measure(rows, stage, report) {
        const total = rows.length
        const batch = Math.ceil(total / 100)
        report({ stage, completed: 0, total })
        let completed = 0
        for (const row of rows) {
            yield row
            ++completed
            if (completed % batch === 0 || completed === total) {
                report({ stage, completed, total })
            }
        }
    }
}
