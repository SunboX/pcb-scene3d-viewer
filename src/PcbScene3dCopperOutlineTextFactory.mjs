import { PcbScene3dSurfaceStack } from './PcbScene3dSurfaceStack.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dCopperDetailFilter } from './PcbScene3dCopperDetailFilter.mjs'
import { PcbScene3dCopperTextFactory } from './PcbScene3dCopperTextFactory.mjs'
import { PcbScene3dDetailCoordinateNormalizer } from './PcbScene3dDetailCoordinateNormalizer.mjs'
import { PcbScene3dMaskCoveredCopperMaterial } from './PcbScene3dMaskCoveredCopperMaterial.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dTrueTypeTextFactory } from './PcbScene3dTrueTypeTextFactory.mjs'

const COPPER_COLOR = 0xd9a61d
const COPPER_FINISH = PcbScene3dMaterialFinish.exposedCopperProperties()

// Heights of stroke texts above the center of the copper layer.
const COVERED_OFFSET_MIL =
    PcbScene3dSurfaceStack.covered - PcbScene3dSurfaceStack.copperCenter
const EXPOSED_OFFSET_MIL =
    PcbScene3dSurfaceStack.copper - PcbScene3dSurfaceStack.copperCenter

/**
 * Builds copper texts in outline fonts for the 3D scene.
 *
 * Their letters come from the fonts of the browser. Workers build the other
 * copper but have no document to write with, so these texts are built apart.
 */
export class PcbScene3dCopperOutlineTextFactory {
    /**
     * Loads the fonts of the board and builds its texts.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @returns {Promise<any>} Group that is empty without such texts.
     */
    static async load(THREE, sceneDescription) {
        const detail = sceneDescription?.detail
        if (
            !(detail?.copperTexts || []).some((text) =>
                PcbScene3dTrueTypeTextFactory.isTrueTypeText(text)
            )
        ) {
            return new THREE.Group()
        }
        await PcbScene3dTrueTypeTextFactory.prepareEmbeddedFonts(
            detail.embeddedFonts || []
        )

        return PcbScene3dCopperOutlineTextFactory.buildGroup(
            THREE,
            sceneDescription
        )
    }

    /**
     * Builds the texts of both sides, exposed and covered by solder mask.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Scene description.
     * @returns {any}
     */
    static buildGroup(THREE, sceneDescription) {
        const group = new THREE.Group()
        const covered =
            PcbScene3dCopperDetailFilter.resolveCoveredByMask(sceneDescription)
        const exposed = PcbScene3dCopperDetailFilter.resolve(sceneDescription)
        const coating = PcbScene3dMaskCoveredCopperMaterial.textOptions(
            PcbScene3dBoardMaterialPalette.resolveSurfaceColor(
                sceneDescription?.board,
                {
                    hasBoardAssemblyModel: Boolean(
                        sceneDescription?.boardAssemblyModel
                    ),
                    sourceFormat: sceneDescription?.sourceFormat
                }
            )
        )
        // A pour in the color of the letters may share their plane. One in a
        // color of its own must not flicker through them.
        const rise = PcbScene3dBoardMaterialPalette.isRgb(
            sceneDescription?.board?.viewColors?.coveredFillColor
        )
            ? PcbScene3dSurfaceStack.routeRise
            : 0
        group.name = 'copper-outline-texts'
        ;['top', 'bottom'].forEach((side) => {
            const sideGroup = new THREE.Group()
            PcbScene3dCopperOutlineTextFactory.#append(
                THREE,
                sideGroup,
                sceneDescription,
                covered.copperTexts,
                side,
                COVERED_OFFSET_MIL + rise,
                coating.materialColor,
                coating.materialProperties
            )
            PcbScene3dCopperOutlineTextFactory.#append(
                THREE,
                sideGroup,
                sceneDescription,
                exposed?.copperTexts,
                side,
                EXPOSED_OFFSET_MIL,
                COPPER_COLOR,
                COPPER_FINISH
            )
            if (!sideGroup.children.length) return
            if (side === 'bottom') sideGroup.rotation.x = Math.PI
            group.add(sideGroup)
        })

        return group
    }

    /**
     * Appends the texts of one side that look the same.
     * @param {any} THREE Three.js namespace.
     * @param {any} group Group of the side.
     * @param {object} sceneDescription Scene description.
     * @param {object[] | undefined} texts Copper texts of both sides.
     * @param {'top' | 'bottom'} side Side to build.
     * @param {number} offset Height above the center of the copper layer.
     * @param {number} color Color of the letters.
     * @param {{ roughness: number, metalness: number }} finish Surface finish.
     * @returns {void}
     */
    static #append(
        THREE,
        group,
        sceneDescription,
        texts,
        side,
        offset,
        color,
        finish
    ) {
        const built = PcbScene3dTrueTypeTextFactory.buildGroup(
            THREE,
            (texts || []).filter((text) =>
                PcbScene3dCopperTextFactory.matchesSide(text, side)
            ),
            PcbScene3dCopperOutlineTextFactory.#copperZ(sceneDescription) +
                offset,
            PcbScene3dDetailCoordinateNormalizer.create(sceneDescription),
            {
                materialColor: color,
                materialProperties: finish,
                mirrorY: side === 'bottom'
            }
        )
        for (const mesh of [...built.children]) {
            mesh.name = 'copper-outline-text'
            // The letters are translucent at their edges. Silkscreen in outline
            // fonts is translucent too and lies above, so it comes later.
            mesh.renderOrder = -1
            group.add(mesh)
        }
    }

    /**
     * Resolves the center of the visible copper layer.
     * @param {object} sceneDescription Scene description.
     * @returns {number}
     */
    static #copperZ(sceneDescription) {
        return (
            Number(sceneDescription?.board?.thicknessMil || 0) / 2 +
            PcbScene3dSurfaceStack.copperCenter
        )
    }
}
