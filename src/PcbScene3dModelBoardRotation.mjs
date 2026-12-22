const DEGREES = 180 / Math.PI
const EPSILON = 1e-9

/**
 * Splits the rotation that a CircuitJSON row states for a model into the parts
 * that a placement knows: the side of the board, the turn on the board, and a
 * tilt for everything else.
 *
 * CircuitJSON states the whole position of a model in the axes of the board,
 * right-handed with `z` out of the top side. The angles are intrinsic `XYZ`
 * degrees, so the matrix is `Rx * Ry * Rz` and a point turns around `z` first.
 * A part on the bottom side is already turned over by its angles.
 */
export class PcbScene3dModelBoardRotation {
    /**
     * Resolves how a CAD row turns its model on the board. Rows that count `y`
     * down come from the toolkits for KiCad and Altium Designer. They state
     * only the turn of the part here and leave the side to the layer. Without a
     * stated rotation a model follows its part.
     * @param {object} cadComponent CAD component element.
     * @param {object | undefined} component PCB component element.
     * @param {string} mountSide Side of the board.
     * @param {'up' | 'down' | undefined} yAxis Direction in which the rows count `y`.
     * @returns {{ rotationDeg: number, tiltDeg?: { x: number, y: number, z: number } }}
     */
    static ofRow(cadComponent, component, mountSide, yAxis) {
        const rotation = cadComponent?.rotation
        if (yAxis === 'up' && rotation && typeof rotation === 'object') {
            return PcbScene3dModelBoardRotation.split(rotation, mountSide)
        }

        return {
            rotationDeg: Number(
                rotation?.z ??
                    cadComponent?.rotationDeg ??
                    rotation ??
                    component?.rotation ??
                    component?.ccw_rotation ??
                    0
            )
        }
    }

    /**
     * Splits a rotation so that turning by `tiltDeg`, turning over on the
     * bottom side and turning by `rotationDeg` gives the stated position.
     * @param {{ x?: number, y?: number, z?: number }} rotation Intrinsic `XYZ` angles in degrees.
     * @param {string | undefined} mountSide Side of the board.
     * @returns {{ rotationDeg: number, tiltDeg?: { x: number, y: number, z: number } }}
     */
    static split(rotation, mountSide) {
        const stated = PcbScene3dModelBoardRotation.matrix(rotation)
        const turn = PcbScene3dModelBoardRotation.#turn(stated)
        const side = String(mountSide || 'top').toLowerCase()
        const flip = side === 'bottom' ? -1 : 1
        const cos = Math.cos(turn)
        const sin = Math.sin(turn)
        const [first, second, third] = stated
        const tilt = [
            first.map((value, column) => value * cos + second[column] * sin),
            first.map(
                (value, column) => (second[column] * cos - value * sin) * flip
            ),
            third.map((value) => value * flip)
        ]
        const isTilted = tilt.some((row, index) =>
            row.some(
                (value, column) =>
                    Math.abs(value - (index === column ? 1 : 0)) > EPSILON
            )
        )

        return {
            rotationDeg: PcbScene3dModelBoardRotation.#degrees(turn),
            ...(isTilted
                ? { tiltDeg: PcbScene3dModelBoardRotation.#angles(tilt) }
                : {})
        }
    }

    /**
     * Builds the matrix of intrinsic `XYZ` angles, row by row.
     * @param {{ x?: number, y?: number, z?: number } | null | undefined} rotation Angles in degrees.
     * @returns {number[][]}
     */
    static matrix(rotation) {
        const [x, y, z] = ['x', 'y', 'z'].map(
            (axis) => (Number(rotation?.[axis]) || 0) / DEGREES
        )
        const [sinX, sinY, sinZ] = [x, y, z].map(Math.sin)
        const [cosX, cosY, cosZ] = [x, y, z].map(Math.cos)

        return [
            [cosY * cosZ, -cosY * sinZ, sinY],
            [
                cosX * sinZ + sinX * sinY * cosZ,
                cosX * cosZ - sinX * sinY * sinZ,
                -sinX * cosY
            ],
            [
                sinX * sinZ - cosX * sinY * cosZ,
                sinX * cosZ + cosX * sinY * sinZ,
                cosX * cosY
            ]
        ]
    }

    /**
     * Turns a point by a matrix.
     * @param {number[][]} matrix Matrix, row by row.
     * @param {{ x: number, y: number, z: number }} point Point.
     * @returns {{ x: number, y: number, z: number }}
     */
    static apply(matrix, point) {
        const [x, y, z] = matrix.map(
            (row) => row[0] * point.x + row[1] * point.y + row[2] * point.z
        )

        return { x, y, z }
    }

    /**
     * Resolves how far a model is turned on the board: the direction of its
     * `x` axis as seen from the top. When that axis points straight up or down,
     * the `y` axis tells it.
     * @param {number[][]} matrix Matrix, row by row.
     * @returns {number} Angle in radians.
     */
    static #turn(matrix) {
        const [[xx, xy], [yx, yy]] = matrix

        return Math.hypot(xx, yx) > EPSILON
            ? Math.atan2(yx, xx)
            : Math.atan2(-xy, yy)
    }

    /**
     * Resolves the intrinsic `XYZ` angles of a matrix.
     * @param {number[][]} matrix Matrix, row by row.
     * @returns {{ x: number, y: number, z: number }} Angles in degrees.
     */
    static #angles(matrix) {
        const [[xx, xy, xz], [, yy, yz], [, zy, zz]] = matrix
        // With `x` and `z` on one line only their sum counts.
        const isLocked = Math.hypot(xx, xy) < EPSILON

        return {
            x: PcbScene3dModelBoardRotation.#degrees(
                isLocked ? Math.atan2(zy, yy) : Math.atan2(-yz, zz)
            ),
            y: PcbScene3dModelBoardRotation.#degrees(
                Math.atan2(xz, Math.hypot(xx, xy))
            ),
            z: PcbScene3dModelBoardRotation.#degrees(
                isLocked ? 0 : Math.atan2(-xy, xx)
            )
        }
    }

    /**
     * Converts an angle to degrees without the remains of the calculation.
     * @param {number} radians Angle in radians.
     * @returns {number}
     */
    static #degrees(radians) {
        return Number((radians * DEGREES).toFixed(9)) || 0
    }
}
