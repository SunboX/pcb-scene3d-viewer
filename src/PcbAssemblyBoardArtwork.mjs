import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'

const BOARD_MESH_NAME = /^board(?:-\d+)?$/u
const TEXT_MESH_NAME = /^(?:copper|silkscreen)-(top|bottom)-text-/u

/**
 * Puts pictures of the board faces onto the exported board.
 *
 * Both pictures cover the area of the board and are drawn as seen from the
 * top, with the north of the board at their upper edge. The picture of the
 * bottom is therefore seen through the board. It reads the right way round on
 * the exported bottom face.
 */
export class PcbAssemblyBoardArtwork {
    /**
     * Resolves the area that both pictures have to cover, in the axes of the
     * scene.
     * @param {{ board?: object, yAxis?: string, coordinateSystem?: string } | null | undefined} sceneDescription Prepared scene description.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number, widthMil: number, heightMil: number, yAxis: 'up' | 'down' } | null} Area in mils, or `null` for a scene without a board size.
     */
    static area(sceneDescription) {
        const board = sceneDescription?.board || {}
        const widthMil = Number(board.widthMil)
        const heightMil = Number(board.heightMil)
        if (!(widthMil > 0) || !(heightMil > 0)) return null

        const minX = PcbAssemblyBoardArtwork.#minimum(
            board.minX,
            board.centerX,
            widthMil
        )
        const minY = PcbAssemblyBoardArtwork.#minimum(
            board.minY,
            board.centerY,
            heightMil
        )
        const { ySign } = PcbAssemblySceneFrame.resolve(sceneDescription)

        return {
            minX,
            minY,
            maxX: minX + widthMil,
            maxY: minY + heightMil,
            widthMil,
            heightMil,
            yAxis: ySign > 0 ? 'up' : 'down'
        }
    }

    /**
     * Attaches the pictures to every board mesh of a built assembly. The
     * pictures show the texts of the board in their own fonts, so the bodies of
     * these texts are left out.
     * @param {object[]} meshes Meshes of `PcbAssemblyGeometryBuilder.build()`.
     * @param {object} sceneDescription Scene description the meshes were built from.
     * @param {{ top?: string, bottom?: string } | null | undefined} pictures PNG or JPEG data URIs.
     * @returns {object[]}
     */
    static apply(meshes, sceneDescription, pictures) {
        const area = PcbAssemblyBoardArtwork.area(sceneDescription)
        if (!area || (!pictures?.top && !pictures?.bottom)) return meshes

        const texture = {
            ...(pictures.top ? { top: pictures.top } : {}),
            ...(pictures.bottom ? { bottom: pictures.bottom } : {}),
            bounds: PcbAssemblyBoardArtwork.#meshBounds(area, sceneDescription)
        }

        return meshes
            .filter((mesh) => {
                const side = TEXT_MESH_NAME.exec(String(mesh?.name || ''))?.[1]
                return !side || !texture[side]
            })
            .map((mesh) =>
                BOARD_MESH_NAME.test(String(mesh?.name || ''))
                    ? { ...mesh, texture }
                    : mesh
            )
    }

    /**
     * Resolves the low edge of the board on one axis: the stated one, or the
     * one that follows from the center.
     * @param {number | undefined} minimum Stated edge.
     * @param {number | undefined} center Center of the board.
     * @param {number} size Size of the board.
     * @returns {number}
     */
    static #minimum(minimum, center, size) {
        return Number.isFinite(minimum)
            ? minimum
            : (Number(center) || 0) - size / 2
    }

    /**
     * Brings the area into the axes of the built meshes, which have the center
     * of the board as origin and count `y` up.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number, yAxis: string }} area Area in scene axes.
     * @param {{ board?: { centerX?: number, centerY?: number } }} sceneDescription Scene description.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #meshBounds(area, sceneDescription) {
        const centerX = Number(sceneDescription?.board?.centerX) || 0
        const centerY = Number(sceneDescription?.board?.centerY) || 0
        const south = area.minY - centerY
        const north = area.maxY - centerY

        return {
            minX: area.minX - centerX,
            maxX: area.maxX - centerX,
            minY: area.yAxis === 'up' ? south : -north,
            maxY: area.yAxis === 'up' ? north : -south
        }
    }
}
