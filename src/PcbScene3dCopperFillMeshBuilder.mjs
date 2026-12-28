import { PcbScene3dCopperFillAreaClipper } from './PcbScene3dCopperFillAreaClipper.mjs'
import { PcbScene3dCopperFillCoverageContext } from './PcbScene3dCopperFillCoverageContext.mjs'
import { PcbScene3dCopperFillLoopSetResolver } from './PcbScene3dCopperFillLoopSetResolver.mjs'
import { PcbScene3dCopperFillPolygonBoolean } from './PcbScene3dCopperFillPolygonBoolean.mjs'
import { PcbScene3dDrawnCopperAreas } from './PcbScene3dDrawnCopperAreas.mjs'
import { PcbScene3dCopperOcclusionClipper } from './PcbScene3dCopperOcclusionClipper.mjs'
import { PcbScene3dCopperOcclusionGeometry } from './PcbScene3dCopperOcclusionGeometry.mjs'
import { PcbScene3dPolygonTriangulator } from './PcbScene3dPolygonTriangulator.mjs'
import { PcbScene3dTriangleBuffer } from './PcbScene3dTriangleBuffer.mjs'

/**
 * Builds saved copper fill meshes for the interactive 3D scene.
 */
export class PcbScene3dCopperFillMeshBuilder {
    /**
     * Builds one combined copper fill mesh.
     * @param {any} THREE Three.js namespace.
     * @param {Iterable<object>} fills Filled copper primitives.
     * @param {number} z Center Z.
     * @param {number} thickness Visual copper thickness.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint Board normalizer.
     * @param {boolean} mirrorY Whether to mirror underside Y coordinates.
     * @param {any} material Copper material.
     * @param {{ x: number, y: number }[][]} [cutouts] Optional normalized overlay cutouts.
     * @param {{ surfaceOnly?: boolean, keepSideWalls?: boolean, deferNormals?: boolean, clipContainedFillOverlaps?: boolean, loopSets?: { outer: number[][], holes: number[][][], bounds: object }[], coverageContext?: object, cutter?: import('./PcbScene3dPrismCutter.mjs').PcbScene3dPrismCutter }} [options] Optional mesh options. `cutter` was prepared for the cutouts.
     * @returns {any | null}
     */
    static build(
        THREE,
        fills,
        z,
        thickness,
        normalizeBoardPoint,
        mirrorY,
        material,
        cutouts = [],
        options = {}
    ) {
        const positions = new PcbScene3dTriangleBuffer()
        const halfThickness = Math.max(Number(thickness || 0), 0.001) / 2
        const bottomZ = Number(z || 0) - halfThickness
        const topZ = Number(z || 0) + halfThickness
        const clipsOverlaps =
            PcbScene3dCopperFillMeshBuilder.#shouldClipContainedFillOverlaps(
                options
            )
        // Only the overlaps need all fills at the same time.
        const loopSets = Array.isArray(options?.loopSets)
            ? options.loopSets
            : PcbScene3dCopperFillLoopSetResolver[
                  clipsOverlaps ? 'resolve' : 'iterate'
              ](fills, normalizeBoardPoint, mirrorY)

        if (clipsOverlaps) {
            PcbScene3dCopperFillMeshBuilder.#appendClippedFillPositions(
                THREE,
                positions,
                loopSets,
                bottomZ,
                topZ,
                options
            )
        } else {
            for (const loopSet of loopSets) {
                PcbScene3dCopperFillMeshBuilder.#appendNormalizedLoopSetPositions(
                    positions,
                    loopSet,
                    bottomZ,
                    topZ,
                    options
                )
            }
        }

        if (!positions.length) {
            return null
        }

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions.values, 3)
        )
        const clippedGeometry = PcbScene3dCopperFillMeshBuilder.#clipGeometry(
            THREE,
            geometry,
            cutouts,
            options
        )
        if (!clippedGeometry) {
            return null
        }

        const mesh = new THREE.Mesh(clippedGeometry, material)
        mesh.name = 'copper-fills'
        return mesh
    }

    /**
     * Clips fill geometry against optional overlay cutouts.
     * @param {any} THREE Three.js namespace.
     * @param {any} geometry Source fill geometry.
     * @param {{ x: number, y: number }[][]} cutouts Normalized overlay cutouts.
     * @param {{ cutter?: import('./PcbScene3dPrismCutter.mjs').PcbScene3dPrismCutter, deferNormals?: boolean }} options Prepared cutter and whether the caller finishes the mesh.
     * @returns {any | null}
     */
    static #clipGeometry(THREE, geometry, cutouts, options) {
        const cutter = options?.cutter
        if (options?.deferNormals) {
            const clipped = PcbScene3dCopperOcclusionGeometry.filter(
                THREE,
                geometry,
                cutouts,
                cutter
            )
            return clipped.getAttribute?.('position')?.count === 0
                ? null
                : clipped
        }
        if (!Array.isArray(cutouts) || !cutouts.length) {
            geometry.computeVertexNormals?.()
            return geometry
        }

        return PcbScene3dCopperOcclusionClipper.filter(
            THREE,
            geometry,
            cutouts,
            cutter
        )
    }

    /**
     * Appends fill positions while removing duplicate overlap surfaces. A fill
     * is only compared with the earlier ones near it, since a board can have
     * thousands of them.
     * @param {any} THREE Three.js namespace.
     * @param {PcbScene3dTriangleBuffer} positions Position buffer.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }[]} loopSets Normalized fill islands.
     * @param {number} bottomZ Lower Z.
     * @param {number} topZ Upper Z.
     * @param {{ surfaceOnly?: boolean, keepSideWalls?: boolean, clipContainedFillOverlaps?: boolean, coverageContext?: object }} options Mesh options.
     * @returns {void}
     */
    static #appendClippedFillPositions(
        THREE,
        positions,
        loopSets,
        bottomZ,
        topZ,
        options
    ) {
        const drawnAreas = new PcbScene3dDrawnCopperAreas(loopSets)
        const emittedLoopSets = []
        let coverageContext = null

        for (
            let loopSetIndex = 0;
            loopSetIndex < loopSets.length;
            loopSetIndex += 1
        ) {
            const loopSet = loopSets[loopSetIndex]
            const earlierPolygons = drawnAreas.aroundNext()
            const polygons =
                PcbScene3dCopperFillPolygonBoolean.resolveNormalizedPolygons(
                    loopSet
                )
            const remainingLoopSets =
                earlierPolygons === null
                    ? []
                    : PcbScene3dCopperFillPolygonBoolean.resolveRemainingLoopSets(
                          loopSet,
                          earlierPolygons,
                          polygons
                      )

            if (remainingLoopSets) {
                for (const remainingLoopSet of remainingLoopSets) {
                    PcbScene3dCopperFillMeshBuilder.#appendNormalizedLoopSetPositions(
                        positions,
                        remainingLoopSet,
                        bottomZ,
                        topZ,
                        options
                    )
                }
            } else {
                if (!coverageContext) {
                    coverageContext =
                        options?.coverageContext?.matchesLoopSets?.(
                            loopSets
                        ) === true
                            ? options.coverageContext
                            : PcbScene3dCopperFillCoverageContext.fromLoopSets(
                                  loopSets
                              )
                }
                PcbScene3dCopperFillMeshBuilder.#appendTriangleClippedLoopSet(
                    THREE,
                    positions,
                    loopSet,
                    emittedLoopSets,
                    loopSetIndex,
                    coverageContext,
                    bottomZ,
                    topZ,
                    options
                )
            }

            emittedLoopSets.push(loopSet)
            drawnAreas.add(polygons)
        }
    }

    /**
     * Appends one loop set using the older triangle clipper fallback.
     * @param {any} THREE Three.js namespace.
     * @param {PcbScene3dTriangleBuffer} positions Position buffer.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }} loopSet Candidate loop set.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }[]} emittedLoopSets Already emitted loop sets.
     * @param {number} loopSetIndex Flattened candidate source index.
     * @param {object} coverageContext Prepared ordered fill coverage.
     * @param {number} bottomZ Lower Z.
     * @param {number} topZ Upper Z.
     * @param {{ surfaceOnly?: boolean, keepSideWalls?: boolean, clipContainedFillOverlaps?: boolean }} options Mesh options.
     * @returns {void}
     */
    static #appendTriangleClippedLoopSet(
        THREE,
        positions,
        loopSet,
        emittedLoopSets,
        loopSetIndex,
        coverageContext,
        bottomZ,
        topZ,
        options
    ) {
        if (
            emittedLoopSets.some((emittedLoopSet) =>
                PcbScene3dCopperFillMeshBuilder.#containsLoopSet(
                    emittedLoopSet,
                    loopSet
                )
            )
        ) {
            return
        }

        const loopPositions = new PcbScene3dTriangleBuffer()
        PcbScene3dCopperFillMeshBuilder.#appendNormalizedLoopSetPositions(
            loopPositions,
            loopSet,
            bottomZ,
            topZ,
            options
        )
        positions.append(
            PcbScene3dCopperFillMeshBuilder.#clipPositionsAgainstCoverage(
                THREE,
                loopPositions,
                coverageContext,
                loopSetIndex,
                PcbScene3dCopperFillMeshBuilder.#resolveClipSourceIndexes(
                    loopSet,
                    emittedLoopSets
                )
            )
        )
    }

    /**
     * Resolves indexes of earlier loop sets that can overlap a candidate.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }} candidate Candidate loop set.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }[]} loopSets Emitted loop sets.
     * @returns {Set<number>}
     */
    static #resolveClipSourceIndexes(candidate, loopSets) {
        const sourceIndexes = new Set()

        for (
            let sourceIndex = 0;
            sourceIndex < loopSets.length;
            sourceIndex += 1
        ) {
            const loopSet = loopSets[sourceIndex]
            if (
                PcbScene3dCopperFillMeshBuilder.#boundsOverlap(
                    candidate.bounds,
                    loopSet.bounds
                ) &&
                !PcbScene3dCopperFillMeshBuilder.#isInsideAnyHole(
                    candidate,
                    loopSet
                )
            ) {
                sourceIndexes.add(sourceIndex)
            }
        }

        return sourceIndexes
    }

    /**
     * Clips position triangles against eligible prepared fill areas.
     * @param {any} THREE Three.js namespace.
     * @param {PcbScene3dTriangleBuffer} positions Candidate triangle positions.
     * @param {object} coverageContext Prepared ordered fill coverage.
     * @param {number} beforeSourceIndex Exclusive source-order prefix.
     * @param {Set<number>} allowedSourceIndexes Eligible earlier sources.
     * @returns {ArrayLike<number>}
     */
    static #clipPositionsAgainstCoverage(
        THREE,
        positions,
        coverageContext,
        beforeSourceIndex,
        allowedSourceIndexes
    ) {
        if (!positions.length || !allowedSourceIndexes.size) {
            return positions.values
        }

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions.values, 3)
        )
        const mesh = new THREE.Mesh(geometry)
        const clippedMesh = PcbScene3dCopperFillAreaClipper.filterPrepared(
            THREE,
            mesh,
            coverageContext,
            { beforeSourceIndex, allowedSourceIndexes }
        )
        if (!clippedMesh) {
            return []
        }

        return clippedMesh.geometry.attributes.position.array
    }
    /**
     * Appends one already-normalized fill island loop set.
     * @param {PcbScene3dTriangleBuffer} positions Position buffer.
     * @param {{ outer: number[][], holes: number[][][] }} loops Fill loop set.
     * @param {number} bottomZ Lower Z.
     * @param {number} topZ Upper Z.
     * @param {{ surfaceOnly?: boolean, keepSideWalls?: boolean, clipContainedFillOverlaps?: boolean }} options Mesh options.
     * @returns {void}
     */
    static #appendNormalizedLoopSetPositions(
        positions,
        loops,
        bottomZ,
        topZ,
        options
    ) {
        const outer = loops.outer
        const holes = loops.holes || []
        const { flat, holeIndexes } =
            PcbScene3dCopperFillMeshBuilder.#flattenLoops(outer, holes)
        const triangles = PcbScene3dPolygonTriangulator.triangulate(
            flat,
            holeIndexes
        )
        if (!triangles.length) {
            return
        }

        PcbScene3dCopperFillMeshBuilder.#appendSurfaceTriangles(
            positions,
            flat,
            triangles,
            topZ,
            false
        )
        if (!PcbScene3dCopperFillMeshBuilder.#isSurfaceOnly(options)) {
            PcbScene3dCopperFillMeshBuilder.#appendSurfaceTriangles(
                positions,
                flat,
                triangles,
                bottomZ,
                true
            )
        } else if (!options.keepSideWalls) {
            return
        }
        PcbScene3dCopperFillMeshBuilder.#appendLoopWalls(
            positions,
            outer,
            bottomZ,
            topZ
        )
        for (const hole of holes) {
            PcbScene3dCopperFillMeshBuilder.#appendLoopWalls(
                positions,
                hole,
                bottomZ,
                topZ
            )
        }
    }

    /**
     * Resolves later fill loops fully contained by an earlier loop set.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }} loopSet Current loop set.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }[]} loopSets All loop sets.
     * @param {number} currentIndex Current loop-set index.
     * @returns {number[][][]}
     */
    static #containedLaterLoops(loopSet, loopSets, currentIndex) {
        return loopSets
            .slice(currentIndex + 1)
            .filter((candidate) =>
                PcbScene3dCopperFillMeshBuilder.#containsLoopSet(
                    loopSet,
                    candidate
                )
            )
            .map((candidate) => candidate.outer)
    }

    /**
     * Checks whether one loop set contains another fill loop.
     * @param {{ outer: number[][], holes: number[][][], bounds: object }} outerSet Outer loop set.
     * @param {{ outer: number[][], bounds: object }} candidate Candidate loop set.
     * @returns {boolean}
     */
    static #containsLoopSet(outerSet, candidate) {
        const representative =
            PcbScene3dCopperFillMeshBuilder.#representativePoint(
                candidate.outer
            )

        return (
            PcbScene3dCopperFillMeshBuilder.#boundsContainBounds(
                outerSet.bounds,
                candidate.bounds
            ) &&
            candidate.outer.every((point) =>
                PcbScene3dCopperFillMeshBuilder.#pointInPolygon(
                    point,
                    outerSet.outer
                )
            ) &&
            !outerSet.holes.some((hole) =>
                PcbScene3dCopperFillMeshBuilder.#pointInPolygon(
                    representative,
                    hole
                )
            )
        )
    }

    /**
     * Checks whether a fill should be represented by only its visible face.
     * @param {{ surfaceOnly?: boolean } | undefined} options Mesh options.
     * @returns {boolean}
     */
    static #isSurfaceOnly(options) {
        return options?.surfaceOnly === true
    }

    /**
     * Checks whether contained fill overlaps should be removed before meshing.
     * @param {{ clipContainedFillOverlaps?: boolean } | undefined} options Mesh options.
     * @returns {boolean}
     */
    static #shouldClipContainedFillOverlaps(options) {
        return options?.clipContainedFillOverlaps === true
    }

    /**
     * Flattens loops for triangulation.
     * @param {number[][]} outer Outer loop.
     * @param {number[][][]} holes Hole loops.
     * @returns {{ flat: Float64Array, holeIndexes: number[] }}
     */
    static #flattenLoops(outer, holes) {
        const holeIndexes = []
        let count = outer.length
        for (const hole of holes) {
            holeIndexes.push(count)
            count += hole.length
        }

        // Reuse the triangulator's coordinates when emitting faces.
        const flat = new Float64Array(count * 2)
        let offset = 0
        for (const loop of [outer, ...holes]) {
            for (const point of loop) {
                flat[offset++] = point[0]
                flat[offset++] = point[1]
            }
        }
        return { flat, holeIndexes }
    }

    /**
     * Appends top or bottom triangulated faces.
     * @param {PcbScene3dTriangleBuffer} positions Position buffer.
     * @param {Float64Array} flat Interleaved XY coordinates.
     * @param {number[]} triangles Earcut triangle indexes.
     * @param {number} z Face Z.
     * @param {boolean} reverse Whether to reverse winding.
     * @returns {void}
     */
    static #appendSurfaceTriangles(positions, flat, triangles, z, reverse) {
        for (let index = 0; index + 2 < triangles.length; index += 3) {
            const a = 2 * triangles[reverse ? index + 2 : index]
            const b = 2 * triangles[index + 1]
            const c = 2 * triangles[reverse ? index : index + 2]
            positions.appendTriangle(
                flat[a],
                flat[a + 1],
                z,
                flat[b],
                flat[b + 1],
                z,
                flat[c],
                flat[c + 1],
                z
            )
        }
    }

    /**
     * Appends vertical side walls around one loop.
     * @param {PcbScene3dTriangleBuffer} positions Position buffer.
     * @param {number[][]} loop Loop points.
     * @param {number} bottomZ Lower Z.
     * @param {number} topZ Upper Z.
     * @returns {void}
     */
    static #appendLoopWalls(positions, loop, bottomZ, topZ) {
        for (let index = 0; index < loop.length; index += 1) {
            const start = loop[index]
            const end = loop[(index + 1) % loop.length]
            const x = start[0],
                y = start[1]
            const nextX = end[0],
                nextY = end[1]

            positions.appendTriangle(
                x,
                y,
                bottomZ,
                nextX,
                nextY,
                bottomZ,
                nextX,
                nextY,
                topZ
            )
            positions.appendTriangle(
                x,
                y,
                bottomZ,
                nextX,
                nextY,
                topZ,
                x,
                y,
                topZ
            )
        }
    }

    /**
     * Computes axis-aligned bounds for one loop.
     * @param {number[][]} loop Candidate loop.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #loopBounds(loop) {
        return (loop || []).reduce(
            (bounds, point) => ({
                minX: Math.min(bounds.minX, Number(point?.[0])),
                minY: Math.min(bounds.minY, Number(point?.[1])),
                maxX: Math.max(bounds.maxX, Number(point?.[0])),
                maxY: Math.max(bounds.maxY, Number(point?.[1]))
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
     * Checks whether one bounds fully contains another.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} outer Outer bounds.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} inner Inner bounds.
     * @returns {boolean}
     */
    static #boundsContainBounds(outer, inner) {
        return (
            Number.isFinite(
                outer.minX +
                    outer.minY +
                    outer.maxX +
                    outer.maxY +
                    inner.minX +
                    inner.minY +
                    inner.maxX +
                    inner.maxY
            ) &&
            inner.minX >= outer.minX - 0.001 &&
            inner.maxX <= outer.maxX + 0.001 &&
            inner.minY >= outer.minY - 0.001 &&
            inner.maxY <= outer.maxY + 0.001
        )
    }

    /**
     * Checks whether one candidate loop set is fully inside a hole.
     * @param {{ outer: number[][], bounds: object }} candidate Candidate loop set.
     * @param {{ holes: number[][][] }} loopSet Previous loop set.
     * @returns {boolean}
     */
    static #isInsideAnyHole(candidate, loopSet) {
        return (loopSet.holes || []).some((hole) => {
            const holeBounds = PcbScene3dCopperFillMeshBuilder.#loopBounds(hole)

            return (
                PcbScene3dCopperFillMeshBuilder.#boundsContainBounds(
                    holeBounds,
                    candidate.bounds
                ) &&
                candidate.outer.every((point) =>
                    PcbScene3dCopperFillMeshBuilder.#pointInPolygon(point, hole)
                )
            )
        })
    }

    /**
     * Checks whether two bounds overlap.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} left Left bounds.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} right Right bounds.
     * @returns {boolean}
     */
    static #boundsOverlap(left, right) {
        return !(
            left.maxX < right.minX - 0.001 ||
            left.minX > right.maxX + 0.001 ||
            left.maxY < right.minY - 0.001 ||
            left.minY > right.maxY + 0.001
        )
    }

    /**
     * Resolves a representative point for one loop.
     * @param {number[][]} loop Candidate loop.
     * @returns {number[]}
     */
    static #representativePoint(loop) {
        const total = (loop || []).reduce(
            (sum, point) => [
                sum[0] + Number(point?.[0]),
                sum[1] + Number(point?.[1])
            ],
            [0, 0]
        )
        const count = Math.max((loop || []).length, 1)
        return [total[0] / count, total[1] / count]
    }

    /**
     * Checks whether a point is inside a polygon loop.
     * @param {number[]} point Candidate point.
     * @param {number[][]} polygon Polygon loop.
     * @returns {boolean}
     */
    static #pointInPolygon(point, polygon) {
        let inside = false

        for (
            let index = 0, previousIndex = polygon.length - 1;
            index < polygon.length;
            previousIndex = index, index += 1
        ) {
            const current = polygon[index]
            const previous = polygon[previousIndex]
            const currentY = Number(current?.[1])
            const previousY = Number(previous?.[1])
            const pointY = Number(point?.[1])
            const intersects =
                currentY > pointY !== previousY > pointY &&
                Number(point?.[0]) <
                    ((Number(previous?.[0]) - Number(current?.[0])) *
                        (pointY - currentY)) /
                        (previousY - currentY) +
                        Number(current?.[0])

            if (intersects) inside = !inside
        }

        return inside
    }
}
