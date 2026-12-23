import { PcbScene3dMeshMerger } from './PcbScene3dMeshMerger.mjs'
import { PcbScene3dTriangleBlocks } from './PcbScene3dTriangleBlocks.mjs'

/**
 * Joins the bodies of placed models. A model may consist of hundreds of bodies
 * in few colors, and a board shows the same model many times.
 */
export class PcbScene3dModelMeshJoiner {
    /** @type {Map<string, any>} */
    #geometries = new Map()

    /**
     * Joins the bodies of one placed model that look the same. Everything that
     * looks at single bodies, such as the repairs of its place, has to be done.
     * @param {any} THREE Three.js namespace.
     * @param {any} placementGroup Placed model.
     * @returns {void}
     */
    join(THREE, placementGroup) {
        const models = []
        placementGroup.traverse?.((node) => {
            if (node.userData?.scene3dModel) models.push(node)
        })
        for (const model of models) {
            PcbScene3dMeshMerger.merge(THREE, model, this.#geometries)
            // Rays could skip whole bodies as long as each had its own mesh.
            PcbScene3dTriangleBlocks.attach(model)
        }
    }
}
