import { PcbScene3dModelBounds } from './PcbScene3dModelBounds.mjs'

/**
 * Point with the few vector operations that the seating rules of the 3D view
 * need, so that an export can use them without a renderer.
 */
class SeatingPoint {
    x = 0
    y = 0
    z = 0

    /**
     * Reads one vertex.
     * @param {{ vertices: number[][] }} attribute Vertex list.
     * @param {number} index Vertex index.
     * @returns {SeatingPoint}
     */
    fromBufferAttribute(attribute, index) {
        ;[this.x, this.y, this.z] = attribute.vertices[index]
        return this
    }

    /**
     * Applies the height of the model group, its only transform.
     * @param {{ z: number }} position Position of the model group.
     * @returns {SeatingPoint}
     */
    applyMatrix4(position) {
        this.z += position.z
        return this
    }

    /**
     * Stores the difference of two points.
     * @param {SeatingPoint} left Left point.
     * @param {SeatingPoint} right Right point.
     * @returns {SeatingPoint}
     */
    subVectors(left, right) {
        this.x = left.x - right.x
        this.y = left.y - right.y
        this.z = left.z - right.z
        return this
    }

    /**
     * Stores the cross product of two points.
     * @param {SeatingPoint} left Left point.
     * @param {SeatingPoint} right Right point.
     * @returns {SeatingPoint}
     */
    crossVectors(left, right) {
        const { x, y, z } = left
        this.x = y * right.z - z * right.y
        this.y = z * right.x - x * right.z
        this.z = x * right.y - y * right.x
        return this
    }

    /**
     * Returns the distance from the origin.
     * @returns {number}
     */
    length() {
        return Math.hypot(this.x, this.y, this.z)
    }
}

/**
 * Bounds of a model group along `z`.
 */
class SeatingBox {
    min = { z: Infinity }

    /**
     * Measures a model group.
     * @param {{ position: { z: number }, parts: { geometry: { attributes: { position: { vertices: number[][] } } } }[] }} group Model group.
     * @returns {SeatingBox}
     */
    setFromObject(group) {
        for (const part of group.parts) {
            for (const vertex of part.geometry.attributes.position.vertices) {
                this.min.z = Math.min(this.min.z, vertex[2] + group.position.z)
            }
        }
        return this
    }
}

const SEATING_RUNTIME = Object.freeze({
    Vector3: SeatingPoint,
    Box3: SeatingBox
})

/**
 * Seats export models on the board by the rules of the 3D view.
 */
export class PcbAssemblyModelSeating {
    /**
     * Resolves how far a model has to move along `z` to stand on its mount
     * plane.
     * @param {{ vertices?: number[][], faces?: number[][] }[]} meshes All meshes of one model, turned and scaled.
     * @param {object} sceneDescription Scene description.
     * @param {object} placement Model placement.
     * @returns {number}
     */
    static shiftZ(meshes, sceneDescription, placement) {
        const position = { z: 0 }
        const parts = meshes.map((mesh) =>
            PcbAssemblyModelSeating.#part(mesh, position)
        )

        PcbScene3dModelBounds.seatOnMountPlane(
            SEATING_RUNTIME,
            {
                position,
                parts,
                traverse: (callback) => parts.forEach(callback)
            },
            { sceneDescription, placement }
        )

        return position.z
    }

    /**
     * Presents one mesh as the seating rules read it. Every face counts with
     * its own corners, because the rules weigh planes by their corners.
     * @param {{ vertices?: number[][], faces?: number[][] }} mesh Model mesh.
     * @param {{ z: number }} position Position of the model group.
     * @returns {object}
     */
    static #part(mesh, position) {
        const corners = (mesh?.faces || []).flatMap((face) =>
            face
                .slice(2)
                .flatMap((corner, index) => [face[0], face[index + 1], corner])
        )
        const vertices = corners
            .map((index) => mesh.vertices[index])
            .filter(Boolean)

        return {
            geometry: {
                attributes: { position: { vertices, count: vertices.length } }
            },
            matrixWorld: position
        }
    }
}
