import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'

const RECTANGULAR_PAD_SHAPE = 2
const ROUND_PAD_SHAPE = 1
const GEOMETRY_EPSILON = 0.001
// The distance between a curve and its straight pieces, 0.005 mm.
const CURVE_TOLERANCE_MIL = 0.2
const MIN_CORNER_SEGMENTS = 3
const MAX_CORNER_SEGMENTS = 8

/**
 * Resolves the copper shape of one pad face. The 3D view and exported boards
 * both take it from here, so that they show the same copper.
 */
export class PcbScene3dPadSurfaceShape {
    /**
     * Resolves kind, corner radius, and place of the copper on one face.
     * @param {{ shapeTop?: number, shapeMid?: number, shapeBottom?: number, hasRoundedRect?: boolean, roundedRectShapeTop?: number | null, roundedRectShapeBottom?: number | null, cornerRadiusTop?: number | null, cornerRadiusBottom?: number | null, offsetTopX?: number, offsetTopY?: number, offsetBottomX?: number, offsetBottomY?: number, outlineRegions?: number[][][][] }} pad Normalized pad.
     * @param {{ width: number, height: number }} size Copper size of the face in mils.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {{ width: number, height: number, kind: 'circle' | 'rect' | 'rounded-rect' | 'polygon', radius: number, cornerRadius: number, regions?: number[][][][], offsetX: number, offsetY: number }}
     */
    static resolve(pad, size, side) {
        const cornerRadius = PcbScene3dPadSurfaceShape.#cornerRadius(
            pad,
            size,
            side
        )
        const offset = PcbScene3dPadSurfaceShape.#offset(pad, side)

        return {
            width: size.width,
            height: size.height,
            kind: PcbScene3dPadSurfaceShape.#kind(
                pad,
                size,
                cornerRadius,
                side
            ),
            radius: Math.max(size.width, size.height) / 2,
            cornerRadius,
            ...PcbScene3dPadOutline.specFields(pad),
            offsetX: offset.x,
            offsetY: offset.y
        }
    }

    /**
     * Resolves the copper of one face as regions around the pad's `x` and `y`,
     * in the axes of the unturned pad.
     * @param {{ width: number, height: number, kind: string, cornerRadius: number, regions?: number[][][][], offsetX: number, offsetY: number }} shape Resolved shape.
     * @returns {number[][][][]}
     */
    static regions(shape) {
        const regions = shape.regions || [
            [
                PcbScene3dPadSurfaceShape.roundedLoop(
                    shape.width,
                    shape.height,
                    shape.kind === 'circle' ? shape.radius : shape.cornerRadius
                )
            ]
        ]

        return regions.map((loops) =>
            loops.map((loop) =>
                loop.map(([x, y]) => [x + shape.offsetX, y + shape.offsetY])
            )
        )
    }

    /**
     * Builds a counterclockwise rectangle with round corners around the origin.
     * The largest radius gives a circle or an oval, none a plain rectangle.
     * Corners get as many points as their size needs.
     * @param {number} width Width in mils.
     * @param {number} height Height in mils.
     * @param {number} cornerRadius Corner radius in mils.
     * @param {number} [pieces] Optional sampling of the matching copper mesh.
     * @returns {number[][]}
     */
    static roundedLoop(width, height, cornerRadius, pieces) {
        const halfWidth = width / 2
        const halfHeight = height / 2
        const radius = Math.min(
            Math.max(Number(cornerRadius || 0), 0),
            halfWidth,
            halfHeight
        )
        const isSharp = radius <= GEOMETRY_EPSILON
        const x = isSharp ? halfWidth : halfWidth - radius
        const y = isSharp ? halfHeight : halfHeight - radius
        const segments = isSharp
            ? 0
            : (pieces ?? PcbScene3dPadSurfaceShape.#cornerSegments(radius))

        return [
            [-x, -y, Math.PI],
            [x, -y, -Math.PI / 2],
            [x, y, 0],
            [-x, y, Math.PI / 2]
        ].flatMap(([centerX, centerY, start]) =>
            isSharp
                ? [[centerX, centerY]]
                : Array.from({ length: segments + 1 }, (_, index) => {
                      const angle = start + (Math.PI / 2) * (index / segments)
                      return [
                          centerX + Math.cos(angle) * radius,
                          centerY + Math.sin(angle) * radius
                      ]
                  })
        )
    }

    /**
     * Resolves into how many straight pieces one corner is split.
     * @param {number} radius Corner radius in mils.
     * @returns {number}
     */
    static #cornerSegments(radius) {
        const step =
            2 * Math.acos(Math.max(1 - CURVE_TOLERANCE_MIL / radius, 0))
        return Math.min(
            Math.max(Math.ceil(Math.PI / 2 / step), MIN_CORNER_SEGMENTS),
            MAX_CORNER_SEGMENTS
        )
    }

    /**
     * Resolves the authored pad kind for one face.
     * @param {object} pad Normalized pad.
     * @param {{ width: number, height: number }} size Copper size.
     * @param {number} cornerRadius Corner radius in mils.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {'circle' | 'rect' | 'rounded-rect' | 'polygon'}
     */
    static #kind(pad, size, cornerRadius, side) {
        if (PcbScene3dPadOutline.regions(pad).length) {
            return 'polygon'
        }

        const isCircle =
            PcbScene3dPadSurfaceShape.#shapeCode(pad, side) !==
                RECTANGULAR_PAD_SHAPE &&
            Math.abs(size.width - size.height) < GEOMETRY_EPSILON
        if (isCircle) {
            return 'circle'
        }

        return cornerRadius > GEOMETRY_EPSILON ? 'rounded-rect' : 'rect'
    }

    /**
     * Resolves the effective pad shape code for one face, including any
     * rounded-rect extension override when present.
     * @param {object} pad Normalized pad.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {number}
     */
    static #shapeCode(pad, side) {
        const isBottom = side === 'bottom'
        const roundedShape = isBottom
            ? pad?.roundedRectShapeBottom
            : pad?.roundedRectShapeTop
        // An empty field states no shape, it is not the shape number zero.
        if (pad?.hasRoundedRect && Number.isInteger(roundedShape)) {
            return roundedShape
        }

        return Number(
            isBottom
                ? pad?.shapeBottom || pad?.shapeMid || pad?.shapeTop || 0
                : pad?.shapeTop || pad?.shapeMid || pad?.shapeBottom || 0
        )
    }

    /**
     * Resolves the visible corner radius for one face. Sources state it as a
     * percentage of the shortest side.
     * @param {object} pad Normalized pad.
     * @param {{ width: number, height: number }} size Copper size.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {number}
     */
    static #cornerRadius(pad, size, side) {
        const shortestSide = Math.min(size.width, size.height)
        const percent = Number(
            side === 'bottom' ? pad?.cornerRadiusBottom : pad?.cornerRadiusTop
        )
        if (pad?.hasRoundedRect && Number.isFinite(percent) && percent > 0) {
            return shortestSide * (percent / 100)
        }

        return PcbScene3dPadSurfaceShape.#shapeCode(pad, side) ===
            ROUND_PAD_SHAPE
            ? shortestSide / 2
            : 0
    }

    /**
     * Resolves how far the copper of one face lies beside the pad's `x` and
     * `y`. The offset turns with the pad.
     * @param {object} pad Normalized pad.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {{ x: number, y: number }}
     */
    static #offset(pad, side) {
        const [face, other] =
            side === 'bottom' ? ['Bottom', 'Top'] : ['Top', 'Bottom']

        return {
            x: Number(
                pad?.['offset' + face + 'X'] ??
                    pad?.['offset' + other + 'X'] ??
                    0
            ),
            y: Number(
                pad?.['offset' + face + 'Y'] ??
                    pad?.['offset' + other + 'Y'] ??
                    0
            )
        }
    }
}

Object.freeze(PcbScene3dPadSurfaceShape.prototype)
Object.freeze(PcbScene3dPadSurfaceShape)
