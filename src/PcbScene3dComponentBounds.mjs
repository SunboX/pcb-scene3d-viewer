/**
 * Measures where a component is drawn in the 3D scene.
 */
export class PcbScene3dComponentBounds {
    /**
     * Resolves the middle and the reach of one component in world coordinates.
     * Drawn bodies count first. Without one, the marker on the board shows the
     * component, and switched off bodies only help where that is missing too.
     * @param {any} THREE Three.js namespace.
     * @param {Iterable<any> | null | undefined} roots Render roots of the component.
     * @param {any} [marker] Render root of its marker on the board.
     * @returns {{ center: { x: number, y: number, z: number }, radius: number } | null}
     */
    static resolve(THREE, roots, marker = null) {
        if (!THREE?.Box3) {
            return null
        }

        const bodies = [...(roots || [])].filter(Boolean)
        const drawnBodies = bodies.filter((body) =>
            PcbScene3dComponentBounds.#isDrawn(body)
        )
        return (
            PcbScene3dComponentBounds.#measure(THREE, drawnBodies) ||
            PcbScene3dComponentBounds.#measure(THREE, marker ? [marker] : []) ||
            PcbScene3dComponentBounds.#measure(THREE, bodies)
        )
    }

    /**
     * Measures the common middle of several roots and the reach of the largest.
     * @param {any} THREE Three.js namespace.
     * @param {any[]} roots Render roots.
     * @returns {{ center: { x: number, y: number, z: number }, radius: number } | null}
     */
    static #measure(THREE, roots) {
        const common = new THREE.Box3()
        const size = new THREE.Vector3()
        let radius = 0
        roots.forEach((root) => {
            // The view scale of the parents may have changed since the last
            // render, and Box3 only updates the root and its children.
            root.updateWorldMatrix?.(true, false)
            const box = new THREE.Box3().setFromObject(root)
            if (box.isEmpty()) {
                return
            }
            common.union(box)
            radius = Math.max(radius, box.getSize(size).length() / 2)
        })
        if (common.isEmpty()) {
            return null
        }

        const { x, y, z } = common.getCenter(new THREE.Vector3())
        return [x, y, z, radius].every(Number.isFinite)
            ? { center: { x, y, z }, radius }
            : null
    }

    /**
     * Checks that neither the object nor one of its parents is switched off.
     * @param {any} root Render root.
     * @returns {boolean}
     */
    static #isDrawn(root) {
        for (let object = root; object; object = object.parent || null) {
            if (object.visible === false) {
                return false
            }
        }

        return true
    }
}
