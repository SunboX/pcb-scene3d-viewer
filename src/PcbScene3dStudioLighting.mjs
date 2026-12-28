import { PcbScene3dLaminateFinish } from './PcbScene3dLaminateFinish.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dStudioPanorama } from './PcbScene3dStudioPanorama.mjs'
import { PcbScene3dSurfaceGrain } from './PcbScene3dSurfaceGrain.mjs'

/** Local studio illumination for a Z-up PCB with two inspectable faces. */
export class PcbScene3dStudioLighting {
    #shadowMap
    #key
    #opposite
    #environment
    #contactReflection
    #three
    #customPours
    #pendingCasters = []

    /**
     * Lights both sides equally. The environment is only reflected in the
     * materials, so the viewport background and its alpha stay independent.
     * @param {any} THREE Three.js namespace.
     * @param {any} scene Runtime scene.
     * @param {any} renderer Runtime renderer.
     * @param {{ widthMil: number, heightMil: number, thicknessMil?: number }} board Board dimensions.
     */
    constructor(THREE, scene, renderer, board) {
        this.#customPours =
            board.viewColors?.separateCoveredCopper === true ||
            Number.isInteger(board.viewColors?.coveredFillColor) ||
            Number.isInteger(board.viewColors?.bottomCoveredFillColor)
        const span = Math.max(
            1,
            Math.hypot(
                board.widthMil || 0,
                board.heightMil || 0,
                board.thicknessMil || 0
            )
        )
        this.#three = THREE
        renderer.toneMapping = THREE.NeutralToneMapping
        const extensions = renderer.extensions
        if (
            extensions?.has?.('EXT_color_buffer_float') ||
            extensions?.has?.('EXT_color_buffer_half_float')
        ) {
            this.#environment = PcbScene3dStudioPanorama.surfaces(THREE)
            scene.environment = this.#environment
        }

        const fill = new THREE.AmbientLight(
            0xffffff,
            this.#environment ? 0.16 : 1.15
        )
        this.#key = new THREE.DirectionalLight(0xffffff, 2.16)
        this.#opposite = new THREE.DirectionalLight(0xffffff, 2.16)
        this.#key.position.set(-0.23, 0.36, 1).multiplyScalar(span)
        this.#opposite.position.set(-0.23, 0.36, -1).multiplyScalar(span)
        scene.add(fill, this.#key, this.#opposite)

        this.#shadowMap = renderer.shadowMap
        if (!this.#shadowMap) return
        this.#shadowMap.type = THREE.PCFShadowMap
        this.#shadowMap.autoUpdate = false
        const shadow = this.#key.shadow
        // The projected half-diagonal also covers a mirrored outline.
        const half = span * 0.54
        Object.assign(shadow.camera, {
            left: -half,
            right: half,
            bottom: -half,
            top: half,
            near: span * 0.01,
            far: span * 2.3
        })
        shadow.camera.updateProjectionMatrix()
        shadow.mapSize.set(1536, 1536)
        shadow.radius = 2.4
        // Cap the offset in mils so that a small IC on a large board
        // does not appear to float above its shadow.
        shadow.bias = -Math.min(
            0.00022,
            2 / (shadow.camera.far - shadow.camera.near)
        )
        shadow.normalBias = Math.min(span * 0.00042, 2)
    }

    /**
     * Marks only physical surfaces, never outlines or selection markers.
     * Transparent layers cannot cast opaque silhouettes on the board.
     * @param {any} root Generated surface group or placed component.
     * @param {boolean} [component] Whether this is a component placement.
     * @returns {void}
     */
    register(root, component = false) {
        const casts =
            component &&
            root.userData?.scene3dPlacementType !== 'board-assembly'
        if (casts) this.#polish(root)
        if (!this.#shadowMap) return
        if (component) this.invalidate()
        root.traverse?.((mesh) => {
            if (!mesh.isMesh) return
            mesh.receiveShadow = true
            if (mesh.userData?.scene3dBoardFaceMaterial)
                PcbScene3dLaminateFinish.apply(mesh, root)
            if (!casts) return
            const materials = Array.isArray(mesh.material)
                ? mesh.material
                : [mesh.material]
            materials.forEach(PcbScene3dSurfaceGrain.apply)
            mesh.castShadow = materials.every(
                (material) =>
                    material &&
                    !material.transparent &&
                    material.opacity >= 1 &&
                    !(material.transmission > 0)
            )
            if (mesh.castShadow) this.#pendingCasters?.push(mesh)
        })
    }

    /** Attach a color-independent coverage field once the copper stage has arrived. */
    attachPours(groups, metal) {
        if (this.#customPours && this.#shadowMap)
            PcbScene3dLaminateFinish.attachPours(this.#three, groups, metal)
    }

    /**
     * Gives gold and silver contacts of a component their own reflection. Flat
     * sides of a pin mirror a small part of the studio, which is dark in most
     * directions. Without a reflection the finish keeps its diffuse share.
     * @param {any} root Placed component.
     * @returns {void}
     */
    #polish(root) {
        if (!this.#environment) return
        root.traverse?.((mesh) => {
            if (!mesh.isMesh) return
            for (const material of [mesh.material].flat()) {
                const gilded = PcbScene3dMaterialFinish.isGilded(material)
                if (!gilded && !PcbScene3dMaterialFinish.isTinned(material))
                    continue
                this.#contactReflection ??= PcbScene3dStudioPanorama.contacts(
                    this.#three
                )
                Object.assign(
                    material,
                    gilded
                        ? PcbScene3dMaterialFinish.polishedGoldProperties()
                        : PcbScene3dMaterialFinish.polishedTinProperties(),
                    { envMap: this.#contactReflection, needsUpdate: true }
                )
            }
        })
    }

    /**
     * Checks each ancestor because hidden fallback groups may contain thousands
     * of individually visible meshes.
     * @param {any} mesh Potential caster.
     * @returns {boolean} Whether this mesh can currently cast a shadow.
     */
    static #visible(mesh) {
        for (let node = mesh; node; node = node.parent) {
            if (!node.visible) return false
        }
        return true
    }

    /** Rebuilds the shadow only after geometry or visibility changes. */
    invalidate() {
        if (this.#shadowMap) this.#shadowMap.needsUpdate = true
    }

    /**
     * Reuse one depth map for both sides. Swapping the two identical lights
     * leaves the illumination fixed while orbiting across the board plane.
     * @param {any} camera Runtime camera.
     * @returns {void}
     */
    prepare(camera) {
        if (!this.#shadowMap) return
        if (this.#pendingCasters) {
            // Delay the GPU target until a visible part actually needs it.
            if (!this.#shadowMap.needsUpdate) return
            if (!this.#pendingCasters.some(PcbScene3dStudioLighting.#visible)) {
                this.#shadowMap.needsUpdate = false
                return
            }
            this.#pendingCasters = null
            this.#key.castShadow = true
            this.#shadowMap.enabled = true
        }
        if (camera.position.z * this.#key.position.z < 0) {
            this.#key.position.z *= -1
            this.#opposite.position.z *= -1
            this.invalidate()
        }
    }

    /** Releases the cached reflections and shadow targets before renderer teardown. */
    dispose() {
        this.#environment?.dispose()
        this.#contactReflection?.dispose()
        this.#key.shadow?.dispose()
    }
}
