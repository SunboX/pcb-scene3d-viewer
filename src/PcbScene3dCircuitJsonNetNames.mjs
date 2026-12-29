/** Only these rows can contribute copper to the scene. */
const COPPER = new Set([
    'pcb_smtpad',
    'pcb_plated_hole',
    'pcb_trace',
    'pcb_via',
    'pcb_thermal_spoke'
])

/** Connections needed only until the copper has been named. */
const CONNECTIONS = new Set([
    'source_net',
    'pcb_net',
    'source_trace',
    'source_port',
    'pcb_port',
    'pcb_ground_plane'
])

/**
 * Resolves the name in the source file before the worker drops connectivity
 * rows. Keep this label separate from netName, which the solder model
 * uses as evidence of a terminal.
 */
export class PcbScene3dCircuitJsonNetNames {
    #source = new Map()
    #pcb = new Map()
    #traces = new Map()
    #ports = new Map()
    #planes = new Map()

    /**
     * Collects the connections of a board without preparing its geometry.
     * @param {object[]} rows CircuitJSON rows in document order.
     * @returns {PcbScene3dCircuitJsonNetNames}
     */
    static fromRows(rows) {
        const connections = new Map()
        for (const row of rows) {
            if (!CONNECTIONS.has(row?.type)) continue
            if (!connections.has(row.type)) connections.set(row.type, [])
            connections.get(row.type).push(row)
        }
        return new PcbScene3dCircuitJsonNetNames(connections)
    }

    /**
     * Gives a direct build the same copper rows as one in a worker. Prepared
     * indexes are shared and must stay untouched.
     * @param {{ elementsByType: Map<string, object[]> }} index Prepared index.
     * @returns {{ elementsByType: Map<string, object[]> }}
     */
    static apply(index) {
        // A worker receives the labels on the rows and needs no further index.
        if (![...CONNECTIONS].some((type) => index.elementsByType.has(type)))
            return index
        const elementsByType = new Map(index.elementsByType)
        const names = new PcbScene3dCircuitJsonNetNames(elementsByType)
        for (const type of COPPER) {
            const rows = elementsByType.get(type)
            if (rows)
                elementsByType.set(
                    type,
                    rows.map((row) => names.withName(row))
                )
        }
        return { ...index, elementsByType }
    }

    /**
     * Builds lookups independent of the order of the rows. A trace can also
     * state the connection of a pad through its source port.
     * @param {Map<string, object[]>} rows Connections by element type.
     */
    constructor(rows) {
        for (const net of rows.get('source_net') || []) {
            this.#connect(
                this.#source,
                net.source_net_id,
                net.raw_name || net.name
            )
        }
        for (const net of rows.get('pcb_net') || []) {
            this.#connect(
                this.#pcb,
                net.pcb_net_id,
                this.#source.get(net.source_net_id) || net.raw_name || net.name
            )
        }
        const ports = new Map()
        for (const port of rows.get('source_port') || []) {
            this.#connect(ports, port.source_port_id, this.#direct(port))
        }
        for (const trace of rows.get('source_trace') || []) {
            const name = this.#direct(trace)
            this.#connect(this.#traces, trace.source_trace_id, name)
            if (!Array.isArray(trace.connected_source_port_ids)) continue
            for (const id of trace.connected_source_port_ids) {
                this.#connect(ports, id, name)
            }
        }
        for (const port of rows.get('pcb_port') || []) {
            this.#connect(
                this.#ports,
                port.pcb_port_id,
                this.#direct(port) || ports.get(port.source_port_id)
            )
        }
        for (const plane of rows.get('pcb_ground_plane') || []) {
            this.#connect(
                this.#planes,
                plane.pcb_ground_plane_id,
                this.#direct(plane)
            )
        }
    }

    /**
     * Discards ambiguous links instead of assigning the last trace's net.
     * @param {Map<string, string>} links Resolved connections.
     * @param {string} id Element identifier.
     * @param {string | undefined} name Connected net.
     */
    #connect(links, id, name) {
        if (!id || !name) return
        links.set(id, links.has(id) && links.get(id) !== name ? '' : name)
    }

    /**
     * Resolves a direct net reference or explicit name.
     * @param {object} row CircuitJSON element.
     * @returns {string | undefined}
     */
    #direct(row) {
        const ids = row.connected_source_net_ids
        const source =
            row.source_net_id ||
            (Array.isArray(ids) && ids.length === 1 && ids[0])
        return (
            this.#source.get(source) ||
            this.#pcb.get(row.pcb_net_id) ||
            PcbScene3dCircuitJsonNetNames.#label(row)
        )
    }

    /**
     * Reads an explicit net name or the resolved label from a worker message.
     * @param {object} row CircuitJSON element.
     * @returns {string}
     */
    static #label(row) {
        const name =
            row?.selectionNetName || row?.netName || row?.net_name || row?.net
        return typeof name === 'string' ? name.trim() : ''
    }

    /**
     * Returns only a shallow copy for named copper so route and pour arrays
     * need no extra copies. Worker rows already carry their resolved name.
     * @param {object} row Scene row.
     * @returns {object}
     */
    withName(row) {
        if (!COPPER.has(row.type)) return row
        const name =
            this.#direct(row) ||
            this.#traces.get(row.source_trace_id) ||
            this.#ports.get(row.pcb_port_id) ||
            this.#planes.get(row.pcb_ground_plane_id)
        return typeof name === 'string' && name.trim()
            ? { ...row, selectionNetName: name.trim() }
            : row
    }

    /**
     * Transfers only the selection label to newly built scene primitives.
     * @param {object} row Copper row.
     * @param {object} [fallback] Linked copper, such as a spoke's plated hole.
     * @returns {{ selectionNetName?: string }}
     */
    static fields(row, fallback) {
        const selectionNetName =
            PcbScene3dCircuitJsonNetNames.#label(row) ||
            PcbScene3dCircuitJsonNetNames.#label(fallback)
        return selectionNetName ? { selectionNetName } : {}
    }
}
