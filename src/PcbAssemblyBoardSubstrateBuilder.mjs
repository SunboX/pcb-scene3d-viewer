import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dBoardPieces } from './PcbScene3dBoardPieces.mjs'

const MAX_HOLE_POINTS = 64
const MIN_HOLE_POINTS = 8
const GEOMETRY_EPSILON = 0.001
const DRILL_QUALITY_POINTS = {
    low: 16,
    medium: 24,
    high: 48
}

/**
 * Builds PCB substrate meshes, including through-board drill cutouts.
 */
export class PcbAssemblyBoardSubstrateBuilder {
    /**
     * Builds a board prism from an outer outline and available drill holes. Of
     * a board that milled ways cut into pieces it is the largest one.
     * @param {string} name Mesh name.
     * @param {number[][]} outlinePoints Board outline points in mils.
     * @param {object} sceneDescription Prepared scene description.
     * @param {number} thickness Board thickness in mils.
     * @param {number[]} color Board RGB color.
     * @returns {object | null}
     */
    static build(name, outlinePoints, sceneDescription, thickness, color) {
        return (
            PcbAssemblyBoardSubstrateBuilder.buildPieces(
                name,
                outlinePoints,
                sceneDescription,
                thickness,
                color
            )[0] || null
        )
    }

    /**
     * Builds a prism for each piece that the holes leave of a board. Formats
     * for solids expect a mesh of its own for each of them.
     * @param {string} name Mesh name.
     * @param {number[][]} outlinePoints Board outline points in mils.
     * @param {object} sceneDescription Prepared scene description.
     * @param {number} thickness Board thickness in mils.
     * @param {number[]} color Board RGB color.
     * @returns {object[]} Meshes, the largest one first.
     */
    static buildPieces(
        name,
        outlinePoints,
        sceneDescription,
        thickness,
        color
    ) {
        const outer = PcbAssemblyMeshUtils.cleanLoop(outlinePoints)
        if (outer.length < 3) {
            return []
        }

        const [outline, ...holes] = [
            outer,
            ...PcbAssemblyBoardSubstrateBuilder.#boardHoleLoops(
                sceneDescription
            )
        ].map((loop) => loop.map(([x, y]) => ({ x, y })))
        return PcbScene3dBoardPieces.resolve(
            outline,
            holes.map((points) => ({ points }))
        ).map((piece) => {
            const [pieceOutline, ...pieceHoles] = [
                piece.outline,
                ...piece.holes.map(({ points }) => points)
            ].map((ring) => ring.map(({ x, y }) => [x, y]))
            return PcbAssemblyMeshUtils.prismWithHoles(
                name,
                pieceOutline,
                pieceHoles,
                0,
                thickness,
                color
            )
        })
    }

    /**
     * Resolves all usable board hole loops. The cutouts of the silkscreen are
     * none, because they also keep it away from pads.
     * @param {object} sceneDescription Prepared scene description.
     * @returns {number[][][]}
     */
    static #boardHoleLoops(sceneDescription) {
        const rawLoops = [
            ...PcbAssemblyBoardSubstrateBuilder.#explicitCutoutLoops(
                sceneDescription
            ),
            ...PcbAssemblyBoardSubstrateBuilder.#primitiveHoleLoops(
                sceneDescription
            )
        ]
        const seen = new Set()
        const holes = []

        for (const loop of rawLoops) {
            const normalized =
                PcbAssemblyBoardSubstrateBuilder.#normalizeHoleLoop(loop)
            if (
                normalized.length < 3 ||
                Math.abs(
                    PcbAssemblyBoardSubstrateBuilder.#signedArea(normalized)
                ) <= GEOMETRY_EPSILON
            ) {
                continue
            }

            const signature =
                PcbAssemblyBoardSubstrateBuilder.#holeSignature(normalized)
            if (seen.has(signature)) {
                continue
            }
            seen.add(signature)
            holes.push(normalized)
        }

        return holes
    }

    /**
     * Reads explicit board cutout contours from the scene board metadata.
     * @param {object} sceneDescription Prepared scene description.
     * @returns {Array<Array<object | number[]>>}
     */
    static #explicitCutoutLoops(sceneDescription) {
        return PcbAssemblyBoardSubstrateBuilder.#array(
            sceneDescription?.board?.cutouts
        )
            .map((cutout) => cutout?.points || cutout?.vertices || cutout)
            .filter((loop) => Array.isArray(loop))
    }

    /**
     * Builds hole contours from pads and vias.
     * @param {object} sceneDescription Prepared scene description.
     * @returns {number[][][]}
     */
    static #primitiveHoleLoops(sceneDescription) {
        const detail = sceneDescription?.detail || {}
        const pointCount =
            PcbAssemblyBoardSubstrateBuilder.#drillQualityPointCount(
                detail?.drillQuality
            )
        return [
            ...PcbAssemblyBoardSubstrateBuilder.#array(detail.pads).map((pad) =>
                PcbAssemblyBoardSubstrateBuilder.#padHoleLoop(pad, pointCount)
            ),
            ...PcbAssemblyBoardSubstrateBuilder.#array(detail.vias).map((via) =>
                PcbAssemblyBoardSubstrateBuilder.#viaHoleLoop(via, pointCount)
            )
        ].filter(Boolean)
    }

    /**
     * Builds a pad drill loop.
     * @param {object} pad Pad primitive.
     * @param {number} pointCount Circular drill point count.
     * @returns {number[][] | null}
     */
    static #padHoleLoop(pad, pointCount) {
        const diameter = PcbAssemblyBoardSubstrateBuilder.#firstPositive([
            pad?.holeDiameter,
            pad?.drillDiameter,
            pad?.holeSize,
            pad?.drill,
            pad?.holeGeometry?.diameter,
            pad?.holeGeometry?.width
        ])
        if (!diameter) {
            return null
        }

        const x = Number(pad?.x) + Number(pad?.holeOffsetX || 0)
        const y = Number(pad?.y) + Number(pad?.holeOffsetY || 0)
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return null
        }

        if (Number(pad?.holeShape) === 1) {
            const width = PcbAssemblyBoardSubstrateBuilder.#firstPositive([
                pad?.holeWidth,
                pad?.holeGeometry?.width,
                diameter
            ])
            const height = PcbAssemblyBoardSubstrateBuilder.#firstPositive([
                pad?.holeHeight,
                pad?.holeGeometry?.height,
                diameter
            ])
            return PcbAssemblyBoardSubstrateBuilder.#rotatedPoints(
                PcbAssemblyBoardSubstrateBuilder.#rectanglePoints(
                    x,
                    y,
                    width,
                    height
                ),
                x,
                y,
                Number(pad?.holeRotation ?? pad?.rotation ?? 0)
            )
        }

        const slotLength = PcbAssemblyBoardSubstrateBuilder.#firstPositive([
            pad?.holeSlotLength,
            pad?.slotLength,
            pad?.holeGeometry?.slotLength,
            pad?.holeGeometry?.length
        ])
        if (slotLength > diameter) {
            return PcbAssemblyBoardSubstrateBuilder.#rotatedPoints(
                PcbAssemblyMeshUtils.capsulePoints(
                    x - (slotLength - diameter) / 2,
                    y,
                    x + (slotLength - diameter) / 2,
                    y,
                    diameter / 2
                ),
                x,
                y,
                Number(pad?.holeRotation ?? pad?.rotation ?? 0)
            )
        }

        return PcbAssemblyMeshUtils.circlePoints(x, y, diameter / 2, pointCount)
    }

    /**
     * Builds axis-aligned rectangular aperture points.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} width Width.
     * @param {number} height Height.
     * @returns {number[][]} Rectangle points.
     */
    static #rectanglePoints(x, y, width, height) {
        const halfWidth = width / 2
        const halfHeight = height / 2
        return [
            [x - halfWidth, y - halfHeight],
            [x + halfWidth, y - halfHeight],
            [x + halfWidth, y + halfHeight],
            [x - halfWidth, y + halfHeight]
        ]
    }

    /**
     * Builds a via drill loop.
     * @param {object} via Via primitive.
     * @param {number} pointCount Circular drill point count.
     * @returns {number[][] | null}
     */
    static #viaHoleLoop(via, pointCount) {
        const diameter = PcbAssemblyBoardSubstrateBuilder.#firstPositive([
            via?.holeDiameter,
            via?.drillDiameter,
            via?.holeSize,
            via?.drill
        ])
        const x = Number(via?.x)
        const y = Number(via?.y)

        return diameter && Number.isFinite(x) && Number.isFinite(y)
            ? PcbAssemblyMeshUtils.circlePoints(x, y, diameter / 2, pointCount)
            : null
    }

    /**
     * Normalizes one candidate hole contour.
     * @param {Array<object | number[]>} loop Candidate loop.
     * @returns {number[][]}
     */
    static #normalizeHoleLoop(loop) {
        const points = PcbAssemblyMeshUtils.cleanLoop(
            PcbAssemblyBoardSubstrateBuilder.#array(loop).map((point) => [
                Number(point?.x ?? point?.[0]),
                Number(point?.y ?? point?.[1])
            ])
        )

        return PcbAssemblyBoardSubstrateBuilder.#simplifyLoop(points)
    }

    /**
     * Reduces very dense circular cutouts to export-friendly loops.
     * @param {number[][]} loop Source loop.
     * @returns {number[][]}
     */
    static #simplifyLoop(loop) {
        if (loop.length <= MAX_HOLE_POINTS) {
            return loop
        }

        const target = Math.max(MAX_HOLE_POINTS, MIN_HOLE_POINTS)
        const step = loop.length / target
        return PcbAssemblyMeshUtils.cleanLoop(
            Array.from({ length: target }, (_entry, index) => {
                return loop[Math.floor(index * step)]
            })
        )
    }

    /**
     * Rotates points around a center.
     * @param {number[][]} points Source points.
     * @param {number} centerX Center X.
     * @param {number} centerY Center Y.
     * @param {number} rotationDeg Rotation in degrees.
     * @returns {number[][]}
     */
    static #rotatedPoints(points, centerX, centerY, rotationDeg) {
        if (Math.abs(Number(rotationDeg || 0)) < GEOMETRY_EPSILON) {
            return points
        }

        const angle = (Number(rotationDeg || 0) * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        return points.map((point) => {
            const dx = point[0] - centerX
            const dy = point[1] - centerY
            return [
                centerX + dx * cos - dy * sin,
                centerY + dx * sin + dy * cos
            ]
        })
    }

    /**
     * Builds a stable duplicate key for one hole loop.
     * @param {number[][]} loop Hole loop.
     * @returns {string}
     */
    static #holeSignature(loop) {
        const bounds = PcbAssemblyBoardSubstrateBuilder.#bounds(loop)
        return [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY]
            .map((value) => String(Math.round(value * 10) / 10))
            .join(':')
    }

    /**
     * Computes point bounds.
     * @param {number[][]} points Points.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #bounds(points) {
        return points.reduce(
            (bounds, point) => ({
                minX: Math.min(bounds.minX, point[0]),
                minY: Math.min(bounds.minY, point[1]),
                maxX: Math.max(bounds.maxX, point[0]),
                maxY: Math.max(bounds.maxY, point[1])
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
     * Computes signed polygon area.
     * @param {number[][]} points Polygon points.
     * @returns {number}
     */
    static #signedArea(points) {
        let area = 0
        for (let index = 0; index < points.length; index += 1) {
            const current = points[index]
            const next = points[(index + 1) % points.length]
            area += current[0] * next[1] - next[0] * current[1]
        }
        return area / 2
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

    /**
     * Resolves circular drill sampling from scene detail quality metadata.
     * @param {unknown} value Candidate quality.
     * @returns {number}
     */
    static #drillQualityPointCount(value) {
        const quality = String(value || 'medium').toLowerCase()
        return DRILL_QUALITY_POINTS[quality] || DRILL_QUALITY_POINTS.medium
    }

    /**
     * Normalizes a value to an array.
     * @param {unknown} value Candidate value.
     * @returns {any[]}
     */
    static #array(value) {
        return Array.isArray(value) ? value : []
    }
}
