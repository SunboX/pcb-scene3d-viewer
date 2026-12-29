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
        if (Math.max(...display) < this.#DARK_LIMIT) return this.#plastic(true)
        if (this.#gold(display)) return this.exposedCopperProperties()
        if (this.#silver(display)) return this.#silverProperties()
        return this.bodyProperties()
    }

    /** Satin sheet metal on model bodies and shields. */
    static #silverProperties() {
        return { roughness: 0.46, metalness: 0.76 }
    }

    /** Whether a plain model surface has the inferred sheet metal finish. */
    static isSatinSilver(material) {
        return this.#has(material, this.#silverProperties())
    }

    /**
     * Test for the neutral gray of tin, nickel and steel, excluding white and
     * dark plastics.
     * @param {number[]} display sRGB channels in the range [0, 1].
     * @returns {boolean}
     */
    static #silver(display) {
        const high = Math.max(...display)
        return (
            high >= this.#DARK_LIMIT &&
            high < 0.96 &&
            high - Math.min(...display) <= high * 0.14
        )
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
        return this.#has(material, this.exposedCopperProperties())
    }

    /**
     * Test for the silver finish that this class gave to a tinned contact.
     * Reflectance maps and reflections of the source take precedence.
     * @param {any} material Material of a placed component.
     * @returns {boolean}
     */
    static isTinned(material) {
        return this.#has(material, this.#tinnedProperties())
    }

    /**
     * Test whether a material still has the finish that was inferred from its
     * color, so no other metal of the source is lost by replacing it.
     * @param {any} material Material of a placed component.
     * @param {number[]} display Its color as sRGB channels in the range [0, 1].
     * @returns {boolean}
     */
    static isInferred(material, display) {
        return this.#has(material, this.modelProperties(display))
    }

    /**
     * Compare the reflectance of a material without maps with a finish.
     * @param {any} material Material of a placed component.
     * @param {{ roughness: number, metalness: number }} finish Expected finish.
     * @returns {boolean}
     */
    static #has(material, { roughness, metalness }) {
        return Boolean(
            material?.isMeshStandardMaterial &&
            material.roughness === roughness &&
            material.metalness === metalness &&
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

    /**
     * Smooth silver on contacts. It reflects all colors alike, so the bright
     * bands of the panorama would clip to white and lose their gradient. A part
     * of their light keeps the tones of common CAD libraries below that.
     * @returns {{ roughness: number, metalness: number, envMapIntensity: number }}
     */
    static polishedTinProperties() {
        return { roughness: 0.13, metalness: 1, envMapIntensity: 0.6 }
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
     * so its warm tone alone is enough here. Silver tones get a finish of their
     * own. Dark and colored parts on a pad can be a housing and scatter more.
     * @param {number[]} [display] sRGB channels in the range [0, 1].
     * @returns {{ roughness: number, metalness: number }}
     */
    static terminalProperties(display) {
        if (display && this.#gold(display, this.#PALE_GOLD_LIMIT))
            return this.exposedCopperProperties()
        if (display && this.#silver(display)) return this.#tinnedProperties()
        return { roughness: 0.56, metalness: 0.8, toneMapped: true }
    }

    /** Tin scatters light more broadly than gold. */
    static #tinnedProperties() {
        return { roughness: 0.5, metalness: 0.8, toneMapped: true }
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
