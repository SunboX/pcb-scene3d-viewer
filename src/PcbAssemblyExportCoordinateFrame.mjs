const MIL_TO_MM = 0.0254
const MM_PER_METER = 1000

/**
 * Maps internal PCB Z-up mesh coordinates into the exported viewer frame.
 */
export class PcbAssemblyExportCoordinateFrame {
    /**
     * Converts one internal vertex from mils into exported millimetres.
     * @param {number[]} vertex Internal mesh vertex in mils.
     * @returns {number[]}
     */
    static vertexMilToMm(vertex) {
        const x = Number(vertex?.[0] || 0)
        const y = Number(vertex?.[1] || 0)
        const z = Number(vertex?.[2] || 0)

        return [x * MIL_TO_MM, z * MIL_TO_MM, -y * MIL_TO_MM]
    }

    /**
     * Converts one internal vertex from mils into meters, the unit of glTF.
     * @param {number[]} vertex Internal mesh vertex in mils.
     * @returns {number[]}
     */
    static vertexMilToMeters(vertex) {
        return PcbAssemblyExportCoordinateFrame.vertexMilToMm(vertex).map(
            (value) => value / MM_PER_METER
        )
    }

    /**
     * Converts one vertex of a `y`-up file in meters, as glTF defines it, into
     * an internal vertex in mils.
     * @param {number[]} vertex File vertex in meters.
     * @returns {number[]}
     */
    static vertexMetersToMil(vertex) {
        const [x, y, z] = [0, 1, 2].map(
            (axis) => (Number(vertex?.[axis] || 0) * MM_PER_METER) / MIL_TO_MM
        )

        return [x, -z, y]
    }
}
