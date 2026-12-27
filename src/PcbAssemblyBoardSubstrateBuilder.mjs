import { PcbAssemblyBoardHoles } from './PcbAssemblyBoardHoles.mjs'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dBoardPieces } from './PcbScene3dBoardPieces.mjs'

/**
 * Builds PCB substrate meshes, including through-board drill cutouts.
 */
export class PcbAssemblyBoardSubstrateBuilder {
    /**
     * Builds a board prism from an outer outline and available drill holes. Of
     * a board that milled ways cut into pieces it is the largest one.
     * @param {string} name Mesh name.
     * @param {number[][]} outlinePoints Board outline points in mils.
     * @param {object} sceneDescription Prepared scene description.
     * @param {number} thickness Board thickness in mils.
     * @param {number[]} color Board RGB color.
     * @returns {object | null}
     */
    static build(name, outlinePoints, sceneDescription, thickness, color) {
        return (
            PcbAssemblyBoardSubstrateBuilder.buildPieces(
                name,
                outlinePoints,
                sceneDescription,
                thickness,
                color
            )[0] || null
        )
    }

    /**
     * Builds a prism for each piece that the holes leave of a board. Formats
     * for solids expect a mesh of its own for each of them.
     * @param {string} name Mesh name.
     * @param {number[][]} outlinePoints Board outline points in mils.
     * @param {object} sceneDescription Prepared scene description.
     * @param {number} thickness Board thickness in mils.
     * @param {number[]} color Board RGB color.
     * @returns {object[]} Meshes, the largest one first.
     */
    static buildPieces(
        name,
        outlinePoints,
        sceneDescription,
        thickness,
        color
    ) {
        return PcbAssemblyBoardSubstrateBuilder.prisms(
            name,
            PcbAssemblyBoardSubstrateBuilder.resolve(
                outlinePoints,
                sceneDescription
            ),
            thickness,
            color
        )
    }

    /**
     * Builds a prism for each area of a board.
     * @param {string} name Mesh name of all prisms.
     * @param {{ outer: number[][], holes: number[][][] }[]} areas Areas in mils.
     * @param {number} thickness Board thickness in mils.
     * @param {number[]} color Board RGB color.
     * @returns {object[]}
     */
    static prisms(name, areas, thickness, color) {
        return areas.map(({ outer, holes }) =>
            PcbAssemblyMeshUtils.prismWithHoles(
                name,
                outer,
                holes,
                0,
                thickness,
                color
            )
        )
    }

    /**
     * Resolves what the holes leave of a board.
     * @param {number[][]} outlinePoints Board outline points in mils.
     * @param {object} sceneDescription Prepared scene description.
     * @returns {{ outer: number[][], holes: number[][][] }[]} Areas, the largest one first.
     */
    static resolve(outlinePoints, sceneDescription) {
        const outer = PcbAssemblyMeshUtils.cleanLoop(outlinePoints)
        if (outer.length < 3) {
            return []
        }

        const [outline, ...holes] = [
            outer,
            ...PcbAssemblyBoardHoles.loops(sceneDescription)
        ].map((loop) => loop.map(([x, y]) => ({ x, y })))
        return PcbScene3dBoardPieces.resolve(
            outline,
            holes.map((points) => ({ points }))
        ).map((piece) => {
            const [pieceOutline, ...pieceHoles] = [
                piece.outline,
                ...piece.holes.map(({ points }) => points)
            ].map((ring) => ring.map(({ x, y }) => [x, y]))
            return { outer: pieceOutline, holes: pieceHoles }
        })
    }
}
