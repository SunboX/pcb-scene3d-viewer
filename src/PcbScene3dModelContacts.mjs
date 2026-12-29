import { PcbScene3dPackageRecess } from './PcbScene3dPackageRecess.mjs'
import { PcbScene3dLeadPlane } from './PcbScene3dLeadPlane.mjs'
import { PcbScene3dSolderPopulation } from './PcbScene3dSolderPopulation.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dCopperSeat } from './PcbScene3dCopperSeat.mjs'
import { PcbScene3dSolderJoints } from './PcbScene3dSolderJoints.mjs'
import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbScene3dPadFactory } from './PcbScene3dPadFactory.mjs'
import { PcbScene3dContactPads } from './PcbScene3dContactPads.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dContactParts } from './PcbScene3dContactParts.mjs'

/** Finds conductive parts of a seated model before drawing batches are built. */
export class PcbScene3dModelContacts {
    // Allow a thin solder layer between the copper face and the foot (mils).
    static #SEAT = PcbScene3dCopperSeat.tolerance
    #parts = new WeakMap()
    #halfThickness
    #padSurface
    #pads
    #components = new Map()
    #multipart = new Set()
    #contactParts
    #three

    /**
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Board and pad metadata.
     */
    constructor(THREE, sceneDescription) {
        this.#three = THREE
        this.#contactParts = new PcbScene3dContactParts(THREE)
        this.#halfThickness = Number(sceneDescription?.board?.thicknessMil) / 2
        this.#padSurface = this.#halfThickness
        if (sceneDescription?.detail?.pads?.length) {
            this.#padSurface = PcbScene3dPadFactory.surfaceZ(
                sceneDescription.board,
                0
            )
            this.#pads = new PcbScene3dContactPads(sceneDescription)
            for (const component of Array.isArray(sceneDescription.components)
                ? sceneDescription.components
                : []) {
                const key = PcbScene3dComponentKey.of(component)
                if (key)
                    this.#components.set(
                        key,
                        this.#components.has(key) ? null : component
                    )
            }
            // Separate model roots can have independent hidden states. Only
            // measured joints can be safely attributed to one of these roots.
            const seen = new Set()
            for (const placement of Array.isArray(
                sceneDescription.externalPlacements
            )
                ? sceneDescription.externalPlacements
                : []) {
                const key = PcbScene3dComponentKey.of(placement)
                if (seen.has(key)) this.#multipart.add(key)
                seen.add(key)
            }
        }
    }

    /**
     * A rigid pose may have several rows of feet at slightly different
     * heights. Use only a single, identified component and its own lands.
     */
    levelFeet(placement, root, side) {
        const key = PcbScene3dComponentKey.of(placement)
        const owner =
            placement.componentIndex ??
            this.#components.get(key)?.componentIndex
        if (
            !this.#pads ||
            this.#multipart.has(key) ||
            !Number.isInteger(owner) ||
            owner < 0
        )
            return
        const lands = this.#pads
            .owned(owner)
            .filter((land) => land.side === side)
        if (lands.length < 3 || lands.some((land) => land.drill)) return
        PcbScene3dLeadPlane.seat(
            this.#three,
            root,
            this.#pads,
            owner,
            side,
            this.#padSurface
        )
    }

    /**
     * Only lands on this face beneath the model can define its support.
     * A simplified body can lie between the terminals of its own footprint.
     * @param {object} placement Model placement.
     * @param {any} bounds Placement bounds in centered board coordinates.
     * @param {'top'|'bottom'} side Mounted face.
     * @returns {boolean} Whether the model stands over a copper footprint.
     */
    hasSupport(placement, bounds, side) {
        if (!this.#pads) return false
        const key = PcbScene3dComponentKey.of(placement)
        const owner =
            placement.componentIndex ??
            this.#components.get(key)?.componentIndex
        if (Number.isInteger(owner) && owner >= 0) {
            const lands = this.#pads
                .owned(owner)
                .filter((land) => land.side === side)
            if (lands.length)
                return PcbScene3dModelContacts.#withinFootprint(bounds, lands)
        }
        return this.#pads
            .query(bounds, side)
            .some(
                ({ pad }) =>
                    !(
                        owner >= 0 &&
                        pad.componentIndex >= 0 &&
                        owner !== pad.componentIndex
                    )
            )
    }

    /**
     * Work in board coordinates, independent of the current view mirror.
     * Materials belong to this placement, geometry can be shared by thousands.
     * @param {object} placement Model placement.
     * @param {any} root Seated model with isolated materials.
     * @param {boolean} [drawJoints] Whether to generate interactive solder.
     * @returns {any|null} Optional solder mesh in board coordinates.
     */
    apply(placement, root, drawJoints = false) {
        const THREE = this.#three
        if (
            root.userData?.scene3dPlacementType === 'board-assembly' ||
            !Number.isFinite(this.#halfThickness) ||
            !root.updateWorldMatrix ||
            !root.parent?.matrixWorld
        )
            return null

        const key = PcbScene3dComponentKey.of(placement)
        const component = this.#components.get(key)
        const owner = placement.componentIndex ?? component?.componentIndex
        const bottom =
            String(
                placement.mountSide ?? component?.mountSide
            ).toLowerCase() === 'bottom'
        const side = bottom ? 'bottom' : 'top'
        const joints =
            drawJoints &&
            this.#pads &&
            component !== null &&
            (component?.componentIndex == null ||
                component.componentIndex === owner) &&
            (!component?.mountSide ||
                String(component.mountSide).toLowerCase() === side) &&
            !PcbScene3dSolderPopulation.excluded(component) &&
            !PcbScene3dSolderPopulation.excluded(placement)
                ? new PcbScene3dSolderJoints(owner)
                : null
        const seatBounds =
            joints && !this.#multipart.has(key) ? new THREE.Box3() : null
        const hidden = new Set()
        root.updateWorldMatrix(true, true)
        const inverse = root.parent.matrixWorld.clone().invert()
        const transform = new THREE.Matrix4()
        const meshes = []
        root.traverse((mesh) => {
            if (mesh.isMesh && mesh.geometry?.attributes?.position)
                meshes.push(mesh)
        })
        const entries = []
        const confirmed = new Set()
        for (const mesh of meshes) {
            transform.multiplyMatrices(inverse, mesh.matrixWorld)
            const multiple = Array.isArray(mesh.material)
            const materials = multiple ? mesh.material : [mesh.material]
            const parts = this.#localParts(mesh.geometry, multiple)
            for (const [slot, part] of parts) {
                const material = materials[slot]
                // Remember the model finish before plating a soldered tab.
                const entry = {
                    mesh,
                    slot,
                    part,
                    geometry: mesh.geometry,
                    satin:
                        multiple &&
                        PcbScene3dMaterialFinish.isSatinSilver(material)
                }
                entries.push(entry)
                const transmissive = material?.transmission > 0
                if (
                    !(
                        material?.isMeshStandardMaterial ||
                        material?.isMeshPhongMaterial
                    ) ||
                    (transmissive && !seatBounds)
                )
                    continue

                const box = part.bounds.clone().applyMatrix4(transform)
                const seat =
                    (bottom ? -box.max.z : box.min.z) - this.#halfThickness
                const top =
                    (bottom ? -box.min.z : box.max.z) - this.#halfThickness
                const tolerance = PcbScene3dModelContacts.#SEAT
                if (seat > tolerance + this.#padSurface - this.#halfThickness)
                    continue

                const solder =
                    joints &&
                    !transmissive &&
                    material.visible &&
                    !material.transparent &&
                    material.opacity >= 1 &&
                    PcbScene3dModelContacts.#visible(mesh, root)
                        ? joints
                        : null
                // A model can split a pin from the rest of the connector
                // inside the barrel. Its exposed end still wets the far pad,
                // but cannot establish a mounting seat or an SMD deposit.
                const atMount = top >= -tolerance
                if (!atMount && !solder) continue
                if (atMount && solder) seatBounds?.union(box)

                const span = Math.max(
                    box.max.x - box.min.x,
                    box.max.y - box.min.y
                )
                // A slender post traversing the board is a pin, even in a
                // model-only view where the copper layer is unavailable.
                const pin = seat < -tolerance && top - seat > 2.5 * span
                // Do not coat an entire single-material package just
                // because its only low triangles are the feet of its leads.
                const separate = parts.size > 1 || meshes.length > 1
                const row = separate || top - seat <= tolerance
                const matched = atMount && this.#pads?.match(box, side)
                const direct = Boolean(matched)
                // A translucent cover may overlap many unrelated lands. Only
                // suppress inferred deposits under identifiable hidden feet.
                const omitted = seatBounds && !solder ? hidden : null
                if (matched) omitted?.add(matched.pad)
                // A lead can be much longer than its pad. Prefer the
                // measured low facets to a loose fit of the complete part.
                let plated = pin || direct
                if (this.#pads && (solder || (row && !pin))) {
                    const supported = this.#landsOnPads(
                        mesh,
                        part,
                        transform,
                        atMount ? side : null,
                        box,
                        solder,
                        row || direct,
                        omitted
                    )
                    if (supported !== null && !pin)
                        plated = (row || direct) && supported
                }
                if (
                    atMount &&
                    !transmissive &&
                    !material.metalnessMap &&
                    !material.roughnessMap &&
                    plated
                ) {
                    materials[slot] = this.#plated(material)
                    confirmed.add(entry)
                }
            }
            if (!multiple) mesh.material = materials[0]
            else PcbScene3dPackageRecess.apply(THREE, mesh, transform, bottom)
        }
        this.#contactParts.extend(root, entries, confirmed, (material) =>
            this.#plated(material)
        )
        if (!joints) return null
        let terminals = []
        if (seatBounds && !seatBounds.isEmpty()) {
            // A hidden contact still defines the package's original span.
            const footprint = PcbScene3dSolderPopulation.terminals(
                this.#pads.owned(owner),
                side
            )
            if (PcbScene3dModelContacts.#withinFootprint(seatBounds, footprint))
                terminals = footprint.filter((land) => !hidden.has(land.pad))
        }
        return joints.build(THREE, terminals, side)
    }

    /**
     * A simplified body can sit entirely between its pads. A misplaced
     * model outside the footprint must not leave free-standing solder.
     * @param {any} box Visible near-board model bounds.
     * @param {object[]} terminals Confirmed terminals of this component.
     */
    static #withinFootprint(box, terminals) {
        let minX = Infinity,
            minY = Infinity,
            maxX = -Infinity,
            maxY = -Infinity
        for (const { bounds } of terminals) {
            minX = Math.min(minX, bounds.minX)
            minY = Math.min(minY, bounds.minY)
            maxX = Math.max(maxX, bounds.maxX)
            maxY = Math.max(maxY, bounds.maxY)
        }
        return (
            box.max.x > minX &&
            box.min.x < maxX &&
            box.max.y > minY &&
            box.min.y < maxY
        )
    }

    /** Ignore hidden model subassemblies. The runtime controls the placement itself. */
    static #visible(mesh, root) {
        for (let node = mesh; node && node !== root; node = node.parent) {
            if (!node.visible) return false
        }
        return true
    }

    /**
     * One STEP body can contain both the case and multiple lead finishes.
     * Group ranges are offsets into the index buffer or the vertex array.
     * @param {any} geometry Shared source geometry.
     * @param {boolean} multiple Whether the mesh draws individual groups.
     * @returns {Map<number, { bounds: any, ranges: object[] }>}
     */
    #localParts(geometry, multiple) {
        const cached = this.#parts.get(geometry)
        if (cached?.multiple === multiple) return cached.parts
        const THREE = this.#three
        const parts = new Map()
        const position = geometry.attributes.position
        const index = geometry.index
        const length = index?.count ?? position.count
        const point = new THREE.Vector3()
        if (!multiple) {
            if (!geometry.boundingBox) geometry.computeBoundingBox()
            parts.set(0, {
                bounds: geometry.boundingBox,
                ranges: [{ start: 0, end: length }]
            })
        } else {
            for (const { materialIndex, start, count } of geometry.groups) {
                const part = parts.get(materialIndex) || {
                    bounds: new THREE.Box3(),
                    ranges: []
                }
                const end = Math.min(start + count, length)
                part.ranges.push({ start, end })
                for (let i = start; i < end; i++) {
                    point.fromBufferAttribute(
                        position,
                        index ? index.getX(i) : i
                    )
                    part.bounds.expandByPoint(point)
                }
                parts.set(materialIndex, part)
            }
        }
        this.#parts.set(geometry, { multiple, parts })
        return parts
    }

    /**
     * A row of leads can share a material and span the entire package.
     * Compare the projected area of its feet with the lands. Weighting by
     * area avoids giving small bevel triangles more votes than a wide base.
     * @param {any} mesh Source mesh.
     * @param {object} part Material ranges.
     * @param {any} transform Mesh to board transform.
     * @param {'top'|'bottom'|null} side Mounted face, or null for a shank below it.
     * @param {any} bounds Material bounds in centered board coordinates.
     * @param {PcbScene3dSolderJoints|null} joints Optional joint accumulator.
     * @param {boolean} separate Whether these contacts are separate from the case.
     * @param {Set<object>|null} omitted Pads of explicitly hidden contacts.
     * @returns {boolean|null} Null without low facets or pins in the footprint.
     */
    #landsOnPads(
        mesh,
        part,
        transform,
        side,
        bounds,
        joints,
        separate,
        omitted
    ) {
        const THREE = this.#three
        const box = new THREE.Box3()
        const points = [
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3()
        ]
        const plane = (side === 'bottom' ? -1 : 1) * this.#padSurface
        const { index, attributes } = mesh.geometry
        // Measure each end separately, halfway from the copper to the
        // board center. This also catches short tabs seated in a slot.
        const depth = this.#padSurface / 2
        const measured = joints || separate
        const above =
            measured && bounds.min.z < depth && bounds.max.z > this.#padSurface
        const below =
            measured &&
            bounds.max.z > -depth &&
            bounds.min.z < -this.#padSurface
        if (!side && !above && !below) return null
        const feet = new Map()
        const roofs = joints && side ? new Map() : null
        const sign = side === 'top' ? 1 : -1
        const orientation = sign * Math.sign(transform.determinant())
        const section =
            above || below ? [new THREE.Vector3(), new THREE.Vector3()] : null
        const bore = { crossing: 0, threaded: 0 }
        let total = 0
        let supported = 0
        for (const { start, end } of part.ranges) {
            for (let i = start; i + 2 < end; i += 3) {
                let onFace = true
                for (let corner = 0; corner < 3; corner++) {
                    const offset = i + corner
                    const point = points[corner]
                    point.fromBufferAttribute(
                        attributes.position,
                        index ? index.getX(offset) : offset
                    )
                    point.applyMatrix4(transform)
                    // Most triangles are well above the solder joint.
                    if (
                        Math.abs(point.z - plane) >
                        PcbScene3dModelContacts.#SEAT
                    ) {
                        onFace = false
                        if (!section && !roofs) break
                    }
                }
                if (
                    above &&
                    PcbScene3dModelContacts.#slice(points, section, depth)
                )
                    this.#throughPin(
                        section,
                        'top',
                        bounds.max.z,
                        box,
                        joints,
                        mesh,
                        bore
                    )
                if (
                    below &&
                    PcbScene3dModelContacts.#slice(points, section, -depth)
                )
                    this.#throughPin(
                        section,
                        'bottom',
                        -bounds.min.z,
                        box,
                        joints,
                        mesh,
                        bore
                    )
                if (!side || (!onFace && !roofs)) continue
                const [a, b, c] = points
                const projected =
                    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
                if (Math.abs(projected) < 1e-8) continue
                // Keep the upper faces of thin terminals as local height limits.
                // Tall parts can span many lands, so skip facets out of reach.
                if (
                    roofs &&
                    projected * orientation > 0 &&
                    Math.min(sign * a.z, sign * b.z, sign * c.z) <
                        this.#halfThickness + PcbScene3dSolderJoints.reach
                ) {
                    const land = this.#pads.match(
                        box.setFromPoints(points),
                        side
                    )
                    if (land && !land.drill) {
                        if (!roofs.has(land)) roofs.set(land, [])
                        roofs
                            .get(land)
                            .push(
                                points.map((p) => [
                                    p.x - land.x,
                                    p.y - land.y,
                                    sign * p.z - land.z
                                ])
                            )
                    }
                }
                if (!onFace) continue
                const area = Math.abs(projected)
                total += area
                const land = this.#pads.match(box.setFromPoints(points), side)
                if (!land) continue
                supported += area
                if (!land.drill)
                    PcbScene3dSolderJoints.include(feet, land, points)
            }
        }
        // Pins of one material often form a single wide part. They are metal
        // when the part crosses the board inside plated holes only.
        const threaded =
            separate &&
            bore.threaded > 0 &&
            bore.threaded >= bore.crossing * 0.7
        if (!total) return threaded || null
        const plated = supported >= total * 0.7
        let contact = false
        let terminal = false
        for (const [land, foot] of feet) {
            if (PcbScene3dSolderJoints.fits(land, foot)) {
                contact = true
                if (separate && plated) omitted?.add(land.pad)
            }
            const top = side === 'bottom' ? -bounds.min.z : bounds.max.z
            if (
                joints?.addFoot(
                    land,
                    foot,
                    top - land.z,
                    roofs.get(land),
                    separate && plated
                )
            )
                terminal = true
        }
        return threaded || terminal || (plated && (!feet.size || contact))
    }

    /**
     * Intersect a triangle with a horizontal plane, reusing two points.
     * @param {any[]} points Triangle in board coordinates.
     * @param {any[]} section Output endpoints.
     * @param {number} z Section height in mils.
     * @returns {boolean} Whether a section was found.
     */
    static #slice(points, section, z) {
        let n = 0
        for (let i = 0; i < 3; i++) {
            const a = points[i],
                b = points[(i + 1) % 3]
            if (a.z < z === b.z < z) continue
            section[n++].lerpVectors(a, b, (z - a.z) / (b.z - a.z))
        }
        return n === 2
    }

    /**
     * Collect one segment only for the face where it was measured.
     * @param {any[]} section Intersection inside the barrel.
     * @param {'top' | 'bottom'} side Exposed face.
     * @param {number} height Outermost extent from the center plane.
     * @param {any} box Reusable search box.
     * @param {PcbScene3dSolderJoints|null} joints Optional joint accumulator.
     * @param {any} mesh Source of this section.
     * @param {{ crossing: number, threaded: number }} bore Length of all sections and of those inside plated holes.
     */
    #throughPin(section, side, height, box, joints, mesh, bore) {
        box.setFromPoints(section)
        const length = section[0].distanceTo(section[1])
        let inside = false
        for (const land of this.#pads.query(box, side)) {
            if (!land.drill) continue
            inside ||= PcbScene3dModelContacts.#inBore(land, section)
            if (joints && height > land.z)
                joints.addPin(land, section, height - land.z, mesh)
        }
        bore.crossing += length
        if (inside) bore.threaded += length
    }

    /**
     * Holes without copper hold locating pegs, which are part of the case.
     * @param {object} land Drilled land.
     * @param {any[]} section Intersection inside the barrel.
     * @returns {boolean} Whether a plated hole encloses the segment.
     */
    static #inBore({ pad, drill }, section) {
        if (pad.isPlated === false) return false
        const reach = Math.max(drill.diameter, drill.slotLength || 0) / 2
        return section.every(
            ({ x, y }) => Math.hypot(x - drill.x, y - drill.y) <= reach + 1
        )
    }

    /**
     * Phong has no metalness channel. Keep the original display attributes
     * when converting just the terminal to a physically based material.
     * @param {any} source Placement material.
     * @returns {any}
     */
    #plated(source) {
        const finish = PcbScene3dMaterialFinish.terminalProperties(
            PcbAssemblyColor.toDisplay(source.color.toArray())
        )
        if (source.isMeshStandardMaterial) return Object.assign(source, finish)
        const material = new this.#three.MeshStandardMaterial(finish)
        for (const key of [
            'name',
            'color',
            'map',
            'vertexColors',
            'side',
            'flatShading',
            'transparent',
            'opacity',
            'alphaMap',
            'alphaTest',
            'depthWrite',
            'depthTest',
            'visible',
            'emissive',
            'emissiveMap',
            'emissiveIntensity',
            'normalMap',
            'normalScale',
            'bumpMap',
            'bumpScale',
            'aoMap',
            'aoMapIntensity'
        ]) {
            material[key] = source[key]
        }
        return material
    }
}
