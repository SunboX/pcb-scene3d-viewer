import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dBodyColor } from './PcbScene3dBodyColor.mjs'
import { PcbScene3dComponentAdjustment } from './PcbScene3dComponentAdjustment.mjs'
import { PcbScene3dFootprintBodyBuilder } from './PcbScene3dFootprintBodyBuilder.mjs'
import { PcbScene3dMeasuredBodies } from './PcbScene3dMeasuredBodies.mjs'
import { PcbScene3dMountRig } from './PcbScene3dMountRig.mjs'

/**
 * Builds procedural fallback body render roots for PCB components.
 */
export class PcbScene3dFallbackBodyFactory {
    /**
     * Builds one procedural fallback body root.
     * @param {any} THREE Three.js namespace.
     * @param {{ designator?: string, positionMil: { x: number, y: number, z: number }, rotationDeg: number, mountSide: string, body: { family: string, sizeMil: { width: number, depth: number, height: number } }, measuredBody?: object }} sceneComponent Component scene entry.
     * @param {{ companionBase?: boolean, sceneDescription?: object }} [options] Rendering options. The scene tells in which sense its component rows turn.
     * @returns {{ rootGroup: any, adjustmentGroup: any }}
     */
    static build(THREE, sceneComponent, options = {}) {
        const component = PcbScene3dMeasuredBodies.drawn(sceneComponent)
        const family = component.body.family
        const material = new THREE.MeshStandardMaterial({
            color: PcbScene3dFallbackBodyFactory.#resolveColor(family, options),
            roughness: 0.72,
            metalness: family === 'chip' ? 0.12 : 0.08
        })
        const mesh = PcbScene3dFallbackBodyFactory.#buildMesh(
            THREE,
            component.body,
            material
        )
        const mountRig = PcbScene3dMountRig.create(THREE, {
            ...component,
            rotationDeg: PcbAssemblySceneFrame.componentRotationDeg(
                component,
                PcbAssemblySceneFrame.resolve(options.sceneDescription)
            )
        })
        const adjustmentGroup =
            PcbScene3dFallbackBodyFactory.#buildAdjustmentGroup(
                THREE,
                component
            )

        mountRig.rootGroup.userData.scene3dSelection = {
            designator: PcbScene3dComponentKey.of(component) || 'component',
            sourceType: 'component'
        }
        adjustmentGroup.add(mesh)
        mountRig.faceGroup.add(adjustmentGroup)

        return {
            rootGroup: mountRig.rootGroup,
            adjustmentGroup
        }
    }

    /**
     * Resolves the fallback body color.
     * @param {string} family Package family.
     * @param {{ companionBase?: boolean }} options Rendering options.
     * @returns {number}
     */
    static #resolveColor(family, options) {
        return options?.companionBase
            ? 0x808080
            : PcbScene3dBodyColor.resolve(family)
    }

    /**
     * Builds the body mesh for one package family.
     * @param {any} THREE Three.js namespace.
     * @param {{ family: string, sizeMil: { width: number, depth: number, height: number } }} body Body descriptor.
     * @param {any} material Mesh material.
     * @returns {any}
     */
    static #buildMesh(THREE, body, material) {
        const family = body.family
        const size = body.sizeMil
        const mainMesh = PcbScene3dFallbackBodyFactory.#buildMainMesh(
            THREE,
            family,
            size,
            material
        )
        const accessoryBoxes =
            PcbScene3dFootprintBodyBuilder.accessoryBoxes(body)

        if (!accessoryBoxes.length) {
            return mainMesh
        }

        const group = new THREE.Group()
        const leadMaterial = new THREE.MeshStandardMaterial({
            color: 0xb8b5aa,
            roughness: 0.48,
            metalness: 0.42
        })

        group.add(mainMesh)
        accessoryBoxes.forEach((box) => {
            const mesh = new THREE.Mesh(
                new THREE.BoxGeometry(box.width, box.depth, box.height),
                leadMaterial
            )
            mesh.position.set(box.x, box.y, box.z)
            group.add(mesh)
        })
        return group
    }

    /**
     * Builds the main package body mesh.
     * @param {any} THREE Three.js namespace.
     * @param {string} family Package family.
     * @param {{ width: number, depth: number, height: number }} size Body size.
     * @param {any} material Mesh material.
     * @returns {any}
     */
    static #buildMainMesh(THREE, family, size, material) {
        if (family === 'radial-capacitor' || family === 'test-point') {
            return new THREE.Mesh(
                new THREE.CylinderGeometry(
                    size.width / 2,
                    size.width / 2,
                    size.height,
                    28
                ),
                material
            )
        }

        return new THREE.Mesh(
            new THREE.BoxGeometry(size.width, size.depth, size.height),
            material
        )
    }

    /**
     * Builds the transform node used by live component adjustments.
     * @param {any} THREE Three.js namespace.
     * @param {{ designator?: string }} component Component scene entry.
     * @returns {any}
     */
    static #buildAdjustmentGroup(THREE, component) {
        const adjustmentGroup = new THREE.Group()
        adjustmentGroup.userData.scene3dAdjustmentTarget = true
        adjustmentGroup.userData.scene3dAdjustmentDesignator =
            PcbScene3dComponentKey.of(component) || 'component'
        adjustmentGroup.userData.scene3dAdjustmentBaseline =
            PcbScene3dComponentAdjustment.neutral()
        return adjustmentGroup
    }
}
