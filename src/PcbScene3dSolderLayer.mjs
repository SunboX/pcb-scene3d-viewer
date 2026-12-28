import { PcbScene3dComponentAdjustment } from './PcbScene3dComponentAdjustment.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dContactPads } from './PcbScene3dContactPads.mjs'
import { PcbScene3dSolderJoints } from './PcbScene3dSolderJoints.mjs'
import { PcbScene3dSolderPopulation } from './PcbScene3dSolderPopulation.mjs'
import { PcbScene3dStaticPins } from './PcbScene3dStaticPins.mjs'
import { PcbScene3dStaticSolder } from './PcbScene3dStaticSolder.mjs'

/**
 * Draws solder in the board's copper layer. The joints follow the visibility
 * of their models but never move with them or contribute to component picking.
 */
export class PcbScene3dSolderLayer {
    #copper
    #entries = []
    #next = 0
    #enabled = true

    /** @param {any} copper Board group that owns and disposes the joint meshes. */
    constructor(copper) {
        this.#copper = copper
    }

    /**
     * Inspect static bodies while still in their authored board coordinates,
     * before parenting them under the view or restoring user adjustments.
     * @param {any} THREE Three.js namespace.
     * @param {object} scene Normalized scene.
     * @param {object[]} bodies Detached static render roots.
     * @param {Map} [fallbackRoots] Component roots for footprints without model geometry.
     */
    registerStatic(THREE, scene, bodies, fallbackRoots) {
        if (
            (!bodies.length && !fallbackRoots?.size) ||
            !scene.detail?.pads?.length ||
            !Array.isArray(scene.components) ||
            !(scene.board?.thicknessMil > 0)
        )
            return

        const pads = new PcbScene3dContactPads(scene)
        const solder = new PcbScene3dStaticSolder(pads)
        const owners = new Map()
        const indices = new Set()
        const ambiguous = new Set()
        for (const owner of scene.components) {
            const key = PcbScene3dComponentKey.of(owner)
            if (!key) continue
            const index = owner.componentIndex
            if (indices.has(index)) ambiguous.add(index)
            indices.add(index)
            owners.set(key, owners.has(key) ? null : owner)
        }
        // External placements get their joints when their model is ready.
        for (const placement of Array.isArray(scene.externalPlacements)
            ? scene.externalPlacements
            : [])
            owners.delete(PcbScene3dComponentKey.of(placement))
        const groups = new Map()
        for (const body of bodies) {
            const key = PcbScene3dComponentKey.of(body.placement)
            if (!groups.has(key)) groups.set(key, [])
            groups.get(key).push(body)
        }
        for (const [key, owner] of owners) {
            const index = owner?.componentIndex
            if (
                !Number.isInteger(index) ||
                index < 0 ||
                ambiguous.has(index) ||
                owner.externalModel ||
                PcbScene3dSolderPopulation.excluded(owner)
            )
                continue
            const group = groups.get(key)
            const side = String(
                owner.mountSide || group?.[0].placement.mountSide || 'top'
            ).toLowerCase()
            if (side !== 'top' && side !== 'bottom') continue
            const terminals = PcbScene3dSolderPopulation.terminals(
                pads.owned(index),
                side
            )
            const joints = new PcbScene3dSolderJoints(index)
            if (!group) {
                const roots = fallbackRoots?.get(key)
                if (roots?.size !== 1 || !terminals.length) continue
                const [root] = roots
                // Surface deposits are independent of the placeholder box.
                this.register(
                    [],
                    PcbScene3dComponentAdjustment.findTargets(root),
                    joints.build(THREE, terminals, side),
                    key
                )
                continue
            }
            const parts = group.filter(
                ({ placement }) =>
                    !PcbScene3dSolderPopulation.excluded(placement) &&
                    (placement.componentIndex == null ||
                        placement.componentIndex === index) &&
                    String(placement.mountSide || 'top').toLowerCase() === side
            )
            if (!parts.length) continue
            for (const body of parts) solder.collect(THREE, body, joints, index)
            PcbScene3dStaticPins.collect(
                THREE,
                parts,
                terminals.filter((land) => land.drill),
                joints
            )
            this.register(
                parts.map((body) => body.rootGroup),
                parts.map((body) => body.adjustmentGroup),
                joints.build(THREE, terminals, side)
            )
        }
    }

    /**
     * Registers the joints for the next visibility and adjustment check.
     * @param {any|any[]} root Placement or its constituent solids.
     * @param {any[]} targets Model-local adjustment groups.
     * @param {any} [mesh] Optional solder mesh in centered board coordinates.
     * @param {string} [key] Footprint without a model.
     */
    register(root, targets, mesh, key) {
        if (!mesh) return
        mesh.visible = false
        mesh.receiveShadow = true
        mesh.castShadow = false
        this.#copper.add(mesh)
        const roots = Array.isArray(root) ? root : [root]
        this.#entries.push({ roots, targets, mesh, key })
    }

    /** Recheck existing placements after a visibility or transform change. */
    invalidate() {
        this.#next = 0
    }

    /**
     * Evaluate the final visibility after the placement and variant rules.
     * During progressive loading only the new placements need a check.
     * @param {Set<string>} [hidden] Components explicitly hidden by the user.
     * @param {boolean} [modelsVisible] Show deposits on footprints without a model.
     * @param {boolean} [enabled] Show joints for visible, seated parts.
     */
    prepare(hidden, modelsVisible = true, enabled = true) {
        if (this.#enabled !== enabled) {
            this.#enabled = enabled
            this.invalidate()
        }
        for (; this.#next < this.#entries.length; this.#next++) {
            const { roots, targets, mesh, key } = this.#entries[this.#next]
            mesh.visible = Boolean(
                enabled &&
                (key
                    ? modelsVisible && !hidden?.has(key)
                    : roots.every(
                          (root) => root.parent?.visible && root.visible
                      )) &&
                targets.every(PcbScene3dSolderLayer.#atSeat)
            )
        }
    }

    /**
     * The adjustment group stores only the difference from the authored pose.
     * Resetting the placement restores its joints, even for rotated models.
     * @param {any} target Live adjustment group.
     * @returns {boolean} Whether the original solder still meets the leads.
     */
    static #atSeat({ position, scale, quaternion }) {
        const tolerance = 1e-8
        return (
            Math.abs(position.x) < tolerance &&
            Math.abs(position.y) < tolerance &&
            Math.abs(position.z) < tolerance &&
            Math.abs(scale.x - 1) < tolerance &&
            Math.abs(scale.y - 1) < tolerance &&
            Math.abs(scale.z - 1) < tolerance &&
            Math.abs(quaternion.x) < tolerance &&
            Math.abs(quaternion.y) < tolerance &&
            Math.abs(quaternion.z) < tolerance
        )
    }
}
