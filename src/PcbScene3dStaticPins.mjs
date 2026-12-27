import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbScene3dAabbIndex } from './PcbScene3dAabbIndex.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dSolderJoints } from './PcbScene3dSolderJoints.mjs'
import { PcbScene3dThroughHoleFillet } from './PcbScene3dThroughHoleFillet.mjs'

/** Finds the actual shanks of through leads in multipart static packages. */
export class PcbScene3dStaticPins {
    /**
     * A static pin is an individual prismatic body, so its section is constant
     * throughout the barrel. Use the same centered mount frame as the copper.
     * @param {any} THREE Three.js namespace.
     * @param {object[]} bodies Detached, populated static bodies of one owner.
     * @param {object[]} lands Exposed plated lands of that owner on both sides.
     * @param {PcbScene3dSolderJoints} joints Joint accumulator for the owner.
     */
    static collect(THREE, bodies, lands, joints) {
        if (!lands.length) return
        const index = new PcbScene3dAabbIndex(lands)
        const depth = lands[0].z / 2
        for (const { adjustmentGroup, placement } of bodies) {
            const mesh = adjustmentGroup.children[0]
            const material = mesh?.material
            if (
                !mesh?.visible ||
                !material?.isMeshStandardMaterial ||
                !material.visible ||
                material.transparent ||
                material.opacity < 1
            )
                continue

            mesh.updateWorldMatrix(true, false)
            const half = placement.geometry.heightMil / 2
            const middle = mesh.matrixWorld.elements[14]
            if (Math.abs(middle) - half >= depth) continue
            const points = this.#section(THREE, mesh, placement.geometry)
            if (points.length < 3) continue

            const { min, max } = new THREE.Box3().setFromPoints(points)
            const candidates = index.query({
                minX: min.x,
                maxX: max.x,
                minY: min.y,
                maxY: max.y
            })
            for (const land of candidates) {
                const z = land.side === 'bottom' ? -middle : middle
                const tip = half + z
                if (
                    !(tip > land.z) ||
                    !land.drill ||
                    land.pad.isPlated === false
                )
                    continue
                const foot = PcbScene3dSolderJoints.include(
                    new Map(),
                    land,
                    points
                )
                if (!PcbScene3dThroughHoleFillet.fits(land, foot)) continue

                for (const [i, point] of points.entries()) {
                    const next = points[(i + 1) % points.length]
                    joints.addPin(land, [point, next], tip - land.z, mesh)
                }
                this.#plate(material)
            }
        }
    }

    /**
     * Resolve straight-sided and round sections using the rendered cylinder's
     * own subdivision count. The mount rig carries the underside reflection.
     * @param {any} THREE Three.js namespace.
     * @param {any} mesh Opaque static mesh.
     * @param {object} geometry Authored solid in mils.
     * @returns {object[]} Ordered boundary in board coordinates.
     */
    static #section(THREE, mesh, geometry) {
        const { radiusMil, verticesMil } = geometry
        const kind = geometry.kind.toLowerCase()
        let loop
        if (kind === 'extruded-polygon') {
            loop = verticesMil
        } else if (kind === 'cylinder') {
            const count = mesh.geometry.parameters.radialSegments
            loop = Array.from({ length: count }, (_, i) => {
                const angle = (2 * Math.PI * i) / count
                return {
                    x: radiusMil * Math.sin(angle),
                    y: -radiusMil * Math.cos(angle)
                }
            })
        } else return []
        return loop.map(({ x, y }) =>
            new THREE.Vector3(x, y, 0).applyMatrix4(mesh.matrixWorld)
        )
    }

    /**
     * Only replace the factory's default body finish. A contact keeps its
     * authored color and any explicit material settings.
     * @param {any} material Material of one confirmed pin.
     */
    static #plate(material) {
        const defaults = PcbScene3dMaterialFinish.bodyProperties(
            material.color.getHex()
        )
        if (
            material.metalnessMap ||
            material.roughnessMap ||
            material.metalness !== defaults.metalness ||
            material.roughness !== defaults.roughness
        )
            return
        const display = PcbAssemblyColor.toDisplay(material.color.toArray())
        Object.assign(
            material,
            PcbScene3dMaterialFinish.terminalProperties(display)
        )
    }
}
