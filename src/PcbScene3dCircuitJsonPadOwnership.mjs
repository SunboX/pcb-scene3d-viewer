import { PcbScene3dCircuitJsonLayer } from './PcbScene3dCircuitJsonLayer.mjs'

/** Links exposed CircuitJSON terminals to the parts that own them. */
export class PcbScene3dCircuitJsonPadOwnership {
    #owners = new Map()
    #linked = new Set()
    #paste = { top: new Map(), bottom: new Map() }

    /**
     * The scene keeps the order of the PCB components. A repeated ID
     * cannot identify a part even when the designators differ.
     * @param {object} index Prepared CircuitJSON element index.
     */
    constructor(index) {
        const parts = index.elementsByType.get('pcb_component') || []
        parts.forEach((part, componentIndex) => {
            const id = part.pcb_component_id
            if (!id) return
            const source = index.sourceComponentById.get(
                part.source_component_id
            )
            const fields = PcbScene3dCircuitJsonPadOwnership.isOmitted(
                part,
                source
            )
                ? { componentIndex, doNotPopulate: true }
                : { componentIndex }
            this.#owners.set(id, this.#owners.has(id) ? null : fields)
        })

        // Stencil openings identify SMT lands even if the optional paste
        // artwork is switched off. Several windows may serve one land.
        const stencil = index.elementsByType.get('pcb_solder_paste') || []
        for (const paste of stencil) {
            const side = PcbScene3dCircuitJsonLayer.surfaceSide(paste.layer)
            const id = paste.pcb_smtpad_id
            if (!side || !id) continue
            const openings = this.#paste[side].get(id) || new Set()
            openings.add(paste.pcb_component_id || null)
            this.#paste[side].set(id, openings)
        }
    }

    /**
     * The same population decision applies to a part, its models and its solder.
     * @param {object | undefined} part PCB component.
     * @param {object | undefined} source Linked source component.
     * @returns {boolean} Whether the footprint should stay empty.
     */
    static isOmitted(part, source) {
        return [part, source].some(
            (row) =>
                row?.do_not_place === true ||
                row?.do_not_populate === true ||
                row?.dnp === true ||
                row?.populated === false
        )
    }

    /**
     * @param {object} row SMT pad or plated hole in the scene.
     * @returns {object} Only explicitly linked terminals have an owner.
     */
    fieldsFor(row) {
        const owner = this.#owners.get(row.pcb_component_id)
        if (!owner) return {}
        this.#linked.add(owner)
        const fields = { ...owner }
        const hints = Array.isArray(row.port_hints) ? row.port_hints : []
        const hint = hints.find(
            (value) => typeof value === 'string' && value.trim()
        )
        const name = String(hint || row.pcb_port_id || '').trim()
        if (name) fields.name = name
        if (row.type === 'pcb_plated_hole') {
            fields.isPlated = true
        } else {
            const side = PcbScene3dCircuitJsonLayer.surfaceSide(row.layer)
            const openings = this.#paste[side]?.get(row.pcb_smtpad_id)
            if (openings?.has(null) || openings?.has(row.pcb_component_id)) {
                if (side === 'bottom') fields.hasBottomPasteMaskOpening = true
                else fields.hasTopPasteMaskOpening = true
            }
        }
        return fields
    }

    /**
     * Attach indices only to components represented by terminal rows.
     * @param {object[]} components Newly built scene components.
     */
    linkComponents(components) {
        for (const fields of this.#linked)
            Object.assign(components[fields.componentIndex], fields)
    }
}
