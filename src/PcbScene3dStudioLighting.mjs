import { PcbScene3dLaminateFinish } from './PcbScene3dLaminateFinish.mjs'
import { PcbScene3dSurfaceGrain } from './PcbScene3dSurfaceGrain.mjs'

/** Local studio illumination for a Z-up PCB with two inspectable faces. */
export class PcbScene3dStudioLighting {
    #shadowMap
    #key
    #opposite
    #environment
    #pendingCasters = []
    static #radiance

    /**
     * Lights both sides equally. The environment is only reflected in the
     * materials, so the viewport background and its alpha stay independent.
     * @param {any} THREE Three.js namespace.
     * @param {any} scene Runtime scene.
     * @param {any} renderer Runtime renderer.
     * @param {{ widthMil: number, heightMil: number, thicknessMil?: number }} board Board dimensions.
     */
    constructor(THREE, scene, renderer, board) {
        const span = Math.max(
            1,
            Math.hypot(
                board.widthMil || 0,
                board.heightMil || 0,
                board.thicknessMil || 0
            )
        )
        renderer.toneMapping = THREE.NeutralToneMapping
        const extensions = renderer.extensions
        if (
            extensions?.has?.('EXT_color_buffer_float') ||
            extensions?.has?.('EXT_color_buffer_half_float')
        ) {
            this.#environment = PcbScene3dStudioLighting.#studioMap(THREE)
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
     * Samples strip lights in linear radiance. Three prefilters the small
     * panorama once, so each surface reflects it at its own roughness.
     * @param {any} THREE Three.js namespace.
     * @returns {any} Equirectangular reflection texture.
     */
    static #studioMap(THREE) {
        const width = 256
        const height = width / 2
        // Each renderer owns a disposable texture. Only its read-only pixels are shared.
        const pixels = (this.#radiance ??= this.#buildRadiance(
            THREE,
            width,
            height
        ))
        const map = new THREE.DataTexture(
            pixels,
            width,
            height,
            THREE.RGBAFormat,
            THREE.HalfFloatType
        )
        map.mapping = THREE.EquirectangularReflectionMapping
        map.magFilter = map.minFilter = THREE.LinearFilter
        map.needsUpdate = true
        return map
    }

    /**
     * Reflect the same neutral panels above and below the board. A wide panel
     * lights the package faces, narrow side strips pick up pins and bevels.
     * @param {any} THREE Three.js namespace.
     * @param {number} width Longitude samples.
     * @param {number} height Latitude samples.
     * @returns {Uint16Array} Half-float RGBA texels.
     */
    static #buildRadiance(THREE, width, height) {
        const pixels = new Uint16Array(width * height * 4)
        const one = THREE.DataUtils.toHalfFloat(1)
        let index = 0
        for (let row = 0; row < height; row++) {
            const latitude = Math.PI * ((row + 0.5) / height - 0.5)
            const y = Math.sin(latitude)
            const radius = Math.cos(latitude)
            for (let col = 0; col < width; col++) {
                const longitude = Math.PI * ((2 * (col + 0.5)) / width - 1)
                const x = radius * Math.cos(longitude)
                const z = Math.abs(radius * Math.sin(longitude))
                const panel = Math.exp(
                    -72 * (x + 0.9 * z) ** 2 - 4 * (y - 0.84 * z) ** 2
                )
                const rim = Math.exp(
                    -86 * (y + 0.65 * x) ** 2 - 5 * (z - 0.4 * x) ** 2
                )
                const side = Math.exp(
                    -116 * (x - 1.28 * y) ** 2 -
                        5 * (z - 0.8 * Math.abs(y)) ** 2
                )
                const level = THREE.DataUtils.toHalfFloat(
                    0.04 + 3.15 * panel + 6.1 * rim + 4.9 * side
                )
                pixels[index++] = level
                pixels[index++] = level
                pixels[index++] = level
                pixels[index++] = one
            }
        }
        return pixels
    }

    /**
     * Marks only physical surfaces, never outlines or selection markers.
     * Transparent layers cannot cast opaque silhouettes on the board.
     * @param {any} root Generated surface group or placed component.
     * @param {boolean} [component] Whether this is a component placement.
     * @returns {void}
     */
    register(root, component = false) {
        if (!this.#shadowMap) return
        if (component) this.invalidate()
        const casts =
            component &&
            root.userData?.scene3dPlacementType !== 'board-assembly'
        root.traverse?.((mesh) => {
            if (!mesh.isMesh) return
            mesh.receiveShadow = true
            if (mesh.userData?.scene3dBoardFaceMaterial)
                PcbScene3dLaminateFinish.apply(mesh)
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

    /** Releases the cached reflection and shadow targets before renderer teardown. */
    dispose() {
        this.#environment?.dispose()
        this.#key.shadow?.dispose()
    }
}
