/**
 * @typedef {object} PcbScene3dStaticMesh
 * @property {any} mesh Mesh, line, or cloud of points.
 * @property {any} matrix Its place in the coordinates of the root, or null when it depends on the view.
 * @property {boolean} isPlain Whether it can be drawn together with others.
 */

/**
 * Finds the meshes below a group whose places do not change among each other,
 * so that they can be drawn together.
 */
export class PcbScene3dStaticMeshes {
    /**
     * Collects all visible meshes below a node, and lines and points as well,
     * because they are drawn in turn with them. What is compensated for the
     * direction of the view keeps moving.
     * @param {any} THREE Three.js namespace.
     * @param {any} root Node whose own place does not matter.
     * @returns {PcbScene3dStaticMesh[]}
     */
    static collect(THREE, root) {
        const found = []
        const visit = (parent, place) => {
            for (const node of parent.children) {
                if (!node.visible) continue

                if (node.matrixAutoUpdate) node.updateMatrix()
                const matrix =
                    place && !node.userData.scene3dViewCompensation
                        ? new THREE.Matrix4().multiplyMatrices(
                              place,
                              node.matrix
                          )
                        : null
                if (node.isMesh || node.isLine || node.isPoints) {
                    found.push({
                        mesh: node,
                        matrix,
                        isPlain: PcbScene3dStaticMeshes.#isPlain(node, matrix)
                    })
                }
                visit(node, matrix)
            }
        }
        visit(root, new THREE.Matrix4())
        return found
    }

    /**
     * Removes meshes that others replace, and all groups below a node that
     * contain nothing.
     * @param {any} parent Node.
     * @param {Set<any>} [replaced] Meshes to remove.
     * @returns {void}
     */
    static removeEmptyGroups(parent, replaced = new Set()) {
        // Removing thousands of children one by one would move all others
        // every time.
        const { children } = parent
        let count = 0
        for (const node of children) {
            PcbScene3dStaticMeshes.removeEmptyGroups(node, replaced)
            if (replaced.has(node) || (node.isGroup && !node.children.length)) {
                node.parent = null
                continue
            }
            children[count] = node
            count += 1
        }
        children.length = count
    }

    /**
     * Lists what two meshes must have in common besides their look.
     * @param {any} mesh Mesh.
     * @returns {string}
     */
    static traits(mesh) {
        return [
            mesh.renderOrder,
            mesh.layers.mask,
            mesh.castShadow,
            mesh.receiveShadow
        ].join(' ')
    }

    /**
     * Gives a mesh the traits of the ones that it replaces.
     * @param {any} mesh New mesh.
     * @param {any} source One of the replaced meshes.
     * @returns {any} The new mesh.
     */
    static withTraits(mesh, source) {
        mesh.name = source.name
        mesh.renderOrder = source.renderOrder
        mesh.layers.mask = source.layers.mask
        mesh.castShadow = source.castShadow
        mesh.receiveShadow = source.receiveShadow
        return mesh
    }

    /**
     * Tells whether there is nothing special about a mesh.
     * @param {any} node Mesh.
     * @param {any} matrix Its place, or null when it depends on the view.
     * @returns {boolean}
     */
    static #isPlain(node, matrix) {
        return (
            Boolean(node.isMesh && matrix) &&
            !node.isInstancedMesh &&
            !node.isSkinnedMesh &&
            !node.isBatchedMesh &&
            !node.children.length &&
            !node.morphTargetInfluences?.length &&
            node.geometry.drawRange.count === Infinity &&
            // Mirrored triangles would face the other way.
            matrix.determinant() > 0
        )
    }
}
