import { PcbAssemblyGeometryBuilder } from '../../src/PcbAssemblyGeometryBuilder.mjs'
import { PcbScene3dAabbIndex } from '../../src/PcbScene3dAabbIndex.mjs'
import { PolygonFixtures } from './PolygonFixtures.mjs'

/** @typedef {'copper' | 'via' | 'silkscreen' | 'paste'} Kind Kind of bodies on a board. */
/** @typedef {{ name: string, vertices: number[][], faces: number[][] }} Mesh */

const WIDTH = 1200
const HEIGHT = 900

/**
 * Exports made-up boards, whose middle is the origin, and tells what their
 * bodies cover. Lengths are in mils.
 */
export class ExportedBoardFixtures {
    /** Beginnings of the names of all bodies of a kind on one face. */
    static #NAMES = {
        copper: (side) => ['copper-' + side, 'pad-' + side],
        via: () => ['via-'],
        silkscreen: (side) => ['silkscreen-' + side],
        paste: (side) => ['paste-' + side]
    }

    /**
     * Builds the statement of a rectangular board.
     * @param {object} [fields] Further fields.
     * @returns {object}
     */
    static board(fields = {}) {
        const corners = PolygonFixtures.rectangle(
            -WIDTH / 2,
            -HEIGHT / 2,
            WIDTH / 2,
            HEIGHT / 2
        )
        return {
            minX: -WIDTH / 2,
            minY: -HEIGHT / 2,
            widthMil: WIDTH,
            heightMil: HEIGHT,
            centerX: 0,
            centerY: 0,
            thicknessMil: 60,
            segments: corners.map(({ x, y }, index) => {
                const next = corners[(index + 1) % corners.length]
                return { type: 'line', x1: x, y1: y, x2: next.x, y2: next.y }
            }),
            ...fields
        }
    }

    /**
     * Exports a board.
     * @param {object} detail Shapes on the board and its holes.
     * @param {object} [board] Board.
     * @returns {Promise<{ meshes: Mesh[], covers: (kind: Kind, side: 'top' | 'bottom', x: number, y: number) => boolean }>} Bodies, and a finder for places of the scene that a kind of them covers on one face.
     */
    static async build(detail, board = ExportedBoardFixtures.board()) {
        const { meshes } = await PcbAssemblyGeometryBuilder.build(
            { board, detail },
            { includeModels: false }
        )
        const finders = new Map()
        return {
            meshes,
            covers: (kind, side, x, y) => {
                const key = kind + side
                if (!finders.has(key)) {
                    const beginnings = ExportedBoardFixtures.#NAMES[kind](side)
                    finders.set(
                        key,
                        ExportedBoardFixtures.coverage(
                            meshes.filter(({ name }) =>
                                beginnings.some((text) => name.startsWith(text))
                            ),
                            side
                        )
                    )
                }
                return finders.get(key)(x, y)
            }
        }
    }

    /**
     * Builds a finder for places that the outer faces of bodies cover.
     * @param {Mesh[]} meshes Bodies.
     * @param {'top' | 'bottom'} side Face of the board that is seen.
     * @returns {(x: number, y: number) => boolean}
     */
    static coverage(meshes, side) {
        const direction = side === 'top' ? 1 : -1
        const faces = meshes.flatMap(({ vertices, faces }) => {
            const heights = vertices.map(([, , z]) => z * direction)
            const outside = heights.reduce((high, z) => Math.max(high, z))
            return faces
                .filter((face) =>
                    face.every((index) => outside - heights[index] < 1e-6)
                )
                .map((face) =>
                    // Exported boards count Y upwards, scenes count it downwards.
                    face.map((index) => ({
                        x: vertices[index][0],
                        y: -vertices[index][1]
                    }))
                )
        })
        const index = new PcbScene3dAabbIndex(faces, {
            resolveBounds: ExportedBoardFixtures.#boundsOf
        })
        return (x, y) =>
            index
                .query({ minX: x, minY: y, maxX: x, maxY: y })
                .some((ring) => PolygonFixtures.isInside(x, y, ring))
    }

    /**
     * Lists places in a ring, on lines from its middle to its corners.
     * @param {{ x: number, y: number }[]} ring Ring without notches.
     * @param {number} [share] How far the outermost places are from the middle.
     * @returns {number[][]}
     */
    static placesIn(ring, share = 0.85) {
        const [x, y] = ['x', 'y'].map(
            (axis) =>
                ring.reduce((sum, corner) => sum + corner[axis], 0) /
                ring.length
        )
        return [0, share / 2, share].flatMap((part) =>
            ring.map((corner) => [
                x + (corner.x - x) * part + 0.0137,
                y + (corner.y - y) * part + 0.0071
            ])
        )
    }

    /**
     * Counts the edges of a body that do not join two faces.
     * @param {Mesh} mesh Body.
     * @returns {number}
     */
    static openEdges({ vertices, faces }) {
        const places = vertices.map((corner) =>
            corner.map((value) => value.toFixed(6)).join(' ')
        )
        const balance = new Map()
        for (const face of faces) {
            face.forEach((index, position) => {
                const from = places[index]
                const to = places[face[(position + 1) % face.length]]
                if (from === to) return
                const key = from < to ? from + '|' + to : to + '|' + from
                balance.set(key, (balance.get(key) || 0) + (from < to ? 1 : -1))
            })
        }
        return [...balance.values()].filter(Boolean).length
    }

    /**
     * Returns the box around a ring.
     * @param {{ x: number, y: number }[]} ring Corners.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #boundsOf(ring) {
        const x = ring.map((corner) => corner.x)
        const y = ring.map((corner) => corner.y)
        return {
            minX: Math.min(...x),
            minY: Math.min(...y),
            maxX: Math.max(...x),
            maxY: Math.max(...y)
        }
    }
}
