/**
 * @typedef {object} ModelMatch
 * @property {string[]} references Places that the row states for its model.
 * @property {object} file File that was found for it.
 * @property {string[]} places Known places of that file. Its display name only counts if no place is known.
 * @property {string} path Path under which the file was found.
 */

/**
 * Leaves out model rows of a part that remained from an earlier version of its
 * footprint.
 *
 * Footprints from part libraries often name their model without a folder. An
 * author who adds the right model beside it rarely notices, as ECAD programs
 * silently skip files that are not where a row points. The search here also
 * finds files by their name alone, which helps boards with outdated paths, but
 * would draw such parts twice.
 */
export class CircuitJsonLeftoverModelRows {
    /**
     * Returns the element index without the leftover rows.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @param {unknown} findModel Finds the file of one CAD component row.
     * @returns {{ elementsByType: Map<string, object[]> }}
     */
    static omit(index, findModel) {
        const rows = index.elementsByType.get('cad_component') || []
        const leftovers = CircuitJsonLeftoverModelRows.find(rows, findModel)
        if (!leftovers.size) return index

        const elementsByType = new Map(index.elementsByType)
        elementsByType.set(
            'cad_component',
            rows.filter((row) => !leftovers.has(row))
        )
        return { ...index, elementsByType }
    }

    /**
     * Finds the leftover rows among the model rows of one or more parts.
     * @param {object[]} rows CAD component rows.
     * @param {unknown} findModel Finds the file of one CAD component row. The resolver options of `CircuitJsonCadModelAssetResolver` hold one as `modelRowMatcher`.
     * @returns {Set<object>} Rows that another row of their part replaces.
     */
    static find(rows, findModel) {
        const leftovers = new Set()
        if (typeof findModel !== 'function' || rows.length < 2) {
            return leftovers
        }

        for (const partRows of CircuitJsonLeftoverModelRows.#rowsByPart(rows)) {
            if (partRows.length < 2) continue
            const found = partRows
                .map((row) => ({ row, match: findModel(row) }))
                .filter(({ match }) => match)
            for (const { row, match } of found) {
                const replaced = found.some((other) =>
                    CircuitJsonLeftoverModelRows.#replaces(other.match, match)
                )
                if (replaced) leftovers.add(row)
            }
        }
        return leftovers
    }

    /**
     * Groups the rows by the part they belong to.
     * @param {object[]} rows CAD component rows.
     * @returns {Iterable<object[]>}
     */
    static #rowsByPart(rows) {
        const parts = new Map()
        for (const row of rows) {
            // Rows without a part have nothing in common.
            const part =
                row?.pcb_component_id || row?.source_component_id || row
            if (parts.has(part)) parts.get(part).push(row)
            else parts.set(part, [row])
        }
        return parts.values()
    }

    /**
     * Tells whether one row of a part makes another one a leftover.
     * @param {ModelMatch} other Match of the other row.
     * @param {ModelMatch} match Match of the row in question.
     * @returns {boolean}
     */
    static #replaces(other, match) {
        // A part may show one file several times.
        if (other.references.join('\n') === match.references.join('\n')) {
            return false
        }

        if (other.file !== match.file) {
            return (
                CircuitJsonLeftoverModelRows.#isFoundByNameOnly(match) &&
                CircuitJsonLeftoverModelRows.#isFoundInFolder(other)
            )
        }

        // A file lies in one place, so only one of several differing rows can
        // be right, unless the file is known under both of them.
        if (
            CircuitJsonLeftoverModelRows.#isExact(other) &&
            CircuitJsonLeftoverModelRows.#isExact(match)
        ) {
            return false
        }
        const difference =
            CircuitJsonLeftoverModelRows.#agreement(other) -
            CircuitJsonLeftoverModelRows.#agreement(match)
        if (difference) return difference > 0
        // Nothing is known about the folder of a file that was opened alone.
        // The author chose the row with a folder on purpose.
        return (
            CircuitJsonLeftoverModelRows.#depth(other) >
            CircuitJsonLeftoverModelRows.#depth(match)
        )
    }

    /**
     * Tells whether the file lies exactly where the row points.
     * @param {ModelMatch} match Match of a row.
     * @returns {boolean}
     */
    static #isExact({ references, places }) {
        return references.some((reference) =>
            CircuitJsonLeftoverModelRows.#includes(places, reference)
        )
    }

    /**
     * Tells whether more than the name of the file agrees with the row.
     * @param {ModelMatch} match Match of a row.
     * @returns {boolean}
     */
    static #isFoundInFolder({ references, path, places }) {
        return [...references, path].some(
            (candidate) =>
                candidate.includes('/') &&
                CircuitJsonLeftoverModelRows.#includes(places, candidate)
        )
    }

    /**
     * Tells whether nothing but the name of the file agrees with the row.
     * @param {ModelMatch} match Match of a row.
     * @returns {boolean}
     */
    static #isFoundByNameOnly(match) {
        return (
            !CircuitJsonLeftoverModelRows.#isExact(match) &&
            !CircuitJsonLeftoverModelRows.#isFoundInFolder(match)
        )
    }

    /**
     * Counts how many segments of its path a row shares with the place of the
     * file, seen from the file name.
     * @param {ModelMatch} match Match of a row.
     * @returns {number}
     */
    static #agreement({ references, places }) {
        const known = places.map(CircuitJsonLeftoverModelRows.#segments)
        const counts = references
            .map(CircuitJsonLeftoverModelRows.#segments)
            .flatMap((wanted) =>
                known.map((place) =>
                    CircuitJsonLeftoverModelRows.#sharedEnd(wanted, place)
                )
            )
        return Math.max(0, ...counts)
    }

    /**
     * Counts the segments that two paths share, seen from their ends.
     * @param {string[]} left First path.
     * @param {string[]} right Second path.
     * @returns {number}
     */
    static #sharedEnd(left, right) {
        const length = Math.min(left.length, right.length)
        let count = 0
        while (count < length && left.at(-1 - count) === right.at(-1 - count)) {
            count += 1
        }
        return count
    }

    /**
     * Counts the segments of the longest path that a row states.
     * @param {ModelMatch} match Match of a row.
     * @returns {number}
     */
    static #depth({ references }) {
        return Math.max(
            ...references.map(
                (reference) =>
                    CircuitJsonLeftoverModelRows.#segments(reference).length
            )
        )
    }

    /**
     * Looks for a path without regard to upper and lower case, like the search
     * for files does.
     * @param {string[]} places Known places of a file.
     * @param {string} path Path to look for.
     * @returns {boolean}
     */
    static #includes(places, path) {
        const wanted = path.toLowerCase()
        return places.some((place) => place.toLowerCase() === wanted)
    }

    /**
     * Splits a path into its folders and its file name.
     * @param {string} path Normalized path.
     * @returns {string[]}
     */
    static #segments(path) {
        return path.toLowerCase().split('/').filter(Boolean)
    }
}
