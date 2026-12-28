/**
 * Centralizes PCB surface finish values for Three.js materials.
 */
export class PcbScene3dMaterialFinish {
    static #DIELECTRIC_METALNESS = 0
    static #DARK_LIMIT = 0.42
    static #PALE_GOLD_LIMIT = 0.66
    static #GLOSSY_SILKSCREEN_ROUGHNESS = 0.18
    static #SEMI_MATTE_SOLDER_MASK_ROUGHNESS = 0.56

    /**
     * Infer a finish from a model's display RGB without tinting its base color.
     * Use perceptual channels here. A small linear value can still look gray.
     * Unspecified CAD gray, white lettering and saturated plastics are poor
     * evidence of metal. Physical contacts are handled separately at placement.
     * @param {number[]} [display] sRGB channels in the range [0, 1].
     * @returns {{ roughness: number, metalness: number }}
     */
    static modelProperties(display) {
        if (!display) return this.bodyProperties()
        const high = Math.max(...display)
        const low = Math.min(...display)
        if (high < this.#DARK_LIMIT) return this.#plastic(true)

        const silver = high < 0.96 && high - low <= high * 0.14
        if (this.#gold(display)) return this.exposedCopperProperties()
        if (silver) return { roughness: 0.46, metalness: 0.76 }
        return this.bodyProperties()
    }

    /**
     * Test for a warm gold finish, excluding bright yellow and orange plastics.
     * @param {number[]} display sRGB channels in the range [0, 1].
     * @param {number} [paleness] Highest share of blue in red.
     * @returns {boolean}
     */
    static #gold([red, green, blue], paleness = 0.34) {
        return (
            red >= 0.65 &&
            green >= red * 0.65 &&
            green <= red * 0.91 &&
            blue <= red * paleness
        )
    }

    /**
     * Moulded plastic and the rougher black epoxy of package bodies.
     * @param {number} [rgb] Packed display color of a generated body.
     */
    static bodyProperties(rgb = 0xffffff) {
        const dark =
            Math.max((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255) <
            this.#DARK_LIMIT * 255
        return this.#plastic(dark)
    }

    /** Keep the soft reflection of a plastic surface independent of its color. */
    static #plastic(dark) {
        // Neutral tone mapping removes a dark offset before compressing
        // highlights. On black epoxy this would swallow the entire soft sheen.
        return {
            roughness: dark ? 0.81 : 0.74,
            metalness: 0,
            toneMapped: !dark
        }
    }

    /** Plated pads, exposed copper, and their lettering reflect the same light. */
    static exposedCopperProperties() {
        return { roughness: 0.35, metalness: 0.78 }
    }

    /**
     * Test for the gold finish that this class gave to a model material.
     * Reflectance maps and reflections of the source take precedence.
     * @param {any} material Material of a placed component.
     * @returns {boolean}
     */
    static isGilded(material) {
        const gold = this.exposedCopperProperties()
        return Boolean(
            material?.isMeshStandardMaterial &&
            material.roughness === gold.roughness &&
            material.metalness === gold.metalness &&
            !material.envMap &&
            !material.metalnessMap &&
            !material.roughnessMap
        )
    }

    /**
     * Smooth gold on contacts. It has no diffuse share and therefore needs
     * a reflection that is bright enough from every side.
     * @returns {{ roughness: number, metalness: number }}
     */
    static polishedGoldProperties() {
        return { roughness: 0.13, metalness: 1 }
    }

    /** Build the same exposed metal for traces, pads and plated holes. */
    static buildExposedCopper(THREE) {
        return new THREE.MeshStandardMaterial({
            color: 0xd9a61d,
            ...this.exposedCopperProperties(),
            side: THREE.DoubleSide,
            // A slope bias would pull buried side walls through the face.
            polygonOffset: true,
            polygonOffsetFactor: 0,
            polygonOffsetUnits: -2
        })
    }

    /** The same neutral alloy for all joints, independent of pad or model color. */
    static solderProperties() {
        return { color: 0xb4b4b4, roughness: 0.47, metalness: 0.75 }
    }

    /**
     * Tin or gold plating on package leads and model contacts. CAD libraries
     * often draw gold as pale as beige plastic. A confirmed contact is metal,
     * so its warm tone alone is enough here.
     * @param {number[]} [display] sRGB channels in the range [0, 1].
     * @returns {{ roughness: number, metalness: number }}
     */
    static terminalProperties(display) {
        if (display && this.#gold(display, this.#PALE_GOLD_LIMIT))
            return this.exposedCopperProperties()
        return { roughness: 0.56, metalness: 0.8, toneMapped: true }
    }

    /**
     * Builds glossy non-metal material properties for silkscreen ink.
     * @returns {{ roughness: number, metalness: number }}
     */
    static glossySilkscreenProperties() {
        return {
            roughness: PcbScene3dMaterialFinish.#GLOSSY_SILKSCREEN_ROUGHNESS,
            metalness: PcbScene3dMaterialFinish.#DIELECTRIC_METALNESS
        }
    }

    /** Satin, pigmented cured ink. Retain the supplied artwork color. */
    static printedInkProperties() {
        return {
            roughness: 0.63,
            metalness: 0,
            envMapIntensity: 0.52,
            toneMapped: true,
            fog: false
        }
    }

    /**
     * Builds semi-matte non-metal material properties for solder mask.
     * @returns {{ roughness: number, metalness: number }}
     */
    static semiMatteSolderMaskProperties() {
        return {
            roughness:
                PcbScene3dMaterialFinish.#SEMI_MATTE_SOLDER_MASK_ROUGHNESS,
            metalness: PcbScene3dMaterialFinish.#DIELECTRIC_METALNESS
        }
    }

    /**
     * Applies the semi-matte solder-mask finish to one material or list.
     * @param {any | any[]} material Material or material list.
     * @returns {void}
     */
    static applySemiMatteSolderMask(material) {
        const properties =
            PcbScene3dMaterialFinish.semiMatteSolderMaskProperties()

        ;(Array.isArray(material) ? material : [material])
            .filter(Boolean)
            .forEach((entry) => {
                entry.roughness = properties.roughness
                entry.metalness = properties.metalness
                entry.needsUpdate = true
            })
    }
}
