import { PcbScene3dCopperSeat } from './PcbScene3dCopperSeat.mjs'
import { PcbScene3dModelContacts } from './PcbScene3dModelContacts.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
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
     * Places each contact in the same model-local frame as its pad hint.
     * @param {{ x: number, y: number, z: number }} position Position of the model group.
     * @returns {SeatingPoint}
     */
    applyMatrix4(position) {
        this.x += position.x
        this.y += position.y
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
    #board
    #contacts
    #ySign

    /**
     * Reuse the same footprint index as the viewport. Testing land support
     * only needs the numeric pad geometry and no Three.js scene.
     * @param {object} sceneDescription Prepared PCB.
     * @param {{ySign:number}} frame Mapping from the board to the export.
     */
    constructor(sceneDescription, frame) {
        if (
            PcbScene3dCopperSeat.hasCopper(sceneDescription) &&
            sceneDescription.detail.pads?.length
        ) {
            this.#board = sceneDescription.board
            this.#contacts = new PcbScene3dModelContacts(null, sceneDescription)
            this.#ySign = frame.ySign
        }
    }

    /**
     * Shift a whole package after placement. Geometry here is already in
     * right-handed export coordinates, pad queries still use scene axes.
     * @param {object[]} meshes Placed model meshes with export-owned vertices.
     * @param {object} placement Model placement.
     */
    seatOnCopper(meshes, placement) {
        if (!this.#contacts || placement.sourceType === 'board-assembly') return
        const side =
            String(placement.mountSide).toLowerCase() === 'bottom'
                ? 'bottom'
                : 'top'
        const sign = side === 'bottom' ? -1 : 1
        const face = PcbScene3dPadFactory.surfaceZ(this.#board, 0)
        const min = { x: Infinity, y: Infinity }
        const max = { x: -Infinity, y: -Infinity }
        let support = Infinity
        let tip = Infinity
        for (const mesh of meshes) {
            let low = Infinity
            for (const [x, y, z] of mesh.vertices) {
                low = Math.min(low, sign * z)
                min.x = Math.min(min.x, x)
                min.y = Math.min(min.y, this.#ySign * y)
                max.x = Math.max(max.x, x)
                max.y = Math.max(max.y, this.#ySign * y)
            }
            if (low < 0) {
                tip = Math.min(tip, low)
                support = Math.min(support, this.#shoulder(mesh, sign, face))
            } else {
                support = Math.min(support, low)
            }
        }
        const delta = PcbScene3dCopperSeat.supportOffset(
            this.#board,
            placement,
            this.#contacts,
            side,
            { min, max },
            support,
            tip
        )
        if (!delta) return
        for (const mesh of meshes) {
            for (const vertex of mesh.vertices) vertex[2] += delta
        }
    }

    /**
     * A body may share one mesh with its through pins.
     * @param {object} mesh Placed assembly mesh.
     * @param {number} sign Outward board normal.
     * @param {number} face Positive copper height.
     * @returns {number} Lowest supporting shoulder, if any.
     */
    #shoulder(mesh, sign, face) {
        const a = new SeatingPoint(),
            b = new SeatingPoint(),
            c = new SeatingPoint()
        let low = Infinity
        for (const polygon of mesh.faces || []) {
            if (polygon.length < 3) continue
            a.fromBufferAttribute(mesh, polygon[0])
            if (sign * a.z >= low) continue
            for (let i = 2; i < polygon.length; i++) {
                b.fromBufferAttribute(mesh, polygon[i - 1])
                c.fromBufferAttribute(mesh, polygon[i])
                low = Math.min(
                    low,
                    PcbScene3dCopperSeat.shoulderZ(a, b, c, sign, sign, face)
                )
            }
        }
        return low
    }

    /**
     * Resolves how far a model has to move along `z` to stand on its mount
     * plane.
     * @param {{ vertices?: number[][], faces?: number[][] }[]} meshes All meshes of one model, turned and scaled.
     * @param {object} sceneDescription Scene description.
     * @param {object} placement Model placement.
     * @param {object} offset Source offset before mount-plane adjustment.
     * @returns {number}
     */
    static shiftZ(meshes, sceneDescription, placement, offset) {
        if (placement.externalModel?.preserveSourceOrigin) return 0
        const position = { x: offset.x, y: offset.y, z: 0 }
        const indexed = ['step', 'stp'].includes(
            String(placement.externalModel?.format || '').toLowerCase()
        )
        const parts = meshes.map((mesh) =>
            PcbAssemblyModelSeating.#part(mesh, position, indexed)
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
     * Weight height samples as in the loaded model. STEP has indexed vertices,
     * while flat geometry such as VRML repeats each shared corner.
     * @param {{ vertices?: number[][], faces?: number[][] }} mesh Model mesh.
     * @param {{ x: number, y: number, z: number }} position Position of the model group.
     * @param {boolean} indexed Whether the viewer samples indexed vertices.
     * @returns {object}
     */
    static #part(mesh, position, indexed) {
        const corners = (mesh?.faces || []).flatMap((face) =>
            face
                .slice(2)
                .flatMap((corner, index) => [face[0], face[index + 1], corner])
        )
        const vertices = indexed
            ? mesh.vertices
            : corners.map((index) => mesh.vertices[index]).filter(Boolean)

        return {
            geometry: {
                attributes: { position: { vertices, count: vertices.length } },
                index: indexed
                    ? { count: corners.length, getX: (i) => corners[i] }
                    : null
            },
            matrixWorld: position
        }
    }
}
