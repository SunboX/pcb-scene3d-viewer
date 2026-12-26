import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'

/** @typedef {{ outer: number[][], bounds: { minX: number, minY: number, maxX: number, maxY: number } }} CopperArea Area with the box around it. */

/**
 * Keeps the copper areas that a side shows already, and finds the few that can
 * change the next one. A board can have thousands of covered vias, many of them
 * in a ground plane with thousands of corners. A comparison with all corners of
 * the plane takes milliseconds for every via.
 */
export class PcbScene3dDrawnCopperAreas {
    /** Distance at which a side of one area counts as meeting another one. */
    static #TOLERANCE = 0.001

    /** @type {CopperArea[]} */
    #areas

    /** @type {PcbScene3dAabbIndex} Places of the areas in their list. */
    #places

    /** @type {number[][][][][]} Polygons of each area that is drawn. */
    #polygons = []

    /** @type {PcbScene3dAabbIndex[]} Sides of these polygons, made when they are asked for. */
    #sides = []

    /**
     * Prepares the areas of one side. None of them is drawn yet.
     * @param {CopperArea[]} areas Areas in the order in which they are drawn.
     */
    constructor(areas) {
        this.#areas = areas
        this.#places = new PcbScene3dAabbIndex(areas.keys(), {
            resolveBounds: (place) => areas[place].bounds
        })
    }

    /**
     * Adds the next area.
     * @param {number[][][][]} polygons Its polygons with closed rings.
     * @returns {void}
     */
    add(polygons) {
        this.#polygons.push(polygons)
    }

    /**
     * Returns the polygons that can take something away from the next area.
     * @returns {number[][][][] | null} Null if an area covers all of it.
     */
    aroundNext() {
        const count = this.#polygons.length
        const { bounds, outer } = this.#areas[count]
        const polygons = []
        for (const place of this.#places.query(bounds, { stable: true })) {
            if (place >= count) break

            const sides = this.#sidesOf(place)
            const [meets] = sides.queryInto(bounds, [], {
                epsilon: PcbScene3dDrawnCopperAreas.#TOLERANCE,
                limit: 1
            })
            if (meets) {
                polygons.push(...this.#polygons[place])
            } else if (PcbScene3dDrawnCopperAreas.#surround(sides, outer[0])) {
                return null
            }
        }
        return polygons
    }

    /**
     * Returns the sides of an area that is drawn.
     * @param {number} place Place of the area.
     * @returns {PcbScene3dAabbIndex}
     */
    #sidesOf(place) {
        this.#sides[place] ??= new PcbScene3dAabbIndex(
            this.#polygons[place]
                .flat()
                .flatMap((ring) =>
                    ring
                        .slice(1)
                        .map((to, index) => ({ from: ring[index], to }))
                ),
            {
                resolveBounds: ({ from, to }) => ({
                    minX: Math.min(from[0], to[0]),
                    maxX: Math.max(from[0], to[0]),
                    minY: Math.min(from[1], to[1]),
                    maxY: Math.max(from[1], to[1])
                })
            }
        )
        return this.#sides[place]
    }

    /**
     * Tells whether sides run around a point, which lies on none of them.
     * @param {PcbScene3dAabbIndex} sides Sides of an area.
     * @param {number[]} point Point.
     * @returns {boolean}
     */
    static #surround(sides, [x, y]) {
        const ray = { minX: x, maxX: Number.MAX_VALUE, minY: y, maxY: y }
        const crossed = sides
            .query(ray)
            .filter(
                ({ from, to }) =>
                    from[1] > y !== to[1] > y &&
                    x <
                        from[0] +
                            ((y - from[1]) / (to[1] - from[1])) *
                                (to[0] - from[0])
            )
        return crossed.length % 2 === 1
    }
}
