import { PcbScene3dBoardSolderMaskFactory } from './PcbScene3dBoardSolderMaskFactory.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dBoardShapeFactory } from './PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'

/**
 * Builds generated board meshes used by the interactive 3D runtime.
 */
export class PcbScene3dRuntimeBoardMeshes {
    /**
     * Resolves the board face material side for one camera preset.
     * @param {any} THREE Three.js namespace.
     * @param {string} preset Active camera preset.
     * @param {{ boardAssemblyModel?: any }} sceneDescription Scene metadata.
     * @returns {any}
     */
    static resolveBoardFaceSide(THREE, preset, sceneDescription) {
        if (!sceneDescription?.boardAssemblyModel) {
            return THREE.DoubleSide
        }

        return String(preset || '').toLowerCase() === 'bottom'
            ? THREE.BackSide
            : THREE.FrontSide
    }

    /**
     * Applies the preset-specific board face material side to the board mesh.
     * @param {any} THREE Three.js namespace.
     * @param {any} boardGroup Runtime board render group.
     * @param {string} preset Active camera preset.
     * @param {{ boardAssemblyModel?: any }} sceneDescription Scene metadata.
     * @returns {void}
     */
    static applyBoardFaceSide(THREE, boardGroup, preset, sceneDescription) {
        const side = PcbScene3dRuntimeBoardMeshes.resolveBoardFaceSide(
            THREE,
            preset,
            sceneDescription
        )

        PcbScene3dRuntimeBoardMeshes.#traverseBoardObjects(
            boardGroup,
            (object) => {
                if (!object?.userData?.scene3dBoardFaceMaterial) {
                    return
                }

                const faceMaterial = Array.isArray(object?.material)
                    ? object.material[0]
                    : null
                if (!faceMaterial) {
                    return
                }

                if (faceMaterial.side !== side) {
                    faceMaterial.side = side
                    faceMaterial.needsUpdate = true
                }
            }
        )
    }

    /**
     * Builds the extruded board body mesh.
     * @param {any} THREE Three.js namespace.
     * @param {{ board?: any, detail?: any, boardAssemblyModel?: any }} sceneDescription Scene metadata.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeDetailPoint Detail coordinate normalizer.
     * @returns {any}
     */
    static buildBoardMesh(THREE, sceneDescription, normalizeDetailPoint) {
        const contours = PcbScene3dRuntimeBoardMeshes.#boardContours(
            sceneDescription.board
        )
        if (contours.length === 1) {
            return PcbScene3dRuntimeBoardMeshes.#buildBoardMesh(
                THREE,
                { ...sceneDescription, board: contours[0] },
                normalizeDetailPoint
            )
        }

        const group = new THREE.Group()
        group.name = 'board-contours'
        contours.forEach((board, index) => {
            const mesh = PcbScene3dRuntimeBoardMeshes.#buildBoardMesh(
                THREE,
                { ...sceneDescription, board },
                normalizeDetailPoint
            )
            mesh.name = 'board-contour-' + (index + 1)
            group.add(mesh)
        })
        return group
    }

    /**
     * Builds one independently extruded board contour.
     * @param {any} THREE Three.js namespace.
     * @param {{ board?: any, detail?: any, boardAssemblyModel?: any }} sceneDescription Scene metadata.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeDetailPoint Detail coordinate normalizer.
     * @returns {any}
     */
    static #buildBoardMesh(THREE, sceneDescription, normalizeDetailPoint) {
        const board = sceneDescription.board
        const geometry = PcbScene3dBoardShapeFactory.buildGeometry(
            THREE,
            board,
            sceneDescription.detail,
            normalizeDetailPoint
        )
        const hasBoardAssemblyModel = Boolean(
            sceneDescription.boardAssemblyModel
        )
        const generatedBodyVisible =
            PcbScene3dBoardMaterialPalette.isGeneratedBodyVisible({
                hasBoardAssemblyModel
            })
        const solderMaskMaterialOptions = {
            ...PcbScene3dMaterialFinish.semiMatteSolderMaskProperties(),
            visible: generatedBodyVisible
        }
        const edgeMaterialOptions = {
            ...PcbScene3dMaterialFinish.bodyProperties(),
            visible: generatedBodyVisible
        }
        const resolvedEdgeColor =
            PcbScene3dBoardMaterialPalette.resolveEdgeColor(board)
        const surfaceColor = hasBoardAssemblyModel
            ? resolvedEdgeColor
            : PcbScene3dBoardMaterialPalette.resolveBoardSurfaceColor(board, {
                  hasBoardAssemblyModel
              })

        const mesh = new THREE.Mesh(geometry, [
            new THREE.MeshStandardMaterial({
                ...solderMaskMaterialOptions,
                color: surfaceColor,
                side: PcbScene3dRuntimeBoardMeshes.resolveBoardFaceSide(
                    THREE,
                    'isometric',
                    sceneDescription
                )
            }),
            new THREE.MeshStandardMaterial({
                ...edgeMaterialOptions,
                color: resolvedEdgeColor,
                side: THREE.DoubleSide
            }),
            new THREE.MeshStandardMaterial({
                color: 0xd9a61d,
                ...PcbScene3dMaterialFinish.exposedCopperProperties(),
                visible: generatedBodyVisible,
                side: THREE.DoubleSide
            })
        ])
        mesh.userData = {
            ...(mesh.userData || {}),
            scene3dBoardFaceMaterial: true
        }

        // Assembly caps are separate meshes. Slot zero is then the bare
        // core, so record the actual lacquer color for the machined edge.
        if (hasBoardAssemblyModel)
            mesh.userData.scene3dAssemblyMaskColor =
                PcbScene3dBoardMaterialPalette.resolveBoardSurfaceColor(board, {
                    hasBoardAssemblyModel,
                    sourceFormat: sceneDescription.sourceFormat
                })

        PcbScene3dBoardSolderMaskFactory.applyToBoard(
            THREE,
            mesh,
            sceneDescription,
            normalizeDetailPoint
        )

        return mesh
    }

    /**
     * Builds line outlines around the edges of all pieces of the board.
     * @param {any} THREE Three.js namespace.
     * @param {{ board?: any, detail?: any }} sceneDescription Scene metadata.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeDetailPoint Detail coordinate normalizer.
     * @returns {any}
     */
    static buildBoardOutline(THREE, sceneDescription, normalizeDetailPoint) {
        const outlines = PcbScene3dRuntimeBoardMeshes.#boardContours(
            sceneDescription.board
        ).flatMap((board) =>
            PcbScene3dBoardShapeFactory.buildOutlineShapes(
                THREE,
                board,
                sceneDescription.detail,
                normalizeDetailPoint
            ).map((shape) =>
                PcbScene3dRuntimeBoardMeshes.#buildOutlineLoop(
                    THREE,
                    shape,
                    board
                )
            )
        )
        if (outlines.length === 1) return outlines[0]

        const group = new THREE.Group()
        group.name = 'board-contour-outlines'
        outlines.forEach((outline, index) => {
            outline.name = 'board-contour-outline-' + (index + 1)
            group.add(outline)
        })
        return group
    }

    /**
     * Builds the line around one piece of the board.
     * @param {any} THREE Three.js namespace.
     * @param {any} shape Outline of the piece.
     * @param {{ thicknessMil: number, viewColors?: object }} board Board metadata.
     * @returns {any}
     */
    static #buildOutlineLoop(THREE, shape, board) {
        const points = shape.getPoints(120)
        const positions = []
        const topZ = board.thicknessMil / 2 + 0.8

        points.forEach((point) => {
            positions.push(point.x, point.y, topZ)
        })

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )

        return new THREE.LineLoop(
            geometry,
            new THREE.LineBasicMaterial({
                color: PcbScene3dBoardMaterialPalette.resolveEdgeColor({
                    viewColors: board.viewColors
                }),
                transparent: true
            })
        )
    }

    /**
     * Resolves independently renderable contours while preserving legacy boards.
     * @param {object} board Aggregate board metadata.
     * @returns {object[]}
     */
    static #boardContours(board) {
        const contours = Array.isArray(board?.contours)
            ? board.contours.filter(Boolean)
            : []
        if (!contours.length) return [board || {}]

        return contours.map((contour) => ({
            ...board,
            ...contour,
            contours: []
        }))
    }

    /**
     * Traverses the board render group.
     * @param {any} root Root group or mesh.
     * @param {(object: any) => void} visitor Visitor callback.
     * @returns {void}
     */
    static #traverseBoardObjects(root, visitor) {
        if (!root) {
            return
        }

        if (typeof root.traverse === 'function') {
            root.traverse(visitor)
            return
        }

        visitor(root)
        ;(Array.isArray(root.children) ? root.children : []).forEach((child) =>
            PcbScene3dRuntimeBoardMeshes.#traverseBoardObjects(child, visitor)
        )
    }
}
