import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'

/**
 * Builds lookup indexes for 3D scene selections.
 */
export class PcbScene3dSelectionIndexBuilder {
    /**
     * Builds one selected-key inspector lookup from the scene description.
     * @param {{ components?: any[], externalPlacements?: any[], staticBodyPlacements?: any[] }} sceneDescription Scene data.
     * @returns {Map<string, { component: any | null, externalPlacement: any | null, staticBodyPlacement: any | null }>}
     */
    static build(sceneDescription) {
        const index = new Map()
        const components = Array.isArray(sceneDescription?.components)
            ? sceneDescription.components
            : []
        const externalPlacements = Array.isArray(
            sceneDescription?.externalPlacements
        )
            ? sceneDescription.externalPlacements
            : []
        const staticBodyPlacements = Array.isArray(
            sceneDescription?.staticBodyPlacements
        )
            ? sceneDescription.staticBodyPlacements
            : []

        components.forEach((component) => {
            const componentKey = PcbScene3dComponentKey.of(component)
            if (!componentKey) {
                return
            }

            index.set(componentKey, {
                component,
                externalPlacement:
                    index.get(componentKey)?.externalPlacement || null,
                staticBodyPlacement:
                    index.get(componentKey)?.staticBodyPlacement || null
            })
        })

        externalPlacements.forEach((externalPlacement) => {
            const componentKey = PcbScene3dComponentKey.of(externalPlacement)
            if (!componentKey) {
                return
            }

            index.set(componentKey, {
                component: index.get(componentKey)?.component || null,
                externalPlacement,
                staticBodyPlacement:
                    index.get(componentKey)?.staticBodyPlacement || null
            })
        })

        staticBodyPlacements.forEach((staticBodyPlacement) => {
            const selectionKey =
                PcbScene3dSelectionIndexBuilder.#resolveStaticBodySelectionKey(
                    staticBodyPlacement
                )
            if (!selectionKey) {
                return
            }

            index.set(selectionKey, {
                component: index.get(selectionKey)?.component || null,
                externalPlacement:
                    index.get(selectionKey)?.externalPlacement || null,
                staticBodyPlacement
            })
        })

        return index
    }

    /**
     * Resolves the selectable key for one static body placement.
     * @param {{ componentKey?: string, designator?: string, selectionKey?: string }} placement Static body placement.
     * @returns {string}
     */
    static #resolveStaticBodySelectionKey(placement) {
        return String(
            placement?.selectionKey || PcbScene3dComponentKey.of(placement)
        ).trim()
    }
}
