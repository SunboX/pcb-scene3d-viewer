/**
 * Resolves selection payloads from picked Three.js object trees.
 */
export class PcbScene3dSelectionResolver {
    /**
     * Resolves one selection payload by walking up a picked object tree.
     * @param {any} object Picked object.
     * @returns {{ designator?: string, sourceType?: string } | null}
     */
    static fromObject(object) {
        let current = object

        while (current) {
            const selection = current?.userData?.scene3dSelection
            if (selection) {
                return selection
            }

            current = current.parent || null
        }

        return null
    }
}
