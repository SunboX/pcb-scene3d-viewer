/**
 * Tells to which component an entry of a scene belongs. Boards may hold
 * several components with one designator. Such entries carry a `componentKey`
 * of their own, for all others the designator is enough.
 */
export class PcbScene3dComponentKey {
    /**
     * Resolves the key of the component behind one scene entry.
     * @param {{ componentKey?: string, designator?: string } | null | undefined} entry Component, external placement or static body.
     * @returns {string}
     */
    static of(entry) {
        return String(entry?.componentKey || entry?.designator || '').trim()
    }
}
