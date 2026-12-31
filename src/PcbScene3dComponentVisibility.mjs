import { PcbScene3dFallbackVisibility } from './PcbScene3dFallbackVisibility.mjs'

/**
 * Applies per-component hidden state on top of existing 3D visibility toggles.
 */
export class PcbScene3dComponentVisibility {
    /**
     * Stores one component hidden state.
     * @param {Set<string>} hiddenDesignators Hidden designator set.
     * @param {string} designator Component designator.
     * @param {boolean} hidden Whether the component should be hidden.
     * @returns {boolean}
     */
    static setHidden(hiddenDesignators, designator, hidden) {
        if (!(hiddenDesignators instanceof Set)) {
            return false
        }

        const normalizedDesignator =
            PcbScene3dComponentVisibility.#normalizeDesignator(designator)
        if (!normalizedDesignator) {
            return false
        }

        const wasHidden = hiddenDesignators.has(normalizedDesignator)
        if (hidden) {
            hiddenDesignators.add(normalizedDesignator)
        } else {
            hiddenDesignators.delete(normalizedDesignator)
        }
        return wasHidden !== hiddenDesignators.has(normalizedDesignator)
    }

    /**
     * Checks whether one component is hidden.
     * @param {Set<string>} hiddenDesignators Hidden designator set.
     * @param {string} designator Component designator.
     * @returns {boolean}
     */
    static isHidden(hiddenDesignators, designator) {
        return (
            hiddenDesignators instanceof Set &&
            hiddenDesignators.has(
                PcbScene3dComponentVisibility.#normalizeDesignator(designator)
            )
        )
    }

    /**
     * Remember only the title on the independently placed root. A file can
     * occur several times, even on one component, with different transforms.
     * @param {any} root Placement group.
     * @param {object} model External asset reference.
     */
    static registerModel(root, model) {
        const path = String(model?.name || model?.relativePath || '')
        root.userData ??= {}
        root.userData.scene3dModelName = path.split(/[\\/]/).pop() || ''
    }

    /**
     * Only successfully loaded models get an index. The selection set grows
     * in insertion order, so later loads cannot change an existing index.
     * @param {Set<any> | undefined} roots Selection roots for one component.
     * @returns {any[]} External placements in this view.
     */
    static #models(roots) {
        return Array.from(roots || []).filter(
            (root) => typeof root?.userData?.scene3dModelName === 'string'
        )
    }

    /**
     * Read each model's own switch independently of group visibility.
     * @param {Set<any> | undefined} roots Selection roots for one component.
     * @returns {Array<{index:number, name:string, hidden:boolean}>}
     */
    static models(roots) {
        return PcbScene3dComponentVisibility.#models(roots).map(
            ({ userData }, index) => ({
                index,
                name: userData.scene3dModelName,
                hidden: userData.scene3dModelHidden === true
            })
        )
    }

    /**
     * Changes a single switch for the lifetime of the placement group.
     * @param {Set<any> | undefined} roots Selection roots for one component.
     * @param {number} index Model index returned by models().
     * @param {boolean} hidden Whether to hide this model.
     * @returns {boolean} Whether the scene needs a redraw.
     */
    static setModelHidden(roots, index, hidden) {
        if (!Number.isInteger(index) || index < 0) return false
        const root = PcbScene3dComponentVisibility.#models(roots)[index]
        if (!root || Boolean(root.userData.scene3dModelHidden) === hidden)
            return false
        root.userData.scene3dModelHidden = hidden
        return true
    }

    /**
     * Applies component visibility to all selectable render roots.
     * @param {{ selectionRoots?: Map<string, Set<any>>, selectedDesignator?: string, hiddenDesignators?: Set<string>, fallbackBodyRoots?: Map<string, Set<any>>, loadedExternalModelDesignators?: Set<string>, modelSearchExternalModelRoots?: Set<any>, toggles?: { 'external-models'?: boolean, 'fallback-bodies'?: boolean, 'model-search-models'?: boolean }, hasLoadedBoardAssemblyModel?: boolean }} state Visibility state.
     * @returns {void}
     */
    static apply(state) {
        const selectionRoots = state?.selectionRoots
        if (!(selectionRoots instanceof Map)) {
            return
        }

        const selectedVariantGroupKeys =
            PcbScene3dComponentVisibility.#selectedVariantGroupKeys(
                selectionRoots,
                state?.selectedDesignator
            )
        selectionRoots.forEach((roots, designator) => {
            roots?.forEach?.((rootObject) => {
                if (!rootObject) {
                    return
                }

                rootObject.visible =
                    !rootObject.userData?.scene3dModelHidden &&
                    !PcbScene3dComponentVisibility.isHidden(
                        state?.hiddenDesignators,
                        designator
                    ) &&
                    !PcbScene3dComponentVisibility.#isUnselectedVariantSibling(
                        rootObject,
                        designator,
                        state?.selectedDesignator,
                        selectedVariantGroupKeys
                    ) &&
                    PcbScene3dComponentVisibility.#resolveRootVisible(
                        state,
                        designator,
                        rootObject
                    )
            })
        })
    }

    /**
     * Resolves variant groups represented by the selected component roots.
     * @param {Map<string, Set<any>>} selectionRoots Registered selectable roots.
     * @param {string | undefined} selectedDesignator Current selection.
     * @returns {Set<string>}
     */
    static #selectedVariantGroupKeys(selectionRoots, selectedDesignator) {
        const selectedKey =
            PcbScene3dComponentVisibility.#normalizeDesignator(
                selectedDesignator
            )
        const groups = new Set()
        if (!selectedKey) {
            return groups
        }

        selectionRoots.get(selectedKey)?.forEach?.((rootObject) => {
            const groupKey =
                PcbScene3dComponentVisibility.#variantGroupKey(rootObject)
            if (groupKey) {
                groups.add(groupKey)
            }
        })
        return groups
    }

    /**
     * Checks whether one selectable root is an alternate of the selection.
     * @param {any} rootObject Selectable root.
     * @param {string} designator Root designator.
     * @param {string | undefined} selectedDesignator Current selection.
     * @param {Set<string>} selectedVariantGroupKeys Selected variant groups.
     * @returns {boolean}
     */
    static #isUnselectedVariantSibling(
        rootObject,
        designator,
        selectedDesignator,
        selectedVariantGroupKeys
    ) {
        const selectedKey =
            PcbScene3dComponentVisibility.#normalizeDesignator(designator)
        const activeKey =
            PcbScene3dComponentVisibility.#normalizeDesignator(
                selectedDesignator
            )
        if (!activeKey || !selectedVariantGroupKeys.size) {
            return false
        }

        if (selectedKey === activeKey) {
            return false
        }

        const groupKey =
            PcbScene3dComponentVisibility.#variantGroupKey(rootObject)
        return Boolean(groupKey && selectedVariantGroupKeys.has(groupKey))
    }

    /**
     * Reads the authored co-located variant group key from a render root.
     * @param {any} rootObject Render root.
     * @returns {string}
     */
    static #variantGroupKey(rootObject) {
        return String(rootObject?.userData?.scene3dVariantGroupKey || '').trim()
    }

    /**
     * Resolves root-level visibility before selected-component hiding.
     * @param {{ fallbackBodyRoots?: Map<string, Set<any>>, loadedExternalModelDesignators?: Set<string>, modelSearchExternalModelRoots?: Set<any>, toggles?: { 'external-models'?: boolean, 'fallback-bodies'?: boolean, 'model-search-models'?: boolean }, hasLoadedBoardAssemblyModel?: boolean }} state Visibility state.
     * @param {string} designator Component designator.
     * @param {any} rootObject Render root.
     * @returns {boolean}
     */
    static #resolveRootVisible(state, designator, rootObject) {
        if (
            PcbScene3dComponentVisibility.#isFallbackRoot(
                state?.fallbackBodyRoots,
                designator,
                rootObject
            )
        ) {
            return PcbScene3dComponentVisibility.#resolveFallbackVisible(
                state,
                designator,
                rootObject
            )
        }

        if (state?.modelSearchExternalModelRoots?.has?.(rootObject)) {
            return (
                Boolean(state?.toggles?.['external-models']) &&
                state?.toggles?.['model-search-models'] !== false
            )
        }

        return true
    }

    /**
     * Resolves fallback root visibility from current detail toggles.
     * @param {{ loadedExternalModelDesignators?: Set<string>, toggles?: { 'external-models'?: boolean, 'fallback-bodies'?: boolean }, hasLoadedBoardAssemblyModel?: boolean }} state Visibility state.
     * @param {string} designator Component designator.
     * @param {any} rootObject Render root.
     * @returns {boolean}
     */
    static #resolveFallbackVisible(state, designator, rootObject) {
        const boardAssemblyActive =
            Boolean(state?.hasLoadedBoardAssemblyModel) &&
            Boolean(state?.toggles?.['external-models'])
        if (boardAssemblyActive) {
            return false
        }

        const showFallbackBodies = Boolean(state?.toggles?.['fallback-bodies'])
        if (!showFallbackBodies) {
            return false
        }

        if (
            PcbScene3dFallbackVisibility.shouldKeepExternalCompanion(
                rootObject,
                state?.toggles
            )
        ) {
            return true
        }

        const hideForLoadedExternal =
            Boolean(state?.toggles?.['external-models']) &&
            state?.loadedExternalModelDesignators?.has?.(
                PcbScene3dComponentVisibility.#normalizeDesignator(designator)
            )

        return showFallbackBodies && !hideForLoadedExternal
    }

    /**
     * Checks whether a root belongs to fallback-body tracking.
     * @param {Map<string, Set<any>> | undefined} fallbackBodyRoots Fallback roots.
     * @param {string} designator Component designator.
     * @param {any} rootObject Render root.
     * @returns {boolean}
     */
    static #isFallbackRoot(fallbackBodyRoots, designator, rootObject) {
        if (!(fallbackBodyRoots instanceof Map)) {
            return false
        }

        return Boolean(
            fallbackBodyRoots
                .get(
                    PcbScene3dComponentVisibility.#normalizeDesignator(
                        designator
                    )
                )
                ?.has?.(rootObject)
        )
    }

    /**
     * Normalizes component designator keys.
     * @param {string} designator Raw designator.
     * @returns {string}
     */
    static #normalizeDesignator(designator) {
        return String(designator || '').trim()
    }
}
