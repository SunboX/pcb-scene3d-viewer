import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dMaskCoveredCopperMaterial } from './PcbScene3dMaskCoveredCopperMaterial.mjs'

/** Apply the preview's palette as the assembly shapes are built. */
export class PcbAssemblyBoardPalette {
    /** @type {{ tint: number[], outlines: PcbScene3dContourIndex[] }[]} */
    #boards

    /**
     * @param {import('./PcbScene3dBoardMaterialPalette.mjs').BoardColors} colors Display overrides.
     * @param {number[]} surface Board color where neither a display override nor the board states one.
     * @param {{ contour: object, areas: import('./PcbAssemblyAreaCut.mjs').Area[] }[]} [bodies] Boards of the scene.
     */
    constructor(colors, surface, bodies = []) {
        this.surface = surface
        this.override = PcbAssemblyBoardPalette.#linear(colors?.surfaceColor)
        this.edge = PcbAssemblyBoardPalette.#linear(colors?.edgeColor)
        for (const side of ['top', 'bottom']) {
            const { tracks, fills } =
                PcbScene3dBoardMaterialPalette.coveredCopper(
                    colors ?? {},
                    side === 'bottom'
                )
            this[side] = {
                tracks: PcbAssemblyBoardPalette.#linear(tracks),
                fills: PcbAssemblyBoardPalette.#linear(fills)
            }
        }
        this.#boards = bodies.map(({ contour, areas }) => ({
            tint: PcbAssemblyBoardPalette.#tint(this.face(contour)),
            outlines: areas.map(
                ({ outer }) =>
                    new PcbScene3dContourIndex(
                        outer.map(([x, y]) => ({ x, y }))
                    )
            )
        }))
    }

    /**
     * Resolves the face color of one board in the order of the 3D view: the
     * display override, then the solder mask of the board file.
     * @param {{ surfaceColor?: number|null }} [contour] Board contour.
     * @returns {number[]} Linear RGB.
     */
    face(contour) {
        return (
            this.override ||
            PcbAssemblyBoardPalette.#linear(contour?.surfaceColor) ||
            this.surface
        )
    }

    /**
     * Resolves the color of copper under the solder mask in the order of the 3D
     * view: the display override, then the mask of the board around it.
     * @param {'top' | 'bottom'} side Board face.
     * @param {'tracks' | 'fills'} role Kind of copper.
     * @param {number[][]} points Points of the copper.
     * @returns {number[]} Linear RGB.
     */
    covered(side, role, points) {
        return this[side][role] || this.#boardAt(points).tint
    }

    /**
     * Finds the board that copper belongs to.
     * @param {number[][]} points Points of the copper.
     * @returns {{ tint: number[] }} The first board for copper beside all of them.
     */
    #boardAt(points) {
        return (
            (this.#boards.length > 1 &&
                this.#boards.find(({ outlines }) =>
                    outlines.some((outline) =>
                        points.some(([x, y]) => outline.containsPoint(x, y))
                    )
                )) ||
            this.#boards[0] || {
                tint: PcbAssemblyBoardPalette.#tint(this.face(null))
            }
        )
    }

    /**
     * Blends a mask color with the copper below it, as the 3D view does.
     * @param {number[]} face Linear RGB of the mask.
     * @returns {number[]} Linear RGB.
     */
    static #tint(face) {
        const mask = PcbAssemblyColor.toDisplay(face).reduce(
            (packed, channel) => (packed << 8) | Math.round(channel * 255),
            0
        )
        return PcbAssemblyBoardPalette.#linear(
            PcbScene3dMaskCoveredCopperMaterial.resolveColor(mask)
        )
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
