import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'
import { PcbScene3dPadCopperSide } from './PcbScene3dPadCopperSide.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dPadSurfaceShape } from './PcbScene3dPadSurfaceShape.mjs'

const GEOMETRY_EPSILON = 0.001
const RECTANGULAR_HOLE_SHAPE = 1

/**
 * Builds PCB assembly copper pad meshes.
 */
export class PcbAssemblyPadMeshBuilder {
    /**
     * Builds all bodies of one pad for an assembly export. Pads with an outline
     * of their own and pads that a drill cuts apart may have several.
     * @param {string} name Mesh name.
     * @param {object} pad Pad primitive.
     * @param {'top' | 'bottom'} side Pad side.
     * @param {number} z Center Z.
     * @param {number} thickness Extrusion thickness.
     * @param {number[]} color Mesh color.
     * @param {import('./PcbAssemblyOpenings.mjs').PcbAssemblyOpenings} [openings] Holes of this face. Without them a pad only loses its own one.
     * @returns {object[]}
     */
    static buildAll(name, pad, side, z, thickness, color, openings) {
        const size = PcbAssemblyPadMeshBuilder.#padSize(pad, side)
        if (!size) return []

        const shape = PcbScene3dPadSurfaceShape.resolve(pad, size, side)
        const copper = PcbAssemblyPadMeshBuilder.#copper(pad, shape)
        const drill = PcbAssemblyPadMeshBuilder.#drill(pad)
        if (drill && PcbAssemblyPadMeshBuilder.#drillCovers(drill, copper)) {
            return []
        }

        const regions = drill
            ? PcbScene3dPadOutline.subtract(copper, [
                  PcbAssemblyPadMeshBuilder.#drillLoop(drill)
              ])
            : copper
        const areas = regions.map(([outer, ...holes]) => ({ outer, holes }))
        const open = openings?.cut(areas) || areas
        // Plain pads without a hole are convex and need no triangles.
        const isConvex = !drill && shape.kind !== 'polygon' && open === areas

        return open
            .map(({ outer, holes }, index) => {
                const bodyName =
                    open.length > 1 ? name + '-island-' + (index + 1) : name
                return isConvex
                    ? PcbAssemblyMeshUtils.prism(
                          bodyName,
                          outer,
                          z,
                          thickness,
                          color
                      )
                    : PcbAssemblyMeshUtils.triangulatedPrism(
                          bodyName,
                          outer,
                          holes,
                          z,
                          thickness,
                          color
                      )
            })
            .filter(Boolean)
    }

    /**
     * Returns the outlines of the bodies that `buildAll` builds without a cut.
     * Their drill does not count.
     * @param {object} pad Pad primitive.
     * @param {'top' | 'bottom'} side Pad side.
     * @returns {number[][][]} Loops in board coordinates, none for a face without copper.
     */
    static loops(pad, side) {
        const size = PcbAssemblyPadMeshBuilder.#padSize(pad, side)
        if (!size) return []

        const copper = PcbAssemblyPadMeshBuilder.#copper(
            pad,
            PcbScene3dPadSurfaceShape.resolve(pad, size, side)
        )
        const drill = PcbAssemblyPadMeshBuilder.#drill(pad)
        return drill && PcbAssemblyPadMeshBuilder.#drillCovers(drill, copper)
            ? []
            : PcbScene3dPadOutline.polygons(copper)
    }

    /**
     * Resolves the copper of a pad face in board coordinates.
     * @param {object} pad Pad primitive.
     * @param {object} shape Shape of the face.
     * @returns {number[][][][]}
     */
    static #copper(pad, shape) {
        return PcbScene3dPadOutline.boardRegions(
            pad,
            PcbScene3dPadSurfaceShape.regions(shape)
        )
    }

    /**
     * Resolves the drill of a pad as a rectangle with round corners in board
     * axes. Its place counts from the pad's `x` and `y`, wherever the copper of
     * a face lies.
     * @param {object} pad Pad primitive.
     * @returns {{ x: number, y: number, width: number, height: number, cornerRadius: number, rotation: number } | null}
     */
    static #drill(pad) {
        const diameter = PcbAssemblyPadMeshBuilder.#holeDiameter(pad)
        if (!diameter) {
            return null
        }

        const place = {
            x: Number(pad?.x || 0) + Number(pad?.holeOffsetX || 0),
            y: Number(pad?.y || 0) + Number(pad?.holeOffsetY || 0),
            rotation: Number(pad?.holeRotation ?? pad?.rotation ?? 0)
        }
        if (Number(pad?.holeShape) === RECTANGULAR_HOLE_SHAPE) {
            return {
                ...place,
                width: PcbAssemblyPadMeshBuilder.#firstPositive([
                    pad?.holeWidth,
                    pad?.holeGeometry?.width,
                    diameter
                ]),
                height: PcbAssemblyPadMeshBuilder.#firstPositive([
                    pad?.holeHeight,
                    pad?.holeGeometry?.height,
                    diameter
                ]),
                cornerRadius: 0
            }
        }

        const slotLength = PcbAssemblyPadMeshBuilder.#firstPositive([
            pad?.holeSlotLength,
            pad?.slotLength,
            pad?.holeGeometry?.slotLength,
            pad?.holeGeometry?.length
        ])
        return {
            ...place,
            width: Math.max(slotLength, diameter),
            height: diameter,
            cornerRadius: diameter / 2
        }
    }

    /**
     * Builds the edge of a drill in board coordinates.
     * @param {{ x: number, y: number, width: number, height: number, cornerRadius: number, rotation: number }} drill Drill.
     * @returns {number[][]}
     */
    static #drillLoop(drill) {
        const [[loop]] = PcbScene3dPadOutline.boardRegions(drill, [
            [
                PcbScene3dPadSurfaceShape.roundedLoop(
                    drill.width,
                    drill.height,
                    drill.cornerRadius
                )
            ]
        ])
        return loop
    }

    /**
     * Returns true when a drill leaves no copper, because no edge of the copper
     * reaches past it. Drills are convex, so the corners of the copper decide.
     * @param {{ x: number, y: number, width: number, height: number, cornerRadius: number, rotation: number }} drill Drill.
     * @param {number[][][][]} regions Copper in board coordinates.
     * @returns {boolean}
     */
    static #drillCovers(drill, regions) {
        const angle = (-drill.rotation * Math.PI) / 180
        const cosine = Math.cos(angle)
        const sine = Math.sin(angle)
        const straightX = drill.width / 2 - drill.cornerRadius
        const straightY = drill.height / 2 - drill.cornerRadius

        return regions.every(([outer]) =>
            outer.every(([x, y]) => {
                const dx = x - drill.x
                const dy = y - drill.y
                const reachX = Math.abs(dx * cosine - dy * sine) - straightX
                const reachY = Math.abs(dx * sine + dy * cosine) - straightY
                return (
                    Math.hypot(Math.max(reachX, 0), Math.max(reachY, 0)) <=
                    drill.cornerRadius + GEOMETRY_EPSILON
                )
            })
        )
    }

    /**
     * Resolves the drill diameter of a pad.
     * @param {object} pad Pad primitive.
     * @returns {number} Zero without a hole.
     */
    static #holeDiameter(pad) {
        return PcbAssemblyPadMeshBuilder.#firstPositive([
            pad?.holeDiameter,
            pad?.drillDiameter,
            pad?.holeSize,
            pad?.drill,
            pad?.holeGeometry?.diameter,
            pad?.holeGeometry?.width
        ])
    }

    /**
     * Resolves side-specific pad dimensions.
     * @param {object} pad Pad primitive.
     * @param {'top' | 'bottom'} side Pad side.
     * @returns {{ width: number, height: number } | null}
     */
    static #padSize(pad, side) {
        const prefix = side === 'bottom' ? 'sizeBottom' : 'sizeTop'
        const candidates = PcbScene3dPadCopperSide.reaches(pad, side)
            ? [
                  [pad?.[prefix + 'X'], pad?.[prefix + 'Y']],
                  [pad?.sizeMidX, pad?.sizeMidY]
              ]
            : []
        if (PcbAssemblyPadMeshBuilder.#hasPlainSize(pad, side)) {
            candidates.push([
                pad?.width ?? pad?.sizeX ?? pad?.diameter,
                pad?.height ?? pad?.sizeY ?? pad?.diameter
            ])
        }

        for (const [sizeX, sizeY] of candidates) {
            const width = PcbAssemblyPadMeshBuilder.#firstPositive([
                sizeX,
                sizeY
            ])
            const height = PcbAssemblyPadMeshBuilder.#firstPositive([
                sizeY,
                sizeX
            ])
            if (width) {
                return {
                    width: Math.max(width, 1),
                    height: Math.max(height, 1)
                }
            }
        }

        return null
    }

    /**
     * Returns true when the size a pad states for no face in particular counts
     * for one board face. A pad with a hole reaches both faces, any other one
     * the face of its layer, or the top without a layer.
     * @param {object} pad Pad primitive.
     * @param {'top' | 'bottom'} side Pad side.
     * @returns {boolean}
     */
    static #hasPlainSize(pad, side) {
        const statesFaceSize = [
            pad?.sizeTopX,
            pad?.sizeTopY,
            pad?.sizeMidX,
            pad?.sizeMidY,
            pad?.sizeBottomX,
            pad?.sizeBottomY
        ].some((size) => Number(size || 0) > 0)
        if (statesFaceSize) return false
        if (PcbAssemblyPadMeshBuilder.#holeDiameter(pad)) return true

        return PcbScene3dCopperLayerFilter.hasLayer(pad)
            ? PcbScene3dCopperLayerFilter.side(pad) === side
            : side === 'top'
    }

    /**
     * Returns the first positive finite number.
     * @param {unknown[]} values Candidate values.
     * @returns {number}
     */
    static #firstPositive(values) {
        for (const value of values) {
            const number = Number(value)
            if (Number.isFinite(number) && number > 0) {
                return number
            }
        }

        return 0
    }
}
