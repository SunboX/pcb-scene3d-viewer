import { PcbScene3dPrismCutter } from './PcbScene3dPrismCutter.mjs'
import { PcbScene3dShapePathFactory } from './PcbScene3dShapePathFactory.mjs'
import { PcbScene3dStrokeBuilder } from './PcbScene3dStrokeBuilder.mjs'

const SEAM_WIDTH_MIL = 1.5
const SEAM_Z_OFFSET_MIL = 0.02

/**
 * Builds tiny same-color edge covers for adjacent silkscreen fill polygons.
 * Pieces of strokes get none, so they stay as wide as whole strokes.
 */
export class PcbScene3dSilkscreenFillSeamBuilder {
    /**
     * Builds seam cover meshes for all filled silkscreen polygons.
     * @param {any} THREE
     * @param {{ points?: { x: number, y: number }[], isStroke?: boolean, x1?: number, y1?: number, x2?: number, y2?: number }[]} fills
     * Fill records.
     * @param {number} z Fill plane Z.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * Board-point normalizer.
     * @param {boolean} mirrorY Whether the side is mirrored.
     * @param {any} material Shared fill material.
     * @param {{ x: number, y: number }[][]} [cutouts] Cutouts that should remain uncovered.
     * @param {{ cutter?: PcbScene3dPrismCutter }} [options] Cutter that was prepared for the cutouts.
     * @returns {any[]}
     */
    static buildMeshes(
        THREE,
        fills,
        z,
        normalizeBoardPoint,
        mirrorY,
        material,
        cutouts = [],
        options = {}
    ) {
        const cutter = options?.cutter || new PcbScene3dPrismCutter(cutouts)
        const strokes = new PcbScene3dStrokeBuilder({
            topZ: z + SEAM_Z_OFFSET_MIL
        })

        for (const fill of Array.isArray(fills) ? fills : []) {
            if (fill?.isStroke) continue
            const points =
                PcbScene3dSilkscreenFillSeamBuilder.#normalizeFillPoints(
                    fill,
                    normalizeBoardPoint,
                    mirrorY
                )
            if (points.length >= 3) {
                strokes.addLine([...points, points[0]], SEAM_WIDTH_MIL)
            }
        }

        const mesh = PcbScene3dSilkscreenFillSeamBuilder.#buildMesh(
            THREE,
            cutter.remaining(strokes.build()),
            material
        )
        return mesh ? [mesh] : []
    }

    /**
     * Builds the mesh of all seam covers.
     * @param {any} THREE
     * @param {ArrayLike<number>} positions Position buffer.
     * @param {any} material Shared material.
     * @returns {any | null}
     */
    static #buildMesh(THREE, positions, material) {
        if (
            !positions.length ||
            !THREE?.BufferGeometry ||
            !THREE?.Float32BufferAttribute ||
            !THREE?.Mesh
        ) {
            return null
        }

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        if (material?.isMeshStandardMaterial) geometry.computeVertexNormals?.()
        const mesh = new THREE.Mesh(geometry, material)
        mesh.userData = {
            ...(mesh.userData || {}),
            scene3dSilkscreenFillSeam: true
        }
        return mesh
    }

    /**
     * Normalizes one fill into a polygon outline.
     * @param {{ points?: { x: number, y: number }[], x1?: number, y1?: number, x2?: number, y2?: number }} fill
     * Fill record.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * Board-point normalizer.
     * @param {boolean} mirrorY Whether the side is mirrored.
     * @returns {{ x: number, y: number }[]}
     */
    static #normalizeFillPoints(fill, normalizeBoardPoint, mirrorY) {
        if (Array.isArray(fill?.points)) {
            return PcbScene3dShapePathFactory.normalizeShapePoints(
                fill.points,
                normalizeBoardPoint,
                mirrorY
            )
        }

        return PcbScene3dSilkscreenFillSeamBuilder.#normalizeRectangleFillPoints(
            fill,
            normalizeBoardPoint,
            mirrorY
        )
    }

    /**
     * Normalizes one rectangular fill into polygon points.
     * @param {{ x1?: number, y1?: number, x2?: number, y2?: number }} fill
     * Fill record.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * Board-point normalizer.
     * @param {boolean} mirrorY Whether the side is mirrored.
     * @returns {{ x: number, y: number }[]}
     */
    static #normalizeRectangleFillPoints(fill, normalizeBoardPoint, mirrorY) {
        const x1 = Number(fill?.x1)
        const y1 = Number(fill?.y1)
        const x2 = Number(fill?.x2)
        const y2 = Number(fill?.y2)

        if (
            !Number.isFinite(x1) ||
            !Number.isFinite(y1) ||
            !Number.isFinite(x2) ||
            !Number.isFinite(y2)
        ) {
            return []
        }

        return [
            PcbScene3dSilkscreenFillSeamBuilder.#normalizePoint(
                normalizeBoardPoint,
                x1,
                y1,
                mirrorY
            ),
            PcbScene3dSilkscreenFillSeamBuilder.#normalizePoint(
                normalizeBoardPoint,
                x2,
                y1,
                mirrorY
            ),
            PcbScene3dSilkscreenFillSeamBuilder.#normalizePoint(
                normalizeBoardPoint,
                x2,
                y2,
                mirrorY
            ),
            PcbScene3dSilkscreenFillSeamBuilder.#normalizePoint(
                normalizeBoardPoint,
                x1,
                y2,
                mirrorY
            )
        ]
    }

    /**
     * Normalizes one board coordinate.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * Board-point normalizer.
     * @param {number} x Board X.
     * @param {number} y Board Y.
     * @param {boolean} mirrorY Whether the side is mirrored.
     * @returns {{ x: number, y: number }}
     */
    static #normalizePoint(normalizeBoardPoint, x, y, mirrorY) {
        const point = normalizeBoardPoint(x, y)

        return {
            x: point.x,
            y: mirrorY ? -point.y : point.y
        }
    }
}
