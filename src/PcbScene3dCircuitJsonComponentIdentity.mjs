import { CircuitJsonPcbPrimitiveBuilder } from 'circuitjson-toolkit/extensions'

/**
 * Names the components of CircuitJSON scenes, so components that share a
 * designator can be told apart.
 */
export class PcbScene3dCircuitJsonComponentIdentity {
    /**
     * Resolves the designator and the key of every PCB component by the rule
     * the board drawing uses.
     * @param {{ elementsByType: Map<string, object[]> }} index CircuitJSON index.
     * @returns {Map<object, { key: string, reference: string }>} Names by PCB component element.
     */
    static names(index) {
        const components = index.elementsByType.get('pcb_component') || []
        const names = CircuitJsonPcbPrimitiveBuilder.resolveComponentKeys(
            components,
            index.elementsByType.get('source_component') || []
        )
        return new Map(
            components.map((component, position) => [
                component,
                names[position]
            ])
        )
    }

    /**
     * Builds the fields that name one scene entry. The key is only written
     * when the designator does not already tell the component apart.
     * @param {object | undefined} component PCB component element.
     * @param {object | undefined} cadComponent CAD component element that names entries without a PCB component.
     * @param {number} position Position of the entry.
     * @param {Map<object, { key: string, reference: string }>} componentNames Names by PCB component element.
     * @returns {{ designator: string, componentKey?: string }}
     */
    static build(component, cadComponent, position, componentNames) {
        const name = componentNames.get(component)
        if (!name) {
            return {
                designator: String(
                    cadComponent?.name ||
                        cadComponent?.source_component_id ||
                        cadComponent?.pcb_component_id ||
                        `C${position + 1}`
                )
            }
        }

        return name.key === name.reference
            ? { designator: name.reference }
            : { designator: name.reference, componentKey: name.key }
    }
}
