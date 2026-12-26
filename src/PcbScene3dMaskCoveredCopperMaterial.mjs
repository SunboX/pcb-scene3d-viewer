import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'

/**
 * Builds materials for copper that is visible through solder mask.
 */
export class PcbScene3dMaskCoveredCopperMaterial {
    static #COPPER_COLOR = 0xd9a61d
    static #DEFAULT_SOLDER_MASK_COLOR = 0x2a5f27
    static #COPPER_BLEND = 0.04
    static #MASK_TINT_BLEND = 0.62
    static #GREEN_MASKED_COPPER_TINT = 0x1f7a34
    static #FULL_TINT_CHANNEL_GAP = 48

    /**
     * Builds a mask-covered copper material.
     * @param {any} THREE Three.js namespace.
     * @param {{ solderMaskColor?: number }} [options] Material options.
     * @returns {any}
     */
    static build(THREE, options = {}) {
        return new THREE.MeshStandardMaterial({
            color: PcbScene3dMaskCoveredCopperMaterial.resolveColor(
                options.solderMaskColor
            ),
            ...PcbScene3dMaterialFinish.semiMatteSolderMaskProperties(),
            side: THREE.DoubleSide
        })
    }

    /**
     * Resolves the material options of covered copper texts, which have the
     * color and the finish of all other covered copper.
     * @param {number | undefined} solderMaskColor Solder-mask color.
     * @returns {{ materialColor: number, materialProperties: { roughness: number, metalness: number } }}
     */
    static textOptions(solderMaskColor) {
        return {
            materialColor:
                PcbScene3dMaskCoveredCopperMaterial.resolveColor(
                    solderMaskColor
                ),
            materialProperties:
                PcbScene3dMaterialFinish.semiMatteSolderMaskProperties()
        }
    }

    /**
     * Resolves the blended mask-covered copper color.
     * @param {number | undefined} solderMaskColor Solder-mask color.
     * @returns {number}
     */
    static resolveColor(solderMaskColor) {
        const mask = this.#resolveHexColor(
            solderMaskColor,
            this.#DEFAULT_SOLDER_MASK_COLOR
        )
        const base = this.#blendHexColor(
            mask,
            this.#COPPER_COLOR,
            this.#COPPER_BLEND
        )
        // Measure the hue before blending in the warm copper. Near a tie,
        // favour a neutral value shift so grey stays grey and a one-step
        // change in cyan cannot flip the entire pour from green to blue.
        const channels = [(mask >> 16) & 255, (mask >> 8) & 255, mask & 255]
        const high = Math.max(...channels)
        const dominant = channels.indexOf(high)
        channels.splice(dominant, 1)
        const gap = high - Math.max(...channels)
        const tinted = this.#blendHexColor(
            base,
            this.#maskTint(base, dominant),
            this.#MASK_TINT_BLEND
        )
        return this.#blendHexColor(
            this.#blendHexColor(mask, 0x9c9c9c, 0.12),
            tinted,
            gap / this.#FULL_TINT_CHANNEL_GAP
        )
    }

    /**
     * Preserve the palette's dominant mask hue over the entire etched layer.
     * @param {number} color Base mask color over copper.
     * @param {number} dominant Strongest channel in the original mask.
     * @returns {number} Mask tint in packed RGB.
     */
    static #maskTint(color, dominant) {
        const channels = [(color >> 16) & 255, (color >> 8) & 255, color & 255]
        if (dominant === 1) return this.#GREEN_MASKED_COPPER_TINT
        return channels.reduce((rgb, channel, index) => {
            const value =
                index === dominant ? channel * 1.25 + 16 : channel * 0.84
            return (rgb << 8) | Math.min(255, Math.round(value))
        }, 0)
    }

    /**
     * Resolves a valid hex color.
     * @param {number | undefined} color Candidate color.
     * @param {number} fallback Fallback color.
     * @returns {number}
     */
    static #resolveHexColor(color, fallback) {
        return Number.isInteger(color) ? color : fallback
    }

    /**
     * Blends two integer RGB colors.
     * @param {number} baseColor Base color.
     * @param {number} overlayColor Overlay color.
     * @param {number} overlayRatio Overlay ratio from 0 to 1.
     * @returns {number}
     */
    static #blendHexColor(baseColor, overlayColor, overlayRatio) {
        const ratio = Math.min(Math.max(Number(overlayRatio || 0), 0), 1)
        const inverse = 1 - ratio

        return [16, 8, 0].reduce((output, shift) => {
            const channel = Math.round(
                ((baseColor >> shift) & 255) * inverse +
                    ((overlayColor >> shift) & 255) * ratio
            )
            return output | (channel << shift)
        }, 0)
    }
}
