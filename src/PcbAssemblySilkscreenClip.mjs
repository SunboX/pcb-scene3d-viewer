import { PcbAssemblyBoardHoles } from './PcbAssemblyBoardHoles.mjs'
import polygonClipping from 'polygon-clipping'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblyOpening } from './PcbAssemblyOpening.mjs'
import { PcbAssemblyOpenings } from './PcbAssemblyOpenings.mjs'
import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'

/** @typedef {import('./PcbAssemblyAreaCut.mjs').Area} Area */

/**
 * Limit the full width of the print to the substrate before extruding it.
 * The substrate already has the notches and separate pieces left by milling.
 * Face openings still handle the interior holes and side-specific blind vias.
 */
export class PcbAssemblySilkscreenClip {
    #faces
    #pieces
    #edges

    /**
     * Index the outlines once, in source coordinates, for both faces.
     * @param {{ contour: object, areas: Area[] }[]} bodies Pieces by source contour.
     * @param {object} detail Drills and via spans.
     * @param {ReturnType<typeof PcbAssemblyOpenings.ofBoard>} openings Shared face openings.
     */
    constructor(bodies, detail, openings) {
        // A panel cutout can surround another independent board. Only the
        // contour that owns it should lose ink there. Keep one drill index
        // for the panel even when the cutouts belong to individual pieces.
        const separate =
            bodies.length > 1 &&
            bodies.some(({ contour }) => contour.cutouts?.length)
        this.#faces = separate
            ? PcbAssemblyOpenings.ofBoard(
                  { detail },
                  bodies.flatMap(({ areas }) => areas)
              )
            : openings
        const pieces = bodies.flatMap(({ contour, areas }) => {
            const cutouts =
                separate && contour.cutouts?.length
                    ? new PcbAssemblyOpenings(
                          PcbAssemblyBoardHoles.loops({ board: contour }),
                          areas
                      )
                    : null
            return areas.map(({ outer }) => ({
                bounds: PcbAssemblyOpening.boundsOf(outer),
                outer,
                cutouts,
                contour: new PcbScene3dContourIndex(
                    outer.map(([x, y]) => ({ x, y }))
                )
            }))
        })
        this.#pieces = new PcbScene3dAabbIndex(pieces)
        this.#edges = new PcbScene3dAabbIndex(
            pieces.flatMap(({ outer }) =>
                outer.map((point, index) => ({
                    bounds: PcbAssemblyOpening.boundsOf([
                        outer.at(index - 1),
                        point
                    ])
                }))
            )
        )
    }

    /**
     * Combine the shared perimeter with the openings on one side.
     * @param {'top' | 'bottom'} side Printed face.
     * @returns {{ cut: (areas: Area[]) => Area[] }} Cutter for strokes, fills and letters.
     */
    forFace(side) {
        return {
            cut: (areas) =>
                this.#faces[side].cut(areas.flatMap((area) => this.#clip(area)))
        }
    }

    /**
     * A box that meets no outline lies entirely on or off the board. Only
     * boundary cases need a polygon intersection, including a large fill
     * enclosing an entire piece or crossing a notch between its corners.
     * @param {Area} area One widened stroke, glyph or fill.
     * @returns {Area[]} Pieces of the print on the board.
     */
    #clip(area) {
        if (area.outer.length < 3) return []
        const bounds = PcbAssemblyOpening.boundsOf(area.outer)
        const pieces = this.#pieces.query(bounds, { stable: true })
        if (!pieces.length) return []
        const atEdge = this.#edges.query(bounds, {
            limit: 1,
            epsilon: 0.001
        }).length
        return pieces.flatMap(({ outer, contour, cutouts }) => {
            if (!atEdge && !contour.containsPoint(...area.outer[0])) return []
            const ink = atEdge
                ? PcbAssemblySilkscreenClip.#intersection(area, outer)
                : [area]
            return cutouts ? cutouts.cut(ink) : ink
        })
    }

    /**
     * Preserve islands and letter counters when a boundary divides the ink.
     * @param {Area} area One printed shape.
     * @param {number[][]} outer Outer ring of this piece of substrate.
     * @returns {Area[]} Printable parts of the shape.
     */
    static #intersection(area, outer) {
        const ink = [[area.outer, ...area.holes]]
        const board = [[outer]]
        let polygons
        try {
            polygons = polygonClipping.intersection(ink, board)
        } catch (error) {
            // Coincident edges can meet a fraction of a mil apart. Retry on
            // the same grids as the substrate, never emit uncut geometry.
            polygons = PcbScene3dHoleUnion.combine('intersection', [ink, board])
            if (!polygons) throw error
        }
        return polygons
            .map((rings) => rings.map(PcbAssemblyMeshUtils.cleanLoop))
            .filter(([outer]) => outer.length >= 3)
            .map(([outer, ...holes]) => ({
                outer,
                holes: holes.filter((ring) => ring.length >= 3)
            }))
    }
}
