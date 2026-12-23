/**
 * Tells where pads and holes reach on the board.
 */
export class PcbScene3dPadCorners {
    /**
     * Resolves conservative board-space corners for one pad.
     * @param {object} pad Pad record.
     * @returns {{ x: number, y: number }[]} Empty for pads without a size.
     */
    static resolve(pad) {
        const x = Number(pad?.x)
        const y = Number(pad?.y)
        const width = PcbScene3dPadCorners.#maxPositive([
            pad?.sizeTopX,
            pad?.sizeMidX,
            pad?.sizeBottomX,
            pad?.holeDiameter
        ])
        const height = PcbScene3dPadCorners.#maxPositive([
            pad?.sizeTopY,
            pad?.sizeMidY,
            pad?.sizeBottomY,
            pad?.holeDiameter
        ])
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !(width > 0) ||
            !(height > 0)
        ) {
            return []
        }

        const offsetX = Number(pad?.offsetTopX ?? pad?.offsetBottomX ?? 0) || 0
        const offsetY = Number(pad?.offsetTopY ?? pad?.offsetBottomY ?? 0) || 0
        const angle = (Number(pad?.rotation || 0) * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)

        return [
            { x: -width / 2 + offsetX, y: -height / 2 + offsetY },
            { x: width / 2 + offsetX, y: -height / 2 + offsetY },
            { x: width / 2 + offsetX, y: height / 2 + offsetY },
            { x: -width / 2 + offsetX, y: height / 2 + offsetY }
        ].map((corner) => ({
            x: x + corner.x * cos - corner.y * sin,
            y: y + corner.x * sin + corner.y * cos
        }))
    }

    /**
     * Resolves the maximum positive finite value from a candidate list.
     * @param {unknown[]} values Candidate values.
     * @returns {number}
     */
    static #maxPositive(values) {
        return Math.max(
            0,
            ...values
                .map((value) => Number(value))
                .filter((value) => Number.isFinite(value) && value > 0)
        )
    }
}
