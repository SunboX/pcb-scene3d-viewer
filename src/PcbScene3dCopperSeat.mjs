import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'

/** Reconciles near-surface support planes with the rendered copper face. */
export class PcbScene3dCopperSeat {
    // Same gap in mils accepted for a model foot by the solder generator.
    static tolerance = 3

    /**
     * Scenes without copper retain the mounting plane from the source file.
     * @param {object} sceneDescription Board and normalized copper detail.
     * @returns {boolean} Whether the scene defines a copper surface.
     */
    static hasCopper(sceneDescription) {
        const detail = sceneDescription?.detail
        return Boolean(
            Number(sceneDescription?.board?.thicknessMil) > 0 &&
            (detail?.pads?.length ||
                detail?.tracks?.length ||
                detail?.arcs?.length ||
                detail?.fills?.length ||
                detail?.polygons?.length ||
                detail?.vias?.length ||
                detail?.copperTexts?.length)
        )
    }

    /**
     * Leave raised bodies and deep insertions at their authored heights.
     * @param {{ thicknessMil?: number }} board Substrate dimensions.
     * @param {number} supportZ Measured support in signed board coordinates.
     * @param {'top'|'bottom'} side Mounted face.
     * @returns {number} Signed correction along board Z in mils.
     */
    static offset(board, supportZ, side) {
        if (!(Number(board?.thicknessMil) > 0)) return 0
        const sign = side === 'bottom' ? -1 : 1
        const delta = sign * PcbScene3dPadFactory.surfaceZ(board, 0) - supportZ
        return Math.abs(delta) <= this.tolerance ? delta : 0
    }

    /**
     * Match only near-surface supports with copper under their footprint.
     * @param {object} board Board dimensions.
     * @param {object} placement One normalized model placement.
     * @param {object} contacts Pad index shared by all placements.
     * @param {'top'|'bottom'} side Mounted face.
     * @param {object} bounds Footprint bounds in centered scene coordinates.
     * @param {number} support Outward height of the lowest foot or shoulder.
     * @param {number} tip Outward height of the lowest through pin.
     * @returns {number|null} Signed displacement, or null without a valid contact.
     */
    static supportOffset(
        board,
        placement,
        contacts,
        side,
        bounds,
        support,
        tip
    ) {
        const sign = side === 'bottom' ? -1 : 1
        const face = PcbScene3dPadFactory.surfaceZ(board, 0)
        if (
            !Number.isFinite(support) ||
            Math.abs(support - face) > this.tolerance
        )
            return null
        const delta = this.offset(board, sign * support, side)
        // Never withdraw a barely protruding pin into the opposite annulus.
        if (tip <= -face && tip + sign * delta >= -face) return null
        return contacts.hasSupport(placement, bounds, side) ? delta : null
    }

    /**
     * Test a triangle in board coordinates for a downward facing shoulder.
     * @param {{x:number,y:number,z:number}} a First corner.
     * @param {{x:number,y:number,z:number}} b Second corner.
     * @param {{x:number,y:number,z:number}} c Third corner.
     * @param {number} sign Outward board normal.
     * @param {number} orientation Sign corrected for a mirror transform.
     * @param {number} face Positive copper height.
     * @returns {number} Support height or Infinity for a non-supporting facet.
     */
    static shoulderZ(a, b, c, sign, orientation, face) {
        const z = sign * a.z
        if (
            Math.abs(z - face) > this.tolerance ||
            Math.abs(a.z - b.z) > 0.001 ||
            Math.abs(a.z - c.z) > 0.001
        )
            return Infinity
        const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
        return area * orientation < 0 ? z : Infinity
    }

    /**
     * Seat a repaired model as one rigid unit, before measuring solder.
     * Keep the adjustment target and shared source geometry unchanged.
     * @param {any} THREE Three.js namespace.
     * @param {{ thicknessMil?: number }} board Substrate dimensions.
     * @param {object} placement External placement.
     * @param {any} root Placement wrapper in the board's model group.
     * @param {import('./PcbScene3dModelContacts.mjs').PcbScene3dModelContacts} contacts Shared contact index.
     */
    static placeExternal(THREE, board, placement, root, contacts) {
        if (
            !(Number(board?.thicknessMil) > 0) ||
            root.userData?.scene3dPlacementType === 'board-assembly' ||
            !root.updateWorldMatrix ||
            !root.parent?.matrixWorld
        )
            return

        const bottom = String(placement.mountSide).toLowerCase() === 'bottom'
        const sign = bottom ? -1 : 1
        const face = PcbScene3dPadFactory.surfaceZ(board, 0)
        root.updateWorldMatrix(true, true)
        const inverse = root.parent.matrixWorld.clone().invert()
        const transform = new THREE.Matrix4()
        const bounds = new THREE.Box3()
        const box = new THREE.Box3()
        let support = Infinity
        let tip = Infinity
        root.traverse((mesh) => {
            const geometry = mesh.geometry
            if (!mesh.isMesh || !geometry?.attributes?.position) return
            transform.multiplyMatrices(inverse, mesh.matrixWorld)
            if (!geometry.boundingBox) geometry.computeBoundingBox()
            bounds.union(box.copy(geometry.boundingBox).applyMatrix4(transform))
            const low = this.#lowest(geometry, transform, sign)
            if (low < 0) {
                // A connector housing and all its pins can be a single mesh.
                tip = Math.min(tip, low)
                support = Math.min(
                    support,
                    this.#shoulder(THREE, geometry, transform, sign, face)
                )
            } else {
                support = Math.min(support, low)
            }
        })
        const side = bottom ? 'bottom' : 'top'
        const delta = this.supportOffset(
            board,
            placement,
            contacts,
            side,
            bounds,
            support,
            tip
        )
        if (delta === null) return
        root.position.z += delta
        const tilt = placement.tiltDeg
        if (tip === Infinity && !tilt?.x && !tilt?.y)
            contacts.levelFeet(placement, root, side)
    }

    /**
     * A rotation in the board plane preserves the exact Z bounds of a shared
     * mesh. With a tilt the lowest corner of that box can be empty space.
     * @param {any} geometry Model mesh geometry.
     * @param {any} transform Mesh to centered board coordinates.
     * @param {number} sign Outward board normal.
     * @returns {number} Lowest point along the outward normal.
     */
    static #lowest(geometry, transform, sign) {
        const e = transform.elements
        if (Math.abs(e[2]) + Math.abs(e[6]) < 1e-10) {
            const { min, max } = geometry.boundingBox
            const z = sign * e[10] > 0 ? min.z : max.z
            return sign * (e[10] * z + e[14])
        }
        const p = geometry.attributes.position
        let low = Infinity
        for (let i = 0; i < p.count; i++) {
            const z = e[2] * p.getX(i) + e[6] * p.getY(i) + e[10] * p.getZ(i)
            low = Math.min(low, sign * (z + e[14]))
        }
        return low
    }

    /**
     * A pin tip is below the board. Only a flat facet facing the mounting
     * surface can establish the seat of a solid extending through it.
     * @param {any} THREE Three.js namespace.
     * @param {any} geometry Model mesh geometry.
     * @param {any} transform Mesh to centered board coordinates.
     * @param {number} sign Outward board normal.
     * @param {number} face Positive copper height.
     * @returns {number} Lowest support plane or Infinity for a bare pin.
     */
    static #shoulder(THREE, geometry, transform, sign, face) {
        const p = geometry.attributes.position
        const index = geometry.index
        const length = index?.count ?? p.count
        const points = [
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3()
        ]
        const orientation = sign * Math.sign(transform.determinant())
        let low = Infinity
        for (let i = 0; i + 2 < length; i += 3) {
            const [a, b, c] = points
            for (let j = 0; j < 3; j++) {
                const k = index ? index.getX(i + j) : i + j
                points[j].fromBufferAttribute(p, k).applyMatrix4(transform)
            }
            if (sign * a.z < low)
                low = Math.min(
                    low,
                    this.shoulderZ(a, b, c, sign, orientation, face)
                )
        }
        return low
    }
}
