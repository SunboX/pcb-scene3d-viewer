import * as THREE from 'three'
import { PcbAssemblyBoardSubstrateBuilder } from '../../src/PcbAssemblyBoardSubstrateBuilder.mjs'
import { PcbAssemblyPolygonTriangulator } from '../../src/PcbAssemblyPolygonTriangulator.mjs'
import { PcbScene3dBoardShapeFactory } from '../../src/PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dBoardSolderMaskFactory } from '../../src/PcbScene3dBoardSolderMaskFactory.mjs'
import { PolygonFixtures } from './PolygonFixtures.mjs'

/** @typedef {{ x: number, y: number, holeDiameter: number, holeShape: number, holeSlotLength?: number, holeRotation?: number }} Hole */

const WIDTH = 2000
const HEIGHT = 1500
const OUTLINE = PolygonFixtures.rectangle(0, 0, WIDTH, HEIGHT)

/**
 * Builds a made-up board with the holes that drills and mills leave in it, and
 * tells where board is left. Lengths are in mils.
 */
export class MilledBoardFixtures {
    /**
     * Builds a round hole.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {number} diameter Diameter of the tool.
     * @returns {Hole}
     */
    static hole(x, y, diameter) {
        return { x, y, holeDiameter: diameter, holeShape: 0 }
    }

    /**
     * Builds the slot of a straight way.
     * @param {number[]} from Start of the tool.
     * @param {number[]} to End of the tool.
     * @param {number} diameter Diameter of the tool.
     * @returns {Hole}
     */
    static slot([x1, y1], [x2, y2], diameter) {
        return {
            ...MilledBoardFixtures.hole((x1 + x2) / 2, (y1 + y2) / 2, diameter),
            holeShape: 2,
            holeSlotLength: Math.hypot(x2 - x1, y2 - y1) + diameter,
            holeRotation: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
        }
    }

    /**
     * Builds the slots of a way through several points.
     * @param {number[][]} points Points of the way.
     * @param {number} diameter Diameter of the tool.
     * @returns {Hole[]}
     */
    static way(points, diameter) {
        return points
            .slice(1)
            .map((point, index) =>
                MilledBoardFixtures.slot(points[index], point, diameter)
            )
    }

    /**
     * Lists points on an arc, five degrees apart.
     * @param {number} x X coordinate of the center.
     * @param {number} y Y coordinate of the center.
     * @param {number} radius Radius.
     * @param {number} start First angle in degrees.
     * @param {number} end Last angle in degrees.
     * @returns {number[][]}
     */
    static arc(x, y, radius, start, end) {
        const count = Math.ceil(Math.abs(end - start) / 5)
        return Array.from({ length: count + 1 }, (_, index) => {
            const angle =
                ((start + ((end - start) * index) / count) * Math.PI) / 180
            return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)]
        })
    }

    /**
     * Builds a scene of the board, whose corner of low coordinates is the
     * origin.
     * @param {Hole[]} pads Holes.
     * @param {object} [fields] Further fields of the board.
     * @returns {object}
     */
    static scene(pads, fields = {}) {
        return {
            board: {
                widthMil: WIDTH,
                heightMil: HEIGHT,
                thicknessMil: 60,
                minX: 0,
                minY: 0,
                centerX: WIDTH / 2,
                centerY: HEIGHT / 2,
                surfaceColor: 0x17396b,
                segments: OUTLINE.map(({ x, y }, index) => {
                    const next = OUTLINE[(index + 1) % OUTLINE.length]
                    return {
                        type: 'line',
                        x1: x,
                        y1: y,
                        x2: next.x,
                        y2: next.y
                    }
                }),
                ...fields
            },
            detail: { pads, vias: [] },
            components: [],
            externalPlacements: []
        }
    }

    /**
     * Moves the middle of the board into the origin.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {{ x: number, y: number }}
     */
    static toMiddle(x, y) {
        return { x: x - WIDTH / 2, y: y - HEIGHT / 2 }
    }

    /**
     * Lists the triangles of the upper face as everything that shows a board
     * builds it.
     * @param {object} scene Scene.
     * @returns {Record<string, number[]>} Coordinates, nine per triangle, with the corner of the board as origin.
     */
    static upperFaces(scene) {
        const { board, detail } = scene
        const body = PcbScene3dBoardShapeFactory.buildGeometry(
            THREE,
            board,
            detail,
            MilledBoardFixtures.toMiddle
        )
        const [mask] = PcbScene3dBoardSolderMaskFactory.buildGroup(
            THREE,
            { ...scene, boardAssemblyModel: { name: 'board.step' } },
            MilledBoardFixtures.toMiddle
        ).children
        const pieces = PcbAssemblyBoardSubstrateBuilder.buildPieces(
            'board',
            OUTLINE.map(({ x, y }) => [x, y]),
            scene,
            60,
            [0, 1, 0]
        )
        const fromMiddle = (geometry) => [
            ...(geometry.index ? geometry.toNonIndexed() : geometry)
                .translate(WIDTH / 2, HEIGHT / 2, 0)
                .getAttribute('position').array
        ]

        return {
            body: MilledBoardFixtures.#upperTriangles(fromMiddle(body)),
            mask: fromMiddle(mask.geometry),
            export: pieces.flatMap(({ vertices, faces }) =>
                MilledBoardFixtures.#upperTriangles(
                    faces
                        .flatMap((face) =>
                            PcbAssemblyPolygonTriangulator.triangulateFace(
                                face,
                                vertices
                            )
                        )
                        .flat()
                        .flatMap((index) => vertices[index])
                )
            )
        }
    }

    /**
     * Compares triangles with what the tools leave of the board.
     * @param {number[]} positions Coordinates, nine per triangle.
     * @param {Hole[]} holes Holes.
     * @returns {{ filled: number, open: number, doubled: number }} Number of sample points in a hole that are covered, on the board that are not, and that are covered more than once.
     */
    static compare(positions, holes) {
        const result = { filled: 0, open: 0, doubled: 0 }
        for (let x = -101.3; x < WIDTH + 100; x += 41) {
            for (let y = -98.7; y < HEIGHT + 100; y += 41) {
                const gap = Math.min(
                    ...holes.map((hole) =>
                        MilledBoardFixtures.distance(hole, x, y)
                    )
                )
                // Curves are drawn with straight pieces.
                if (
                    Math.abs(gap) < 2 ||
                    PolygonFixtures.borderDistance(x, y, OUTLINE) < 2
                ) {
                    continue
                }
                const isBoard =
                    gap > 0 && PolygonFixtures.isInside(x, y, OUTLINE)
                const count = PolygonFixtures.coverCount(positions, x, y)
                if (count && !isBoard) result.filled += 1
                if (!count && isBoard) result.open += 1
                if (count > 1) result.doubled += 1
            }
        }
        return result
    }

    /**
     * Measures how far a point lies outside of a hole.
     * @param {Hole} hole Hole.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {number} Distance, negative inside of the hole.
     */
    static distance(hole, x, y) {
        const { holeDiameter, holeSlotLength = holeDiameter } = hole
        const turn = (Number(hole.holeRotation || 0) * Math.PI) / 180
        const reach = (holeSlotLength - holeDiameter) / 2
        const [dx, dy] = [x - hole.x, y - hole.y]
        const along = Math.min(
            Math.max(dx * Math.cos(turn) + dy * Math.sin(turn), -reach),
            reach
        )
        return (
            Math.hypot(
                dx - along * Math.cos(turn),
                dy - along * Math.sin(turn)
            ) -
            holeDiameter / 2
        )
    }

    /**
     * Keeps the triangles of the upper face.
     * @param {number[]} positions Coordinates, nine per triangle.
     * @returns {number[]}
     */
    static #upperTriangles(positions) {
        const kept = []
        for (let index = 0; index < positions.length; index += 9) {
            const triangle = positions.slice(index, index + 9)
            if ([2, 5, 8].every((corner) => triangle[corner] > 0)) {
                kept.push(...triangle)
            }
        }
        return kept
    }
}
