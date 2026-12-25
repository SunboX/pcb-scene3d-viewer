/**
 * Measures the box around outlines.
 */
export class PcbScene3dOutlineBounds {
    /**
     * Resolves the common bounds of outlines. An arc between two points can
     * bulge out of them, so its whole circle counts.
     * @param {{ x: number, y: number, isArc?: boolean, centerX?: number, centerY?: number, radius?: number }[][]} outlines Outlines.
     * @param {number} [margin] Room around them.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }} Not finite without any point.
     */
    static resolve(outlines, margin = 0) {
        const bounds = {
            minX: Infinity,
            maxX: -Infinity,
            minY: Infinity,
            maxY: -Infinity
        }
        const include = (x, y, reach) => {
            bounds.minX = Math.min(bounds.minX, x - reach)
            bounds.maxX = Math.max(bounds.maxX, x + reach)
            bounds.minY = Math.min(bounds.minY, y - reach)
            bounds.maxY = Math.max(bounds.maxY, y + reach)
        }
        for (const outline of outlines) {
            for (const point of outline) {
                include(point.x, point.y, margin)
                if (point.isArc && Number(point.radius) > 0) {
                    include(
                        Number(point.centerX) || 0,
                        Number(point.centerY) || 0,
                        Number(point.radius) + margin
                    )
                }
            }
        }
        return bounds
    }
}
