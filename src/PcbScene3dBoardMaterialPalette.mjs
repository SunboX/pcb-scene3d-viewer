/**
 * @typedef {object} BoardColors
 * @property {number} [surfaceColor] Solder mask, packed sRGB.
 * @property {number} [edgeColor] Laminate core, packed sRGB.
 * @property {number} [coveredTrackColor] Masked routes, packed sRGB.
 * @property {number} [coveredFillColor] Masked pours, packed sRGB.
 * @property {number} [bottomCoveredTrackColor] Optional underside route override.
 * @property {number} [bottomCoveredFillColor] Optional underside pour override.
 * @property {boolean} [separateCoveredCopper] Prepare independent route and pour materials on both sides for later edits.
 */

/**
 * Resolves PCB substrate material colors for the 3D runtime.
 */
export class PcbScene3dBoardMaterialPalette {
    static #DEFAULT_SURFACE_COLOR = 0x2a5f27
    static #DEFAULT_EDGE_COLOR = 0xc9ca78
    static #BOARD_SURFACE_DARKEN_RATIO = 0.88

    /**
     * Applies optional display colors only to the runtime's board metadata.
     * @param {object} scene Prepared scene, shared with the archive exporter.
     * @param {BoardColors} [colors] Optional packed sRGB overrides.
     * @returns {object} Scene for rendering.
     */
    static forView(scene, colors) {
        if (!colors || !scene?.board) {
            return scene
        }

        const viewColors = {}
        for (const key of [
            'surfaceColor',
            'edgeColor',
            'coveredTrackColor',
            'coveredFillColor',
            'bottomCoveredTrackColor',
            'bottomCoveredFillColor'
        ]) {
            if (PcbScene3dBoardMaterialPalette.isRgb(colors[key])) {
                viewColors[key] = colors[key]
            }
        }
        if (typeof colors.separateCoveredCopper === 'boolean')
            viewColors.separateCoveredCopper = colors.separateCoveredCopper
        // Contours can carry their own authored colors, including explicit nulls.
        // Keep the view palette separate so those fields cannot mask it.
        return Object.keys(viewColors).length
            ? {
                  ...scene,
                  board: {
                      ...scene.board,
                      viewColors: { ...scene.board.viewColors, ...viewColors }
                  }
              }
            : scene
    }

    /**
     * Checks a packed RGB value, including black.
     * @param {unknown} color Candidate color.
     * @returns {boolean}
     */
    static isRgb(color) {
        return Number.isInteger(color) && color >= 0 && color <= 0xffffff
    }

    /**
     * Resolves the masked copper colors of one physical face.
     * @param {BoardColors} [colors] Optional packed sRGB overrides.
     * @param {boolean} [bottom] Whether this is the underside.
     * @returns {{ tracks?: number, fills?: number }}
     */
    static coveredCopper(colors = {}, bottom = false) {
        return {
            tracks:
                bottom && this.isRgb(colors.bottomCoveredTrackColor)
                    ? colors.bottomCoveredTrackColor
                    : colors.coveredTrackColor,
            fills:
                bottom && this.isRgb(colors.bottomCoveredFillColor)
                    ? colors.bottomCoveredFillColor
                    : colors.coveredFillColor
        }
    }

    /**
     * Recolors generated board materials in place. Use separateCoveredCopper
     * when building the view to allow independent route and pour changes.
     * @param {any} root Three.js scene or generated board group.
     * @param {BoardColors} colors Packed sRGB overrides.
     * @returns {void}
     */
    static paint(root, colors) {
        if (!root || !colors) return
        this.#paint(
            root,
            colors,
            this.coveredCopper(colors),
            this.coveredCopper(colors, true)
        )
    }

    /**
     * Skip imported parts whose mesh names come from model files. Keep the
     * original color objects because the edge shader also reads their values.
     * @param {any} node Scene node.
     * @param {BoardColors} colors Common mask and edge colors.
     * @param {object} top Copper colors on the top face.
     * @param {object} bottom Copper colors on the bottom face.
     */
    static #paint(node, colors, top, bottom) {
        const { userData, material, name } = node
        if (userData?.scene3dSelection || userData?.scene3dPlacementType) return
        const copper = userData?.scene3dCoveredCopper
        if (copper) {
            const color = (copper.bottom ? bottom : top)[copper.role]
            if (this.isRgb(color)) material.color.setHex(color)
        } else if (
            userData?.scene3dBoardFaceMaterial &&
            Array.isArray(material)
        ) {
            // Separate assembly mask caps leave the bare core in slot zero.
            const bare = Number.isInteger(userData.scene3dAssemblyMaskColor)
            const face = bare ? colors.edgeColor : colors.surfaceColor
            if (this.isRgb(face)) material[0].color.setHex(face)
            if (this.isRgb(colors.edgeColor)) {
                material[1].color.setHex(colors.edgeColor)
                // Preserve plating in slot two and shade the mask opening floor.
                material[3]?.color.setHex(colors.edgeColor).multiplyScalar(0.3)
            }
        } else if (
            material?.color &&
            this.isRgb(colors.surfaceColor) &&
            (name?.startsWith('board-solder-mask-') ||
                name === 'solder-mask-taper' ||
                name === 'drill-void-interior' ||
                name === 'mask-covered-via')
        ) {
            material.color.setHex(colors.surfaceColor)
        }
        for (const child of node.children)
            this.#paint(child, colors, top, bottom)
    }

    /**
     * Resolves the solder-mask face color for the generated board shell.
     * @param {{ surfaceColor?: number, viewColors?: BoardColors } | undefined} board Board metadata.
     * @param {{ hasBoardAssemblyModel?: boolean, sourceFormat?: string }} [options] Scene options.
     * @returns {number}
     */
    static resolveSurfaceColor(board, options = {}) {
        if (
            PcbScene3dBoardMaterialPalette.isRgb(
                board?.viewColors?.surfaceColor
            )
        ) {
            return board.viewColors.surfaceColor
        }
        if (
            options.hasBoardAssemblyModel &&
            !PcbScene3dBoardMaterialPalette.#shouldPreserveAuthoredSurfaceColor(
                options
            )
        ) {
            return PcbScene3dBoardMaterialPalette.#DEFAULT_SURFACE_COLOR
        }

        return Number.isInteger(board?.surfaceColor)
            ? board.surfaceColor
            : PcbScene3dBoardMaterialPalette.#DEFAULT_SURFACE_COLOR
    }

    /**
     * Resolves the darker display color for visible board solder-mask faces.
     * @param {{ surfaceColor?: number, viewColors?: BoardColors } | undefined} board Board metadata.
     * @param {{ hasBoardAssemblyModel?: boolean, sourceFormat?: string }} [options] Scene options.
     * @returns {number}
     */
    static resolveBoardSurfaceColor(board, options = {}) {
        return PcbScene3dBoardMaterialPalette.#darkenHexColor(
            PcbScene3dBoardMaterialPalette.resolveSurfaceColor(board, options),
            PcbScene3dBoardMaterialPalette.#BOARD_SURFACE_DARKEN_RATIO
        )
    }

    /**
     * Resolves the visible substrate-core color for board edge faces.
     * @param {{ edgeColor?: number, viewColors?: BoardColors } | null | undefined} board Board metadata.
     * @returns {number}
     */
    static resolveEdgeColor(board) {
        if (
            PcbScene3dBoardMaterialPalette.isRgb(board?.viewColors?.edgeColor)
        ) {
            return board.viewColors.edgeColor
        }
        return Number.isInteger(board?.edgeColor)
            ? board.edgeColor
            : PcbScene3dBoardMaterialPalette.#DEFAULT_EDGE_COLOR
    }

    /**
     * Returns true when the source format supplies display-stable board colors.
     * @param {{ sourceFormat?: string }} options Scene options.
     * @returns {boolean}
     */
    static #shouldPreserveAuthoredSurfaceColor(options) {
        const sourceFormat = String(options?.sourceFormat || '').toLowerCase()
        return sourceFormat === 'altium' || sourceFormat.startsWith('altium-')
    }

    /**
     * Resolves whether the generated board face should render.
     * @param {{ hasBoardAssemblyModel?: boolean }} [options] Scene options.
     * @returns {boolean}
     */
    static isGeneratedSurfaceVisible(options = {}) {
        return PcbScene3dBoardMaterialPalette.isGeneratedBodyVisible(options)
    }

    /**
     * Resolves whether the generated board body should render.
     * @param {{ hasBoardAssemblyModel?: boolean }} [options] Scene options.
     * @returns {boolean}
     */
    static isGeneratedBodyVisible(options = {}) {
        return true
    }

    /**
     * Darkens a packed RGB color while preserving its hue.
     * @param {number} color Packed RGB color.
     * @param {number} ratio Channel multiplier.
     * @returns {number}
     */
    static #darkenHexColor(color, ratio) {
        const multiplier = Math.min(Math.max(Number(ratio || 0), 0), 1)

        return [16, 8, 0].reduce((output, shift) => {
            const channel = Math.round(((color >> shift) & 255) * multiplier)
            return output | (channel << shift)
        }, 0)
    }
}
