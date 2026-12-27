import { PcbScene3dBoardEdgeCutoutBuilder } from './PcbScene3dBoardEdgeCutoutBuilder.mjs'
import { PcbScene3dBoardCutoutPathFactory } from './PcbScene3dBoardCutoutPathFactory.mjs'
import { PcbScene3dBoardPieces } from './PcbScene3dBoardPieces.mjs'
import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dDrillPathFactory } from './PcbScene3dDrillPathFactory.mjs'
import { PcbScene3dOutlineBuilder } from './PcbScene3dOutlineBuilder.mjs'
import { PcbScene3dPlatedDrillWalls } from './PcbScene3dPlatedDrillWalls.mjs'
import { PcbScene3dShapeGeometryFactory } from './PcbScene3dShapeGeometryFactory.mjs'
import { PcbScene3dShapePathFactory } from './PcbScene3dShapePathFactory.mjs'

/**
 * Builds the board solid profile, including drilled holes.
 */
export class PcbScene3dBoardShapeFactory {
    static curveSegments = 8

    /**
     * Resolves independently renderable contours while preserving legacy boards.
     * @param {object} board Aggregate board metadata.
     * @returns {object[]}
     */
    static boardContours(board) {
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
     * Builds one board shape with drill holes. Of a board that milled ways cut
     * into pieces it is the largest one.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} [detail]
     * @param {(x: number, y: number) => { x: number, y: number }} [normalizeBoardPoint]
     * @returns {any}
     */
    static buildShape(
        THREE,
        board,
        detail = {},
        normalizeBoardPoint = (x, y) => ({ x, y })
    ) {
        return PcbScene3dBoardShapeFactory.buildShapes(
            THREE,
            board,
            detail,
            normalizeBoardPoint
        )[0]
    }

    /**
     * Builds the outline of the board without its inner holes.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} [detail]
     * @param {(x: number, y: number) => { x: number, y: number }} [normalizeBoardPoint]
     * @returns {any}
     */
    static buildOutlineShape(
        THREE,
        board,
        detail = {},
        normalizeBoardPoint = (x, y) => ({ x, y })
    ) {
        return PcbScene3dBoardShapeFactory.buildOutlineShapes(
            THREE,
            board,
            detail,
            normalizeBoardPoint
        )[0]
    }

    /**
     * Builds the outlines of all pieces of the board without their inner holes.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} [detail]
     * @param {(x: number, y: number) => { x: number, y: number }} [normalizeBoardPoint]
     * @returns {any[]} Shapes, the largest one first.
     */
    static buildOutlineShapes(
        THREE,
        board,
        detail = {},
        normalizeBoardPoint = (x, y) => ({ x, y })
    ) {
        return PcbScene3dBoardShapeFactory.#resolvePieces(
            THREE,
            board,
            detail,
            normalizeBoardPoint
        ).pieces.map(({ shape }) => shape)
    }

    /**
     * Builds the shapes of all pieces of the board with their holes.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} detail
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ omitInnerCircles?: boolean }} [options] Skip interior round drills already handled by a separate cutter.
     * @returns {any[]} Shapes, the largest one first.
     */
    static buildShapes(
        THREE,
        board,
        detail = {},
        normalizeBoardPoint = (x, y) => ({ x, y }),
        options = {}
    ) {
        return PcbScene3dBoardShapeFactory.#resolvePieces(
            THREE,
            board,
            detail,
            normalizeBoardPoint,
            options
        ).pieces.map(({ shape, holes }) => {
            for (const { path, points } of holes) {
                shape.holes.push(
                    path || PcbScene3dShapePathFactory.buildPath(THREE, points)
                )
            }
            return shape
        })
    }

    /**
     * Cuts additional film apertures into already drilled pieces, combining
     * overlapping paths so a drill inside a pad never adds back material.
     * @param {any} THREE Three.js namespace.
     * @param {any[]} shapes Drilled board shapes, left untouched.
     * @param {{ points: { x:number, y:number }[] }[]} openings Mask openings.
     * @returns {any[]} Remaining mask pieces.
     */
    static maskShapes(THREE, shapes, openings) {
        if (!openings.length) return shapes
        return shapes.flatMap((shape) => {
            const contour = shape.getPoints(this.curveSegments)
            const cutouts = [
                ...shape.holes.map((path) => ({ path })),
                ...openings
            ]
            return PcbScene3dBoardPieces.resolve(contour, cutouts, {
                film: true
            }).map(({ outline, holes }) => {
                const mask = PcbScene3dShapePathFactory.buildShape(
                    THREE,
                    outline
                )
                for (const { path, points } of holes) {
                    mask.holes.push(
                        path ||
                            PcbScene3dShapePathFactory.buildPath(THREE, points)
                    )
                }
                return mask
            })
        })
    }

    /**
     * Resolves the pieces that the drills and cutouts leave of the board.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} detail
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ omitInnerCircles?: boolean }} [options] Skip interior round drills.
     * @returns {{ pieces: { shape: any, holes: import('./PcbScene3dHoleUnion.mjs').Hole[] }[], edgeCutouts: object[], innerCutouts: object[] }} Pieces, the largest one first, and the drills on the edge and all others.
     */
    static #resolvePieces(
        THREE,
        board,
        detail,
        normalizeBoardPoint,
        { omitInnerCircles = false } = {}
    ) {
        const { shape, contourPoints, edgeCutouts, innerCutouts } =
            PcbScene3dBoardShapeFactory.#resolveOutline(
                THREE,
                board,
                detail,
                normalizeBoardPoint
            )
        const boardCutouts = PcbScene3dBoardCutoutPathFactory.resolve(
            THREE,
            board,
            normalizeBoardPoint
        )
        const pieces = PcbScene3dBoardPieces.resolve(contourPoints, [
            ...boardCutouts,
            ...(omitInnerCircles
                ? innerCutouts.filter((drill) => !drill.isCircular)
                : innerCutouts)
        ]).map(({ outline, holes }) => ({
            shape:
                outline === contourPoints
                    ? shape
                    : PcbScene3dBoardEdgeCutoutBuilder.buildShapeFromPoints(
                          THREE,
                          outline
                      ),
            holes
        }))
        return { pieces, edgeCutouts, innerCutouts }
    }

    /**
     * Resolves circular drills that intersect the board outline.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} [detail]
     * @param {(x: number, y: number) => { x: number, y: number }} [normalizeBoardPoint]
     * @returns {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }[]}
     */
    static resolveCircularEdgeDrills(
        THREE,
        board,
        detail = {},
        normalizeBoardPoint = (x, y) => ({ x, y })
    ) {
        if (!board) {
            return []
        }

        return PcbScene3dBoardShapeFactory.#resolveOutline(
            THREE,
            board,
            detail,
            normalizeBoardPoint
        ).edgeCutouts.map((cutout) => cutout.drillSpec)
    }

    /**
     * Lists the keys of round drills without a wall of their own, because they
     * cross the outline or overlap another hole.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> } | undefined} board
     * @param {{ pads?: any[], vias?: any[] }} [detail]
     * @param {(x: number, y: number) => { x: number, y: number }} [normalizeBoardPoint]
     * @returns {Set<string>} Keys as `PcbScene3dDrillPathFactory.circleKey()` builds them.
     */
    static openDrillKeys(
        THREE,
        board,
        detail = {},
        normalizeBoardPoint = (x, y) => ({ x, y })
    ) {
        const hasSize = board?.widthMil > 0 && board?.heightMil > 0
        if (!hasSize && !board?.segments?.length) {
            return new Set()
        }

        const { pieces, edgeCutouts, innerCutouts } =
            PcbScene3dBoardShapeFactory.#resolvePieces(
                THREE,
                board,
                detail,
                normalizeBoardPoint
            )
        const holes = new Set(pieces.flatMap((piece) => piece.holes))
        return new Set(
            [
                ...edgeCutouts,
                ...innerCutouts.filter(
                    (cutout) => cutout.isCircular && !holes.has(cutout)
                )
            ].map(({ drillSpec }) =>
                PcbScene3dDrillPathFactory.circleKey(drillSpec)
            )
        )
    }

    /**
     * Resolves the board outline with the notches of drills on its edge.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} detail
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @returns {{ shape: any, contourPoints: { x: number, y: number }[], edgeCutouts: object[], innerCutouts: object[] }}
     */
    static #resolveOutline(THREE, board, detail, normalizeBoardPoint) {
        const baseShape = PcbScene3dBoardShapeFactory.#buildBaseShape(
            THREE,
            board
        )
        const contourPoints =
            PcbScene3dBoardEdgeCutoutBuilder.resolveShapePoints(baseShape)
        const edgeCutouts = []
        const innerCutouts = []
        for (const cutout of PcbScene3dBoardShapeFactory.#resolveDrillCutouts(
            THREE,
            detail,
            normalizeBoardPoint
        )) {
            // The outline gets notches for round drills only.
            const crossesEdge =
                cutout.isCircular &&
                !PcbScene3dBoardShapeFactory.#isInsideContour(
                    cutout,
                    contourPoints
                )
            ;(crossesEdge ? edgeCutouts : innerCutouts).push(cutout)
        }
        if (!edgeCutouts.length) {
            return {
                shape: baseShape,
                contourPoints,
                edgeCutouts,
                innerCutouts
            }
        }

        const shape = PcbScene3dBoardEdgeCutoutBuilder.buildShapeFromPoints(
            THREE,
            PcbScene3dBoardEdgeCutoutBuilder.applyCircularEdgeCutouts(
                contourPoints,
                edgeCutouts
            )
        )
        return {
            shape,
            contourPoints:
                PcbScene3dBoardEdgeCutoutBuilder.resolveShapePoints(shape),
            edgeCutouts,
            innerCutouts
        }
    }

    /**
     * Tells whether a round drill lies inside of the outline as a whole.
     * @param {{ centerX: number, centerY: number, radius: number }} drill Round drill.
     * @param {{ x: number, y: number }[]} contourPoints Outline points.
     * @returns {boolean}
     */
    static #isInsideContour(drill, contourPoints) {
        return (
            contourPoints.length >= 3 &&
            PcbScene3dContourIndex.of(contourPoints).containsCircle(
                drill.centerX,
                drill.centerY,
                drill.radius
            )
        )
    }

    /**
     * Builds the outer board shape before drill holes are applied.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @returns {any}
     */
    static #buildBaseShape(THREE, board) {
        const shape = new THREE.Shape()
        const commands = PcbScene3dOutlineBuilder.buildCommands(board)

        if (!commands.length) {
            shape.moveTo(-board.widthMil / 2, -board.heightMil / 2)
            shape.lineTo(board.widthMil / 2, -board.heightMil / 2)
            shape.lineTo(board.widthMil / 2, board.heightMil / 2)
            shape.lineTo(-board.widthMil / 2, board.heightMil / 2)
            shape.lineTo(-board.widthMil / 2, -board.heightMil / 2)
        } else {
            for (const command of commands) {
                if (command.type === 'move') {
                    shape.moveTo(Number(command.x || 0), Number(command.y || 0))
                    continue
                }

                if (command.type === 'arc') {
                    shape.absarc(
                        Number(command.cx || 0),
                        Number(command.cy || 0),
                        Number(command.radius || 0),
                        Number(command.startAngleRad || 0),
                        Number(command.endAngleRad || 0),
                        Boolean(command.clockwise)
                    )
                    continue
                }

                shape.lineTo(Number(command.x || 0), Number(command.y || 0))
            }
            shape.closePath()
        }
        return shape
    }

    /**
     * Builds one extruded board body geometry with open drill apertures.
     * @param {any} THREE
     * @param {{ widthMil?: number, heightMil?: number, thicknessMil?: number, segments?: Array<Record<string, number | string>> }} board
     * @param {{ pads?: any[], vias?: any[] }} [detail]
     * @param {(x: number, y: number) => { x: number, y: number }} [normalizeBoardPoint]
     * @returns {any}
     */
    static buildGeometry(
        THREE,
        board,
        detail = {},
        normalizeBoardPoint = (x, y) => ({ x, y })
    ) {
        const thicknessMil = Number(board?.thicknessMil || 0)
        const shapes = PcbScene3dBoardShapeFactory.buildShapes(
            THREE,
            board,
            detail,
            normalizeBoardPoint
        )
        const geometry = PcbScene3dShapeGeometryFactory.extrude(THREE, shapes, {
            depth: thicknessMil,
            bevelEnabled: false,
            curveSegments: PcbScene3dBoardShapeFactory.curveSegments
        })

        geometry.translate?.(0, 0, -thicknessMil / 2)
        PcbScene3dPlatedDrillWalls.apply(
            THREE,
            geometry,
            detail,
            normalizeBoardPoint
        )
        return geometry
    }

    /**
     * Resolves normalized drill cutout metadata.
     * @param {any} THREE
     * @param {{ pads?: any[], vias?: any[] }} detail
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @returns {{ path: any, centerX: number, centerY: number, radius: number, isCircular: boolean, drillSpec: { x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null } }[]}
     */
    static #resolveDrillCutouts(THREE, detail, normalizeBoardPoint) {
        return PcbScene3dDrillPathFactory.resolveBoardDrillSpecs(detail)
            .map((drillSpec) => {
                const point = normalizeBoardPoint(drillSpec.x, drillSpec.y)
                const normalizedSpec = {
                    ...drillSpec,
                    x: point.x,
                    y: point.y
                }
                const path = PcbScene3dDrillPathFactory.buildDrillPath(
                    THREE,
                    normalizedSpec
                )
                const diameter = Number(normalizedSpec.diameter || 0)
                const slotLength = Number(normalizedSpec.slotLength || 0)
                const isCircular =
                    PcbScene3dDrillPathFactory.isCircular(normalizedSpec)

                return {
                    path,
                    centerX: Number(normalizedSpec.x || 0),
                    centerY: Number(normalizedSpec.y || 0),
                    radius: diameter / 2,
                    isCircular,
                    drillSpec
                }
            })
            .filter((cutout) => cutout.path)
    }
}
