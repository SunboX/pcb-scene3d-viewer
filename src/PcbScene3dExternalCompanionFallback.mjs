import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'

/**
 * Detects fallback bodies that should remain visible as companions for partial
 * external model placements.
 */
export class PcbScene3dExternalCompanionFallback {
    /**
     * Finds the components whose fallback bodies should remain visible as the
     * package companions for partial embedded external models. A board can
     * have thousands of components and models, so the models are looked up by
     * component, and authored bodies only matter to components with a partial
     * model.
     * @param {{ components?: object[], externalPlacements?: object[], staticBodyPlacements?: object[] }} sceneDescription Scene data.
     * @returns {Set<object>} Components of the scene.
     */
    static findKept(sceneDescription) {
        const partialKeys = PcbScene3dExternalCompanionFallback.#partialKeys(
            PcbScene3dExternalCompanionFallback.#list(
                sceneDescription?.externalPlacements
            )
        )
        const candidates = partialKeys.size
            ? PcbScene3dExternalCompanionFallback.#list(
                  sceneDescription?.components
              ).filter((component) =>
                  partialKeys.has(PcbScene3dComponentKey.of(component))
              )
            : []
        if (!candidates.length) return new Set()

        const bases = PcbScene3dExternalCompanionFallback.#authoredBases(
            PcbScene3dExternalCompanionFallback.#list(
                sceneDescription?.staticBodyPlacements
            )
        )
        return new Set(
            candidates.filter(
                (component) =>
                    !PcbScene3dExternalCompanionFallback.#hasAuthoredBase(
                        bases,
                        component
                    )
            )
        )
    }

    /**
     * Resolves one list of a scene description.
     * @param {unknown} rows List of a scene.
     * @returns {object[]}
     */
    static #list(rows) {
        return Array.isArray(rows) ? rows : []
    }

    /**
     * Finds the components that have a partial embedded model, but no
     * complete one.
     * @param {object[]} placements External model placements.
     * @returns {Set<string>} Component keys.
     */
    static #partialKeys(placements) {
        const partial = new Set()
        const complete = new Set()
        for (const placement of placements) {
            const componentKey = PcbScene3dComponentKey.of(placement)
            if (
                !componentKey ||
                String(placement?.externalModel?.origin || '').toLowerCase() !==
                    'embedded'
            ) {
                continue
            }
            const bounds = placement?.projection?.boundsMil
            if (PcbScene3dExternalCompanionFallback.#hasPositiveBounds(bounds))
                complete.add(componentKey)
            else if (
                PcbScene3dExternalCompanionFallback.#isPartialPlacement(
                    placement
                )
            )
                partial.add(componentKey)
        }
        complete.forEach((componentKey) => partial.delete(componentKey))
        return partial
    }

    /**
     * Collects the authored static bodies that can act as a package base.
     * @param {object[]} placements Static body placements.
     * @returns {{ side: string, x: number, y: number, reach: number }[]} Places, and how close a component has to be.
     */
    static #authoredBases(placements) {
        const bases = []
        for (const placement of placements) {
            const geometry = placement?.geometry
            if (
                String(geometry?.kind || '').toLowerCase() !==
                'extruded-polygon'
            ) {
                continue
            }
            const span =
                PcbScene3dExternalCompanionFallback.#geometrySpan(geometry)
            if (!(span.width > 0 && span.depth > 0)) continue
            bases.push({
                side: PcbScene3dExternalCompanionFallback.#side(placement),
                x: Number(placement?.positionMil?.x || 0),
                y: Number(placement?.positionMil?.y || 0),
                reach: Math.max(30, span.width / 2, span.depth / 2)
            })
        }
        return bases
    }

    /**
     * Checks whether an authored static body already provides the package base
     * for one partial embedded placement.
     * @param {{ side: string, x: number, y: number, reach: number }[]} bases Authored bases.
     * @param {{ mountSide?: string, positionMil?: { x?: number, y?: number }, body?: { sizeMil?: { width?: number, depth?: number } } }} component Component scene entry.
     * @returns {boolean}
     */
    static #hasAuthoredBase(bases, component) {
        const side = PcbScene3dExternalCompanionFallback.#side(component)
        const size = component?.body?.sizeMil || {}
        const reach = Math.max(
            Number(size.width || 0) / 2,
            Number(size.depth || 0) / 2
        )
        const x = Number(component?.positionMil?.x || 0)
        const y = Number(component?.positionMil?.y || 0)
        return bases.some(
            (base) =>
                base.side === side &&
                Math.hypot(base.x - x, base.y - y) <=
                    Math.max(base.reach, reach)
        )
    }

    /**
     * Resolves the board side of a placement or component.
     * @param {{ mountSide?: string } | null | undefined} entry Scene entry.
     * @returns {string}
     */
    static #side(entry) {
        return String(entry?.mountSide || 'top').toLowerCase()
    }

    /**
     * Resolves width and depth for one polygon geometry.
     * @param {{ verticesMil?: { x?: number, y?: number }[] } | undefined} geometry Static geometry.
     * @returns {{ width: number, depth: number }}
     */
    static #geometrySpan(geometry) {
        const vertices = Array.isArray(geometry?.verticesMil)
            ? geometry.verticesMil
            : []
        if (vertices.length < 3) {
            return { width: 0, depth: 0 }
        }

        const xs = vertices.map((vertex) => Number(vertex?.x || 0))
        const ys = vertices.map((vertex) => Number(vertex?.y || 0))

        return {
            width: Math.max(...xs) - Math.min(...xs),
            depth: Math.max(...ys) - Math.min(...ys)
        }
    }

    /**
     * Checks for embedded external placements that represent a sub-body, not a
     * complete replacement for the procedural component body.
     * @param {object} placement Embedded model placement.
     * @returns {boolean}
     */
    static #isPartialPlacement(placement) {
        const projection = placement?.projection || {}
        const bounds = projection?.boundsMil || {}

        return (
            String(projection?.source || '').toLowerCase() ===
                'model-anchor-fallback' &&
            Math.max(
                Number(bounds.width || 0),
                Number(bounds.depth || 0),
                Number(bounds.height || 0)
            ) <= 0
        )
    }

    /**
     * Checks whether projection bounds describe a complete renderable model.
     * @param {{ width?: number, depth?: number, height?: number } | undefined} bounds Projection bounds.
     * @returns {boolean}
     */
    static #hasPositiveBounds(bounds) {
        return (
            Number(bounds?.width || 0) > 0 &&
            Number(bounds?.depth || 0) > 0 &&
            Number(bounds?.height || 0) > 0
        )
    }
}
