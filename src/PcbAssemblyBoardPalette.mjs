import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'

/** Apply the preview's palette as the assembly shapes are built. */
export class PcbAssemblyBoardPalette {
    /**
     * @param {import('./PcbScene3dBoardMaterialPalette.mjs').BoardColors} colors Display overrides.
     * @param {number[]} surface Default board color.
     * @param {number[]} copper Default copper finish.
     */
    constructor(colors, surface, copper) {
        this.surface =
            PcbAssemblyBoardPalette.#linear(colors?.surfaceColor) || surface
        this.edge = PcbAssemblyBoardPalette.#linear(colors?.edgeColor)
        for (const side of ['top', 'bottom']) {
            const { tracks, fills } =
                PcbScene3dBoardMaterialPalette.coveredCopper(
                    colors ?? {},
                    side === 'bottom'
                )
            this[side] = {
                tracks: PcbAssemblyBoardPalette.#linear(tracks) || copper,
                fills: PcbAssemblyBoardPalette.#linear(fills) || copper
            }
        }
    }

    /**
     * @param {number} [rgb] Packed display sRGB.
     * @returns {number[]|null} Linear RGB or no override.
     */
    static #linear(rgb) {
        if (!PcbScene3dBoardMaterialPalette.isRgb(rgb)) return null
        return PcbAssemblyColor.fromDisplay(
            [16, 8, 0].map((shift) => ((rgb >>> shift) & 255) / 255)
        )
    }

    /**
     * A display file can use separate colors for faces and routed edges.
     * @param {object[]} boards Closed substrate meshes.
     * @returns {object[]} Each original triangle occurs exactly once.
     */
    separateEdges(boards) {
        if (!this.edge) return boards
        return boards.flatMap((mesh) => {
            const walls = []
            const planes = []
            for (const face of mesh.faces) {
                const z = mesh.vertices[face[0]][2]
                if (face.every((i) => mesh.vertices[i][2] === z))
                    planes.push(face)
                else walls.push(face)
            }
            if (!walls.length || !planes.length) return [mesh]
            return [
                { ...mesh, faces: planes },
                {
                    ...mesh,
                    name: mesh.name + '-edge',
                    color: this.edge,
                    faces: walls
                }
            ]
        })
    }
}
