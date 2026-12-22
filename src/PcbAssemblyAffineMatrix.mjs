/**
 * Works with matrices of three rows and four columns, written row by row. The
 * fourth row is always `0 0 0 1`.
 */
export class PcbAssemblyAffineMatrix {
    /** @type {readonly number[]} */
    static IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])

    /**
     * Multiplies two matrices.
     * @param {readonly number[]} left Left matrix.
     * @param {readonly number[]} right Right matrix.
     * @returns {number[]}
     */
    static multiply(left, right) {
        const result = []

        for (let row = 0; row < 12; row += 4) {
            for (let column = 0; column < 4; column += 1) {
                result.push(
                    left[row] * right[column] +
                        left[row + 1] * right[column + 4] +
                        left[row + 2] * right[column + 8] +
                        (column === 3 ? left[row + 3] : 0)
                )
            }
        }

        return result
    }

    /**
     * Applies a matrix to one point.
     * @param {readonly number[]} matrix Matrix.
     * @param {number[]} point Point.
     * @returns {number[]}
     */
    static transformPoint(matrix, [x, y, z]) {
        return [0, 4, 8].map(
            (row) =>
                matrix[row] * x +
                matrix[row + 1] * y +
                matrix[row + 2] * z +
                matrix[row + 3]
        )
    }

    /**
     * Resolves the determinant, which is negative when a matrix mirrors.
     * @param {readonly number[]} matrix Matrix.
     * @returns {number}
     */
    static determinant([a, b, c, , d, e, f, , g, h, i]) {
        return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    }
}
