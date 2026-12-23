const SOURCE_TYPES = ['external-model', 'static-body', 'component']

/**
 * Tells as what a component is drawn in the 3D view.
 */
export class PcbScene3dSelectionSource {
    /**
     * Names the drawn body of a component. A loaded model counts before a body
     * of the board file, and that one before a simple body.
     * @param {Iterable<any> | null | undefined} roots Render roots of the component.
     * @returns {string} Empty for components without a body.
     */
    static resolve(roots) {
        const drawnTypes = new Set(
            [...(roots || [])].map(
                (root) => root?.userData?.scene3dSelection?.sourceType
            )
        )
        return SOURCE_TYPES.find((type) => drawnTypes.has(type)) || ''
    }
}
