import { PcbScene3dCircuitJsonLayer } from './PcbScene3dCircuitJsonLayer.mjs'
import { PcbScene3dCircuitJsonNetNames } from './PcbScene3dCircuitJsonNetNames.mjs'
import { PcbScene3dCircuitJsonSourceLayer } from './PcbScene3dCircuitJsonSourceLayer.mjs'

/** Rows that belong to every scene. */
const SCENE_TYPES = new Set([
    'cad_component',
    'pcb_board',
    'pcb_component',
    'pcb_copper_text',
    'pcb_cutout',
    'pcb_ground_plane_region',
    'pcb_hole',
    'pcb_panel',
    'pcb_plated_hole',
    'pcb_silkscreen_circle',
    'pcb_silkscreen_line',
    'pcb_silkscreen_oval',
    'pcb_silkscreen_path',
    'pcb_silkscreen_pill',
    'pcb_silkscreen_rect',
    'pcb_silkscreen_text',
    'pcb_solder_paste',
    'pcb_thermal_spoke',
    'pcb_trace',
    'pcb_via',
    'source_component',
    'source_project_metadata'
])

/** Rows that belong to a scene unless they lie inside of the board. */
const FACE_TYPES = new Set(['pcb_copper_pour', 'pcb_smtpad'])

/** Rows that belong to a scene if they were drawn on one of its faces. */
const NOTE_TYPES = new Set([
    'pcb_courtyard_circle',
    'pcb_courtyard_outline',
    'pcb_courtyard_rect',
    'pcb_fabrication_note_path',
    'pcb_fabrication_note_rect',
    'pcb_fabrication_note_text',
    'pcb_note_line',
    'pcb_note_path',
    'pcb_note_rect',
    'pcb_note_text'
])

/**
 * Selects the rows of a CircuitJSON model that a scene is built from. An app
 * that builds scenes in a worker has to copy the model there. Drawings, ports,
 * nets, and inner areas are often the larger part of it, and no scene has them.
 */
export class PcbScene3dCircuitJsonSceneRows {
    /**
     * Selects the rows of a scene in their order.
     * @param {object[]} rows CircuitJSON model.
     * @param {{ showPcbNotes?: boolean }} [options] Options of the scene.
     * @returns {object[]}
     */
    static select(rows, options = {}) {
        const showsNotes = options?.showPcbNotes === true
        const names = PcbScene3dCircuitJsonNetNames.fromRows(rows)
        return rows
            .filter((row) => {
                const type = row?.type
                if (NOTE_TYPES.has(type)) {
                    return (
                        showsNotes ||
                        PcbScene3dCircuitJsonSceneRows.#isOnFace(row)
                    )
                }
                return FACE_TYPES.has(type)
                    ? !PcbScene3dCircuitJsonLayer.isInner(row.layer)
                    : SCENE_TYPES.has(type)
            })
            .map((row) => names.withName(row))
    }

    /**
     * Tells whether a note was drawn on the silkscreen, on outer copper, or in
     * the solder mask.
     * @param {object} row Note row.
     * @returns {boolean}
     */
    static #isOnFace(row) {
        return (
            PcbScene3dCircuitJsonSourceLayer.isSilkscreen(row) ||
            PcbScene3dCircuitJsonSourceLayer.isCopperOrSolderMask(row)
        )
    }
}
