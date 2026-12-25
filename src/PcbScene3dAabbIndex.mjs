/**
 * @typedef {object} PcbScene3dAabbBounds
 * @property {number} minX
 * @property {number} maxX
 * @property {number} minY
 * @property {number} maxY
 */

/** Numbers per bounds: both ends along X, then both ends along Y. */
const BOUNDS_LENGTH = 4

/**
 * Immutable broad-phase index for axis-aligned two-dimensional bounds.
 *
 * The tree lies in number lists, since large boards ask it many hundred
 * thousand times. Every node stands before its children, and knows the node
 * that follows when nothing below it can match.
 */
export class PcbScene3dAabbIndex {
    static #DEFAULT_LEAF_SIZE = 12

    /** @type {*[]} Items with finite bounds, in the order of the tree. */
    #items = []

    /** @type {number[]} Source positions of these items. */
    #sourceIndexes = []

    /** @type {Float64Array} Bounds of these items. */
    #bounds = new Float64Array(0)

    /** @type {{ item: *, bounds: PcbScene3dAabbBounds, sourceIndex: number }[]} */
    #overflow = []

    /** @type {number[]} Bounds of the nodes. */
    #nodeBounds = []

    /** @type {number[]} Node that follows on each node and all below it. */
    #nextNodes = []

    /** @type {number[]} First item of each node. */
    #nodeStarts = []

    /** @type {number[]} End of the items of each node, zero for nodes with children. */
    #leafEnds = []

    /** @type {number} */
    #leafSize

    /**
     * Builds an index without mutating the source items or their bounds.
     * @param {Iterable<*>} items
     * @param {{ resolveBounds?: (item: *, index: number) => PcbScene3dAabbBounds, resolveSourceIndex?: (item: *, index: number) => number, leafSize?: number }} [options]
     */
    constructor(items, options = {}) {
        const resolveBounds =
            options.resolveBounds || PcbScene3dAabbIndex.#defaultResolveBounds
        const resolveSourceIndex =
            options.resolveSourceIndex ||
            PcbScene3dAabbIndex.#defaultResolveSourceIndex
        const requestedLeafSize =
            options.leafSize ?? PcbScene3dAabbIndex.#DEFAULT_LEAF_SIZE

        this.#leafSize =
            Number.isFinite(requestedLeafSize) && requestedLeafSize > 0
                ? Math.max(1, Math.floor(requestedLeafSize))
                : PcbScene3dAabbIndex.#DEFAULT_LEAF_SIZE

        const sourceItems = Array.from(items || [])
        const finiteItems = []
        const sourceIndexes = []
        const bounds = new Float64Array(sourceItems.length * BOUNDS_LENGTH)
        for (let index = 0; index < sourceItems.length; index += 1) {
            const item = sourceItems[index]
            const resolvedBounds = resolveBounds(item, index)
            const sourceIndex = resolveSourceIndex(item, index)
            if (!PcbScene3dAabbIndex.#isFiniteBounds(resolvedBounds)) {
                this.#overflow.push({
                    item,
                    bounds: {
                        minX: resolvedBounds?.minX,
                        maxX: resolvedBounds?.maxX,
                        minY: resolvedBounds?.minY,
                        maxY: resolvedBounds?.maxY
                    },
                    sourceIndex
                })
                continue
            }

            const offset = finiteItems.length * BOUNDS_LENGTH
            bounds[offset] = resolvedBounds.minX
            bounds[offset + 1] = resolvedBounds.maxX
            bounds[offset + 2] = resolvedBounds.minY
            bounds[offset + 3] = resolvedBounds.maxY
            finiteItems.push(item)
            sourceIndexes.push(sourceIndex)
        }

        this.#build(finiteItems, sourceIndexes, bounds)
    }

    /**
     * Returns items whose bounds overlap the requested bounds.
     * @param {PcbScene3dAabbBounds} bounds
     * @param {{ epsilon?: number, stable?: boolean }} [options]
     * @returns {*[]}
     */
    query(bounds, options) {
        return this.queryInto(bounds, [], options)
    }

    /**
     * Appends items whose bounds overlap the requested bounds to a target.
     * @param {PcbScene3dAabbBounds} bounds
     * @param {*[]} target
     * @param {{ epsilon?: number, stable?: boolean, limit?: number }} [options] `limit` ends the search as soon as the target holds this many items. It has no effect on stable results.
     * @returns {*[]}
     */
    queryInto(bounds, target, options) {
        const epsilon = options?.epsilon ?? 0
        const isStable = options?.stable === true
        const limit = options?.limit ?? Infinity
        const items = isStable ? null : target
        const entries = isStable ? [] : null

        if (PcbScene3dAabbIndex.#isFiniteBounds(bounds)) {
            this.#collect(
                bounds.minX - epsilon,
                bounds.maxX + epsilon,
                bounds.minY - epsilon,
                bounds.maxY + epsilon,
                items,
                entries,
                limit
            )
        } else {
            for (let index = 0; index < this.#items.length; index += 1) {
                if (items) items.push(this.#items[index])
                else entries.push(this.#entry(index))
            }
        }
        this.#collectOverflow(bounds, epsilon, items, entries)

        if (entries) {
            entries.sort(PcbScene3dAabbIndex.#compareSourceIndexes)
            for (const { item } of entries) target.push(item)
        }

        return target
    }

    /**
     * Builds the tree over items with finite bounds.
     * @param {*[]} items Items.
     * @param {number[]} sourceIndexes Source positions of the items.
     * @param {Float64Array} bounds Bounds of the items.
     * @returns {void}
     */
    #build(items, sourceIndexes, bounds) {
        const count = items.length
        const order = new Int32Array(count)
        const centersX = new Float64Array(count)
        const centersY = new Float64Array(count)
        for (let index = 0; index < count; index += 1) {
            const offset = index * BOUNDS_LENGTH
            order[index] = index
            // Halves cannot overflow, unlike the sum of both ends.
            centersX[index] = bounds[offset] * 0.5 + bounds[offset + 1] * 0.5
            centersY[index] =
                bounds[offset + 2] * 0.5 + bounds[offset + 3] * 0.5
        }
        if (count) this.#addNode(0, count, order, bounds, centersX, centersY)

        this.#bounds = new Float64Array(count * BOUNDS_LENGTH)
        for (let index = 0; index < count; index += 1) {
            const source = order[index]
            this.#items.push(items[source])
            this.#sourceIndexes.push(sourceIndexes[source])
            for (let part = 0; part < BOUNDS_LENGTH; part += 1) {
                this.#bounds[index * BOUNDS_LENGTH + part] =
                    bounds[source * BOUNDS_LENGTH + part]
            }
        }
    }

    /**
     * Adds the node of an item range and, split at the median, all below it.
     * @param {number} start Inclusive item offset.
     * @param {number} end Exclusive item offset.
     * @param {Int32Array} order Items in the order of the tree so far.
     * @param {Float64Array} bounds Bounds of the items.
     * @param {Float64Array} centersX Middles of the items.
     * @param {Float64Array} centersY Middles of the items.
     * @returns {void}
     */
    #addNode(start, end, order, bounds, centersX, centersY) {
        const node = this.#nextNodes.length
        let minX = Infinity
        let maxX = -Infinity
        let minY = Infinity
        let maxY = -Infinity
        for (let index = start; index < end; index += 1) {
            const offset = order[index] * BOUNDS_LENGTH
            minX = Math.min(minX, bounds[offset])
            maxX = Math.max(maxX, bounds[offset + 1])
            minY = Math.min(minY, bounds[offset + 2])
            maxY = Math.max(maxY, bounds[offset + 3])
        }
        this.#nodeBounds.push(minX, maxX, minY, maxY)
        this.#nodeStarts.push(start)

        const isLeaf = end - start <= this.#leafSize
        this.#leafEnds.push(isLeaf ? end : 0)
        this.#nextNodes.push(node + 1)
        if (isLeaf) return

        const middle = start + Math.floor((end - start) / 2)
        PcbScene3dAabbIndex.#quickselect(
            order,
            start,
            end - 1,
            middle,
            maxX - minX >= maxY - minY ? centersX : centersY
        )
        this.#addNode(start, middle, order, bounds, centersX, centersY)
        this.#addNode(middle, end, order, bounds, centersX, centersY)
        this.#nextNodes[node] = this.#nextNodes.length
    }

    /**
     * Moves the item that belongs to a position there, with all smaller ones
     * before it and all larger ones behind it.
     * @param {Int32Array} order Items.
     * @param {number} left First position of the range.
     * @param {number} right Last position of the range.
     * @param {number} target Wanted position.
     * @param {Float64Array} centers Middles of the items along the split axis.
     * @returns {void}
     */
    static #quickselect(order, left, right, target, centers) {
        let first = left
        let last = right
        while (first < last) {
            const pivot = centers[order[first + Math.floor((last - first) / 2)]]
            let lower = first
            let upper = last
            let index = first
            while (index <= upper) {
                const item = order[index]
                const center = centers[item]
                if (center < pivot) {
                    order[index] = order[lower]
                    order[lower] = item
                    lower += 1
                    index += 1
                } else if (center > pivot) {
                    order[index] = order[upper]
                    order[upper] = item
                    upper -= 1
                } else {
                    index += 1
                }
            }

            if (target < lower) last = lower - 1
            else if (target > upper) first = upper + 1
            else return
        }
    }

    /**
     * Collects the items of the tree that overlap finite bounds.
     * @param {number} minX Lower end along X.
     * @param {number} maxX Upper end along X.
     * @param {number} minY Lower end along Y.
     * @param {number} maxY Upper end along Y.
     * @param {*[] | null} items List that gets the items.
     * @param {object[] | null} entries List that gets the items with their source positions instead.
     * @param {number} limit Length of the item list that ends the search.
     * @returns {void}
     */
    #collect(minX, maxX, minY, maxY, items, entries, limit) {
        const nodeBounds = this.#nodeBounds
        const bounds = this.#bounds
        const nodeCount = this.#nextNodes.length
        let node = 0
        while (node < nodeCount) {
            const place = node * BOUNDS_LENGTH
            if (
                nodeBounds[place + 1] < minX ||
                nodeBounds[place] > maxX ||
                nodeBounds[place + 3] < minY ||
                nodeBounds[place + 2] > maxY
            ) {
                node = this.#nextNodes[node]
                continue
            }

            const end = this.#leafEnds[node]
            for (let index = this.#nodeStarts[node]; index < end; index += 1) {
                const offset = index * BOUNDS_LENGTH
                if (
                    bounds[offset + 1] < minX ||
                    bounds[offset] > maxX ||
                    bounds[offset + 3] < minY ||
                    bounds[offset + 2] > maxY
                ) {
                    continue
                }
                if (items) {
                    items.push(this.#items[index])
                    if (items.length >= limit) return
                } else {
                    entries.push(this.#entry(index))
                }
            }
            node += 1
        }
    }

    /**
     * Collects items without finite bounds that can overlap the query.
     * @param {PcbScene3dAabbBounds} queryBounds Query.
     * @param {number} epsilon Allowed distance.
     * @param {*[] | null} items List that gets the items.
     * @param {object[] | null} entries List that gets the items with their source positions instead.
     * @returns {void}
     */
    #collectOverflow(queryBounds, epsilon, items, entries) {
        for (const entry of this.#overflow) {
            if (
                PcbScene3dAabbIndex.#isFiniteBounds(queryBounds) &&
                !PcbScene3dAabbIndex.#overlaps(
                    entry.bounds,
                    queryBounds,
                    epsilon
                )
            ) {
                continue
            }
            if (items) items.push(entry.item)
            else entries.push(entry)
        }
    }

    /**
     * Returns an item of the tree with its source position.
     * @param {number} index Place of the item in the tree.
     * @returns {{ item: *, sourceIndex: number }}
     */
    #entry(index) {
        return {
            item: this.#items[index],
            sourceIndex: this.#sourceIndexes[index]
        }
    }

    /**
     * Compares entry source indexes for stable query results.
     * @param {{ sourceIndex: number }} first
     * @param {{ sourceIndex: number }} second
     * @returns {number}
     */
    static #compareSourceIndexes(first, second) {
        if (first.sourceIndex < second.sourceIndex) {
            return -1
        }
        if (first.sourceIndex > second.sourceIndex) {
            return 1
        }
        return 0
    }

    /**
     * Returns true when every bound coordinate is finite.
     * @param {PcbScene3dAabbBounds | null | undefined} bounds
     * @returns {boolean}
     */
    static #isFiniteBounds(bounds) {
        return Boolean(
            bounds &&
            Number.isFinite(bounds.minX) &&
            Number.isFinite(bounds.maxX) &&
            Number.isFinite(bounds.minY) &&
            Number.isFinite(bounds.maxY)
        )
    }

    /**
     * Returns true when two bounds touch or overlap within an epsilon. Unknown
     * ends always do.
     * @param {PcbScene3dAabbBounds} first
     * @param {PcbScene3dAabbBounds} second
     * @param {number} epsilon
     * @returns {boolean}
     */
    static #overlaps(first, second, epsilon) {
        return !(
            first.maxX < second.minX - epsilon ||
            first.minX > second.maxX + epsilon ||
            first.maxY < second.minY - epsilon ||
            first.minY > second.maxY + epsilon
        )
    }

    /**
     * Resolves bounds from an item's bounds property.
     * @param {{ bounds: PcbScene3dAabbBounds }} item
     * @returns {PcbScene3dAabbBounds}
     */
    static #defaultResolveBounds(item) {
        return item.bounds
    }

    /**
     * Resolves the source position of an item.
     * @param {*} _item
     * @param {number} index
     * @returns {number}
     */
    static #defaultResolveSourceIndex(_item, index) {
        return index
    }
}
