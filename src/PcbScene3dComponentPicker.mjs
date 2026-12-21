import { PcbScene3dSelectionResolver } from './PcbScene3dSelectionResolver.mjs'

/**
 * Finds the component that is drawn at one pointer position.
 */
export class PcbScene3dComponentPicker {
    /** @type {any} */
    #raycaster

    /** @type {any} */
    #pointer

    /**
     * @param {any} THREE Three.js namespace.
     */
    constructor(THREE) {
        this.#raycaster = new THREE.Raycaster()
        this.#pointer = new THREE.Vector2()
    }

    /**
     * Resolves the selection of the component under one pointer position.
     * Hidden components and components behind the board are not picked.
     * @param {{ x: number, y: number }} position Client position in pixels.
     * @param {{ domElement?: any, camera?: any, componentGroups?: any[], boardGroup?: any }} view Current view.
     * @returns {{ designator?: string, sourceType?: string } | null}
     */
    pick(position, view) {
        const rect = view?.domElement?.getBoundingClientRect?.()
        const width = Math.max(Number(rect?.width || 0), 1)
        const height = Math.max(Number(rect?.height || 0), 1)
        const left = Number(rect?.left || 0)
        const top = Number(rect?.top || 0)

        this.#pointer.x = ((Number(position?.x || 0) - left) / width) * 2 - 1
        this.#pointer.y = -(((Number(position?.y || 0) - top) / height) * 2 - 1)
        this.#raycaster.setFromCamera(this.#pointer, view?.camera)

        const hit = this.#intersect(view?.componentGroups || [], Infinity).find(
            (intersection) =>
                PcbScene3dSelectionResolver.fromObject(intersection.object)
        )
        // The board is only tested up to the component, and not at all where
        // no component lies under the pointer.
        if (!hit || this.#intersect([view?.boardGroup], hit.distance).length) {
            return null
        }

        return PcbScene3dSelectionResolver.fromObject(hit.object)
    }

    /**
     * Lists the drawn surfaces under the pointer, the nearest first.
     * @param {any[]} roots Render roots.
     * @param {number} maxDistance Distance from the camera to stop at.
     * @returns {any[]}
     */
    #intersect(roots, maxDistance) {
        this.#raycaster.far = maxDistance
        return this.#raycaster
            .intersectObjects(
                roots.filter((root) => root && root.visible !== false),
                true
            )
            .filter((intersection) =>
                PcbScene3dComponentPicker.#isDrawn(intersection)
            )
    }

    /**
     * Checks whether an intersected surface is drawn. Three.js also reports
     * surfaces of invisible objects and invisible materials.
     * @param {{ object?: any, face?: { materialIndex?: number } | null }} intersection Raycast intersection.
     * @returns {boolean}
     */
    static #isDrawn(intersection) {
        for (
            let object = intersection?.object;
            object;
            object = object.parent || null
        ) {
            if (object.visible === false) {
                return false
            }
        }

        const material = intersection?.object?.material
        const surface = Array.isArray(material)
            ? material[Number(intersection?.face?.materialIndex || 0)]
            : material
        return surface?.visible !== false
    }
}
