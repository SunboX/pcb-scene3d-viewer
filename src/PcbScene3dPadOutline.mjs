import earcut from 'earcut'
import polygonClipping from 'polygon-clipping'
import { CircuitJsonUnits } from 'circuitjson-toolkit'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'

const MIN_REGION_AREA = 0.001
const MIN_MITER = 0.25

/**
 * Carries the copper outline of pads that are no circle or rectangle. The
 * outline is kept as regions of loops around the middle of its box, in mils and
 * in the axes of the unturned pad: the first loop of a region is its edge, the
 * others are areas without copper.
 */
export class PcbScene3dPadOutline {
    /**
     * Normalizes a board-space outline. Outlines state areas without copper and
     * separate islands with lines that run back on themselves, so the loop is
     * split into its real areas here. Outlines that fill their box are plain
     * rectangles and need no regions.
     * @param {unknown} points Outline points in board millimeters.
     * @param {number} rotationDeg Turn of the pad on the board.
     * @returns {{ center: { x: number, y: number }, size: { width: number, height: number }, fields: { outlineRegions?: number[][][][] } } | null}
     */
    static fromBoardPoints(points, rotationDeg) {
        const loop = PcbAssemblyMeshUtils.cleanLoop(
            (Array.isArray(points) ? points : [])
                .map((point) => CircuitJsonUnits.optionalPoint(point))
                .filter(Boolean)
                .map((point) => {
                    const mil = CircuitJsonUnits.pointMmToMil(point)
                    return PcbScene3dPadOutline.#rotate(
                        [mil.x, mil.y],
                        -rotationDeg
                    )
                })
        )
        const regions =
            loop.length < 3 ? [] : PcbScene3dPadOutline.#areas([[loop]])
        if (!regions.length) return null

        const bounds = PcbScene3dPadOutline.#bounds(regions)
        const middle = [
            (bounds.minX + bounds.maxX) / 2,
            (bounds.minY + bounds.maxY) / 2
        ]
        const [x, y] = PcbScene3dPadOutline.#rotate(middle, rotationDeg)

        const width = bounds.maxX - bounds.minX
        const height = bounds.maxY - bounds.minY
        const isBox =
            regions.length === 1 &&
            regions[0].length === 1 &&
            width * height - PcbScene3dPadOutline.#area(regions[0][0]) <
                MIN_REGION_AREA

        return {
            center: { x, y },
            size: { width, height },
            fields: isBox
                ? {}
                : {
                      outlineRegions: PcbScene3dPadOutline.#map(
                          regions,
                          (point) => [
                              point[0] - middle[0],
                              point[1] - middle[1]
                          ]
                      )
                  }
        }
    }

    /**
     * Returns the outline regions of one pad.
     * @param {object | undefined} pad Normalized pad.
     * @returns {number[][][][]} Empty for pads without an outline of their own.
     */
    static regions(pad) {
        return Array.isArray(pad?.outlineRegions) ? pad.outlineRegions : []
    }

    /**
     * States the outline of one pad for its face specs.
     * @param {object | undefined} pad Normalized pad.
     * @returns {{ regions?: number[][][][] }}
     */
    static specFields(pad) {
        const regions = PcbScene3dPadOutline.regions(pad)
        return regions.length ? { regions } : {}
    }

    /**
     * Mirrors the regions of a pad face that is drawn upside down.
     * @param {{ regions?: number[][][][] }} spec Pad face spec.
     * @returns {{ regions?: number[][][][] }}
     */
    static mirroredSpec(spec) {
        if (!spec.regions) return spec

        return {
            ...spec,
            regions: PcbScene3dPadOutline.#map(spec.regions, ([x, y]) => [
                x,
                -y
            ])
        }
    }

    /**
     * Cuts loops out of regions.
     * @param {number[][][][]} regions Outline regions.
     * @param {number[][][]} loops Loops to cut out.
     * @returns {number[][][][]}
     */
    static subtract(regions, loops) {
        const cutouts = loops
            .filter((loop) => loop.length >= 3)
            .map((loop) => [loop])
        if (!regions.length || !cutouts.length) return regions
        try {
            return PcbScene3dPadOutline.#cleaned(
                polygonClipping.difference(regions, ...cutouts)
            )
        } catch {
            const rest = PcbScene3dHoleUnion.combine('difference', [
                regions,
                ...cutouts.map((cutout) => [cutout])
            ])
            return rest ? PcbScene3dPadOutline.#cleaned(rest) : regions
        }
    }

    /**
     * Moves all edges of regions a little into the copper. Every corner moves on
     * its own, so the distance has to stay below half the narrowest copper.
     * @param {number[][][][]} regions Outline regions.
     * @param {number} distance Distance in mils.
     * @returns {number[][][][]}
     */
    static inset(regions, distance) {
        return regions.map((loops) =>
            loops.map((loop, index) =>
                PcbScene3dPadOutline.#insetLoop(
                    loop,
                    (index === 0) === PcbScene3dPadOutline.#signedArea(loop) > 0
                        ? distance
                        : -distance
                )
            )
        )
    }

    /**
     * Moves the edges of one loop to their left.
     * @param {number[][]} loop Loop points.
     * @param {number} distance Distance in mils, negative to the right.
     * @returns {number[][]}
     */
    static #insetLoop(loop, distance) {
        const normals = loop.map(([x, y], index) => {
            const [nextX, nextY] = loop[(index + 1) % loop.length]
            const length = Math.hypot(nextX - x, nextY - y) || 1
            return [(y - nextY) / length, (nextX - x) / length]
        })

        return loop.map(([x, y], index) => {
            const [beforeX, beforeY] = normals.at(index - 1)
            const [afterX, afterY] = normals[index]
            const scale =
                distance /
                Math.max(1 + beforeX * afterX + beforeY * afterY, MIN_MITER)
            return [
                x + (beforeX + afterX) * scale,
                y + (beforeY + afterY) * scale
            ]
        })
    }

    /**
     * Places regions on the board as polygons without inner loops.
     * @param {object} pad Normalized pad.
     * @param {number[][][][]} [regions] Regions to place.
     * @returns {{ x: number, y: number }[][]}
     */
    static boardPolygons(pad, regions = PcbScene3dPadOutline.regions(pad)) {
        return PcbScene3dPadOutline.boardRegions(pad, regions)
            .flatMap((loops) =>
                loops.length > 1
                    ? PcbScene3dPadOutline.#triangles(loops)
                    : loops
            )
            .map((loop) => loop.map(([x, y]) => ({ x, y })))
    }

    /**
     * Places regions on the board.
     * @param {object} pad Normalized pad.
     * @param {number[][][][]} [regions] Regions to place.
     * @returns {number[][][][]}
     */
    static boardRegions(pad, regions = PcbScene3dPadOutline.regions(pad)) {
        return PcbScene3dPadOutline.#map(regions, (point) => {
            const [x, y] = PcbScene3dPadOutline.#rotate(
                point,
                Number(pad?.rotation || 0)
            )
            return [Number(pad?.x || 0) + x, Number(pad?.y || 0) + y]
        })
    }

    /**
     * Builds the copper body of regions around the height zero.
     * @param {any} THREE Three.js namespace.
     * @param {number[][][][]} regions Outline regions.
     * @param {number} thickness Copper thickness in mils.
     * @returns {any}
     */
    static buildGeometry(THREE, regions, thickness) {
        const shapes = regions.map(([outer, ...holes]) => {
            const shape = PcbScene3dPadOutline.#trace(new THREE.Shape(), outer)
            holes.forEach((hole) =>
                shape.holes.push(
                    PcbScene3dPadOutline.#trace(new THREE.Path(), hole)
                )
            )
            return shape
        })
        const geometry = new THREE.ExtrudeGeometry(shapes, {
            depth: thickness,
            bevelEnabled: false,
            steps: 1
        })
        geometry.translate?.(0, 0, -thickness / 2)
        return geometry
    }

    /**
     * Draws one loop into a path.
     * @param {any} path Three.js path.
     * @param {number[][]} loop Loop points.
     * @returns {any}
     */
    static #trace(path, loop) {
        loop.forEach(([x, y], index) =>
            index ? path.lineTo(x, y) : path.moveTo(x, y)
        )
        path.closePath()
        return path
    }

    /**
     * Splits one region into triangles.
     * @param {number[][][]} loops Loops of the region.
     * @returns {number[][][]}
     */
    static #triangles(loops) {
        const points = loops.flat()
        const holeIndexes = []
        loops.slice(0, -1).reduce((start, loop) => {
            holeIndexes.push(start + loop.length)
            return start + loop.length
        }, 0)
        const indexes = earcut(points.flat(), holeIndexes, 2)

        return Array.from({ length: indexes.length / 3 }, (_, index) =>
            indexes
                .slice(index * 3, index * 3 + 3)
                .map((pointIndex) => points[pointIndex])
        )
    }

    /**
     * Resolves the real areas of polygons.
     * @param {number[][][][]} polygons Polygons.
     * @returns {number[][][][]}
     */
    static #areas(polygons) {
        try {
            return PcbScene3dPadOutline.#cleaned(
                polygonClipping.union(...polygons)
            )
        } catch {
            return PcbScene3dPadOutline.#cleaned(polygons)
        }
    }

    /**
     * Drops repeated points and loops without an area.
     * @param {number[][][][]} regions Candidate regions.
     * @returns {number[][][][]}
     */
    static #cleaned(regions) {
        return regions
            .map((loops) =>
                loops.map((loop) => PcbAssemblyMeshUtils.cleanLoop(loop))
            )
            .filter(([outer]) => PcbScene3dPadOutline.#hasArea(outer))
            .map(([outer, ...holes]) => [
                outer,
                ...holes.filter((hole) => PcbScene3dPadOutline.#hasArea(hole))
            ])
    }

    /**
     * Returns true for loops that enclose an area.
     * @param {number[][]} loop Loop points.
     * @returns {boolean}
     */
    static #hasArea(loop) {
        return (
            loop.length >= 3 &&
            PcbScene3dPadOutline.#area(loop) > MIN_REGION_AREA
        )
    }

    /**
     * Resolves the area one loop encloses.
     * @param {number[][]} loop Loop points.
     * @returns {number}
     */
    static #area(loop) {
        return Math.abs(PcbScene3dPadOutline.#signedArea(loop))
    }

    /**
     * Resolves the area of one loop, negative for clockwise loops.
     * @param {number[][]} loop Loop points.
     * @returns {number}
     */
    static #signedArea(loop) {
        return (
            loop.reduce((sum, [x, y], index) => {
                const [nextX, nextY] = loop[(index + 1) % loop.length]
                return sum + x * nextY - nextX * y
            }, 0) / 2
        )
    }

    /**
     * Resolves the box around regions.
     * @param {number[][][][]} regions Outline regions.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #bounds(regions) {
        return regions
            .flatMap(([outer]) => outer)
            .reduce(
                (bounds, [x, y]) => ({
                    minX: Math.min(bounds.minX, x),
                    minY: Math.min(bounds.minY, y),
                    maxX: Math.max(bounds.maxX, x),
                    maxY: Math.max(bounds.maxY, y)
                }),
                {
                    minX: Infinity,
                    minY: Infinity,
                    maxX: -Infinity,
                    maxY: -Infinity
                }
            )
    }

    /**
     * Applies one step to every point of regions.
     * @param {number[][][][]} regions Outline regions.
     * @param {(point: number[]) => number[]} step Point step.
     * @returns {number[][][][]}
     */
    static #map(regions, step) {
        return regions.map((loops) =>
            loops.map((loop) => loop.map((point) => step(point)))
        )
    }

    /**
     * Turns one point around the origin.
     * @param {number[]} point Point.
     * @param {number} angleDeg Counter-clockwise angle in degrees.
     * @returns {number[]}
     */
    static #rotate([x, y], angleDeg) {
        if (!angleDeg) return [x, y]
        const angle = (angleDeg * Math.PI) / 180
        const cosine = Math.cos(angle)
        const sine = Math.sin(angle)
        return [x * cosine - y * sine, x * sine + y * cosine]
    }
}

Object.freeze(PcbScene3dPadOutline.prototype)
Object.freeze(PcbScene3dPadOutline)
