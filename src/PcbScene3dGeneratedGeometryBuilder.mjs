import { PcbScene3dBoardSolderMaskFactory } from './PcbScene3dBoardSolderMaskFactory.mjs'
import { PcbScene3dCopperDetailGroupBuilder } from './PcbScene3dCopperDetailGroupBuilder.mjs'
import { PcbScene3dDetailCoordinateNormalizer } from './PcbScene3dDetailCoordinateNormalizer.mjs'
import { PcbScene3dDrillVoidFactory } from './PcbScene3dDrillVoidFactory.mjs'
import { PcbScene3dMeshInstancer } from './PcbScene3dMeshInstancer.mjs'
import { PcbScene3dRuntimeBoardMeshes } from './PcbScene3dRuntimeBoardMeshes.mjs'

/** Runs the same exact generated-geometry factories on workers or the caller. */
export class PcbScene3dGeneratedGeometryBuilder {
    /**
     * Builds one independent generated runtime stage.
     * @param {any} THREE Three.js namespace.
     * @param {'board' | 'copper'} kind Geometry stage.
     * @param {object} sceneDescription Normalized scene description.
     * @returns {any}
     */
    static build(THREE, kind, sceneDescription, onProgress) {
        const normalizePoint =
            PcbScene3dDetailCoordinateNormalizer.create(sceneDescription)
        const board = sceneDescription.board
        if (kind === 'copper') {
            return PcbScene3dMeshInstancer.combine(
                THREE,
                PcbScene3dCopperDetailGroupBuilder.build(
                    THREE,
                    sceneDescription,
                    board.thicknessMil / 2 + 0.05,
                    normalizePoint,
                    onProgress
                )
            )
        }
        if (kind !== 'board')
            throw new Error('Unknown generated geometry stage: ' + kind)
        const group = new THREE.Group()
        group.add(
            PcbScene3dRuntimeBoardMeshes.buildBoardMesh(
                THREE,
                sceneDescription,
                normalizePoint
            )
        )
        group.add(
            PcbScene3dBoardSolderMaskFactory.buildGroup(
                THREE,
                sceneDescription,
                normalizePoint
            )
        )
        group.add(
            PcbScene3dMeshInstancer.combine(
                THREE,
                PcbScene3dDrillVoidFactory.buildGroup(
                    THREE,
                    sceneDescription.detail,
                    board.thicknessMil / 2,
                    -board.thicknessMil / 2,
                    normalizePoint,
                    {
                        enabled: true,
                        onProgress,
                        board,
                        hasBoardAssemblyModel: Boolean(
                            sceneDescription.boardAssemblyModel
                        ),
                        sourceFormat: sceneDescription.sourceFormat
                    }
                )
            )
        )
        group.add(
            PcbScene3dRuntimeBoardMeshes.buildBoardOutline(
                THREE,
                sceneDescription,
                normalizePoint
            )
        )
        return group
    }

    /**
     * Builds the board without its drills. They take most of the time, so a
     * view can show this one until the exact board is there.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Normalized scene description.
     * @returns {any}
     */
    static buildPlainBoard(THREE, sceneDescription) {
        return PcbScene3dGeneratedGeometryBuilder.build(THREE, 'board', {
            ...sceneDescription,
            detail: {}
        })
    }

    /**
     * Keeps component model payloads outside geometry-worker messages, and all
     * artwork except for the silkscreen fills, which hide the copper below.
     * @param {object} sceneDescription Normalized scene description.
     * @returns {object}
     */
    static workerInput(sceneDescription) {
        const { silkscreen, paste, embeddedFonts, ...detail } =
            sceneDescription.detail || {}
        return {
            board: sceneDescription.board,
            detail: {
                ...detail,
                silkscreen: {
                    top: { fills: silkscreen?.top?.fills },
                    bottom: { fills: silkscreen?.bottom?.fills }
                }
            },
            texts: sceneDescription.texts,
            sourceFormat: sceneDescription.sourceFormat,
            coordinateSystem: sceneDescription.coordinateSystem,
            boardAssemblyModel: Boolean(sceneDescription.boardAssemblyModel)
        }
    }
}
