import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbScene3dContourIndex } from './PcbScene3dContourIndex.mjs'
import { PcbScene3dHoleUnion } from './PcbScene3dHoleUnion.mjs'
import { PcbScene3dMaskTexts } from './PcbScene3dMaskTexts.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dViaLayerSpan } from './PcbScene3dViaLayerSpan.mjs'

const CAP_SEGMENTS = 12
const RING_POINTS = 16

/**
 * Resolves the openings that a board or a footprint draws into its solder mask.
 * A solder mask layer is stored inverted: what is drawn there is free of mask.
 *
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ side: 'top' | 'bottom', points: Point[], holes?: Point[][], isFilled?: boolean, width?: number }} MaskOpening Shape of `detail.maskOpenings` in mils: a filled outline, a line of a width along its points, or both.
 */
export class PcbScene3dDrawnMaskOpenings {
    /** @type {WeakMap<MaskOpening, Point[][]>} */
    static #loops = new WeakMap()

    /**
     * Resolves the area of one shape.
     * @param {MaskOpening} shape Shape, which does not change any more.
     * @returns {Point[][]} Loops without holes, which cover the area together.
     */
    static loops(shape) {
        let loops = PcbScene3dDrawnMaskOpenings.#loops.get(shape)
        if (!loops) {
            loops = PcbScene3dDrawnMaskOpenings.#regions(shape)
                .flatMap((region) =>
                    PcbScene3dDrawnMaskOpenings.#divide(region)
                )
                .map((loop) => loop.map(([x, y]) => ({ x, y })))
            PcbScene3dDrawnMaskOpenings.#loops.set(shape, loops)
        }
        return loops
    }

    /**
     * Opens the mask of a scene where its board draws or writes into it.
     * @param {object | null | undefined} scene Scene description.
     * @returns {object | null | undefined} The scene itself if nothing changes.
     */
    static apply(scene) {
        return PcbScene3dDrawnMaskOpenings.#openVias(
            scene?.detail?.maskTexts
                ? { ...scene, detail: PcbScene3dMaskTexts.open(scene.detail) }
                : scene
        )
    }

    /**
     * Opens the faces of vias whose whole copper lies in drawn openings. The
     * tenting of a via states only that the via itself opens no mask.
     * @param {object | null | undefined} scene Scene description.
     * @returns {object | null | undefined} The scene itself if no via changes.
     */
    static #openVias(scene) {
        const { maskOpenings, vias } = scene?.detail || {}
        if (!maskOpenings?.length || !vias?.length) return scene

        let opened = vias
        for (const side of ['top', 'bottom']) {
            const tented = side === 'top' ? 'isTentingTop' : 'isTentingBottom'
            const open =
                side === 'top'
                    ? 'hasTopSolderMaskOpening'
                    : 'hasBottomSolderMaskOpening'
            const shapes = maskOpenings
                .filter((shape) => shape.side === side && shape.points.length)
                .map((shape) => ({
                    shape,
                    box: PcbScene3dPadOutline.box([
                        [PcbScene3dDrawnMaskOpenings.#places(shape.points)]
                    ]),
                    reach: Number(shape.width || 0) / 2
                }))
            if (!shapes.length) continue
            opened = opened.map((via) =>
                via?.[tented] !== false &&
                PcbScene3dViaLayerSpan.reachesSide(via, side) &&
                PcbScene3dDrawnMaskOpenings.#holdsVia(shapes, via)
                    ? // The via adds no clearance of its own to the drawing.
                      { ...via, [tented]: false, [open]: false }
                    : via
            )
        }
        return opened.every((via, index) => via === vias[index])
            ? scene
            : { ...scene, detail: { ...scene.detail, vias: opened } }
    }

    /**
     * Tells whether the copper of a via lies in openings completely. Only the
     * shapes around it are resolved, since fine artwork takes its time.
     * @param {{ shape: MaskOpening, box: { middle: number[], size: { width: number, height: number } }, reach: number }[]} shapes Openings of one face.
     * @param {{ x?: number, y?: number, diameter?: number }} via Via.
     * @returns {boolean}
     */
    static #holdsVia(shapes, via) {
        const radius = Number(via.diameter || 0) / 2
        const [x, y] = [Number(via.x || 0), Number(via.y || 0)]
        const near = shapes.filter(
            ({ box: { middle, size }, reach }) =>
                Math.abs(x - middle[0]) < size.width / 2 + reach + radius &&
                Math.abs(y - middle[1]) < size.height / 2 + reach + radius
        )
        if (!near.length) return false

        const contours = near.flatMap(({ shape }) =>
            PcbScene3dDrawnMaskOpenings.loops(shape).map((points) =>
                PcbScene3dContourIndex.of(points)
            )
        )
        return PcbAssemblyMeshUtils.circlePoints(
            x,
            y,
            radius * 0.99,
            RING_POINTS
        ).every((point) =>
            contours.some((contour) => contour.containsPoint(...point))
        )
    }

    /**
     * Resolves the areas of one shape: its filling and the line around it.
     * @param {MaskOpening} shape Shape.
     * @returns {number[][][][]} Areas, each an outer loop and its holes.
     */
    static #regions({ points, holes = [], isFilled, width }) {
        const line = PcbScene3dDrawnMaskOpenings.#places(points)
        const areas = []
        if (isFilled && line.length > 2) {
            areas.push([[line]])
        }
        if (width > 0 && line.length) {
            const last = Math.max(line.length - 1, 1)
            for (let index = 0; index < last; index++) {
                const capsule = PcbAssemblyMeshUtils.capsulePoints(
                    ...line[index],
                    ...(line[index + 1] || line[index]),
                    width / 2,
                    CAP_SEGMENTS
                )
                areas.push([[capsule]])
            }
        }
        if (!areas.length) return []

        // Cuts without width that lead to a hole end here as well.
        const filled =
            PcbScene3dHoleUnion.combine('union', areas) || areas.flat()
        const cutouts = holes
            .map((hole) => PcbScene3dDrawnMaskOpenings.#places(hole))
            .filter((hole) => hole.length > 2)
        return PcbScene3dPadOutline.subtract(
            PcbScene3dDrawnMaskOpenings.#cleaned(filled),
            cutouts
        )
    }

    /**
     * Reads places, each once in a row.
     * @param {Point[]} points Points.
     * @returns {number[][]}
     */
    static #places(points) {
        return (points || [])
            .map((point) => [Number(point?.x), Number(point?.y)])
            .filter(
                ([x, y], index, all) =>
                    Number.isFinite(x + y) &&
                    (!index ||
                        x !== all[index - 1][0] ||
                        y !== all[index - 1][1])
            )
    }

    /**
     * Divides an area at its holes, so that no piece has one. A frame becomes
     * two halves, which triangles would divide into many.
     * @param {number[][][]} region Outer loop and its holes.
     * @returns {number[][][]} Loops.
     */
    static #divide(region) {
        const [outer, hole] = region
        if (!hole) return [outer]

        const [splitX] = PcbScene3dPadOutline.box([[hole]]).middle
        const { middle, size } = PcbScene3dPadOutline.box([[outer]])
        const reach = size.width + size.height
        const halves = [-reach, reach].map((distance) => {
            const farX = splitX + distance
            const [low, high] = [middle[1] - reach, middle[1] + reach]
            return PcbScene3dHoleUnion.combine('intersection', [
                [region],
                [
                    [
                        [
                            [splitX, low],
                            [farX, low],
                            [farX, high],
                            [splitX, high]
                        ]
                    ]
                ]
            ])
        })
        if (!halves.every(Boolean)) {
            return PcbScene3dPadOutline.polygons([region])
        }
        return PcbScene3dDrawnMaskOpenings.#cleaned(halves.flat()).flatMap(
            (piece) =>
                piece.length < region.length
                    ? PcbScene3dDrawnMaskOpenings.#divide(piece)
                    : PcbScene3dPadOutline.polygons([piece])
        )
    }

    /**
     * Drops repeated points and loops without an area.
     * @param {number[][][][]} regions Areas.
     * @returns {number[][][][]}
     */
    static #cleaned(regions) {
        return regions
            .map((rings) =>
                rings
                    .map((ring) => PcbAssemblyMeshUtils.cleanLoop(ring))
                    .filter((ring) => ring.length > 2)
            )
            .filter((rings) => rings.length)
    }
}
