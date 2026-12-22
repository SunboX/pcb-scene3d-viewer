import { PcbScene3dStrokeFont } from './PcbScene3dStrokeFont.mjs'
import { PcbScene3dCutoutGeometryFilter } from './PcbScene3dCutoutGeometryFilter.mjs'
import { PcbScene3dStrokeGeometryBuilder } from './PcbScene3dStrokeGeometryBuilder.mjs'
import { PcbScene3dStrokeCutoutBuilder } from './PcbScene3dStrokeCutoutBuilder.mjs'
import { PcbScene3dTrueTypeTextFactory } from './PcbScene3dTrueTypeTextFactory.mjs'

/**
 * Builds copper text as widened stroke meshes for the 3D PCB scene.
 */
export class PcbScene3dCopperTextFactory {
    static #DEFAULT_MATERIAL_COLOR = 0xd9a61d
    static #TEXT_LINE_SPACING_RATIO = 1.61
    static #FIRST_LINE_HEIGHT_RATIO = 1.17
    static #STROKE_BASELINE_FUDGE_RATIO = 0.052

    /**
     * Builds exact round-capped stroke polygons for one copper text primitive.
     * @param {object} text Copper text primitive.
     * @param {{ glyphYUp?: boolean, alignmentStrokeWidth?: number }} [options] Text geometry options. `alignmentStrokeWidth` keeps paired text with different stroke widths on one source-authored anchor.
     * @returns {{ x: number, y: number }[][]}
     */
    static strokeCutouts(text, options = {}) {
        const width = PcbScene3dCopperTextFactory.#textStrokeWidth(text)
        return PcbScene3dCopperTextFactory.#textStrokes(
            text,
            Boolean(options?.glyphYUp),
            options?.alignmentStrokeWidth
        ).flatMap((stroke) => {
            const cutouts = []
            for (let index = 1; index < stroke.length; index += 1) {
                const cutout = PcbScene3dStrokeCutoutBuilder.build(
                    stroke[index - 1],
                    stroke[index],
                    width,
                    { minWidth: 1 }
                )
                if (cutout.length >= 3) cutouts.push(cutout)
            }
            return cutouts
        })
    }

    /**
     * Resolves the center lines and the width of the strokes of one text.
     * @param {object} text Text primitive.
     * @param {{ glyphYUp?: boolean }} [options] Text geometry options.
     * @returns {{ strokes: { x: number, y: number }[][], width: number }}
     */
    static strokeLines(text, options = {}) {
        return {
            strokes: PcbScene3dCopperTextFactory.#textStrokes(
                text,
                Boolean(options?.glyphYUp)
            ),
            width: PcbScene3dCopperTextFactory.#textStrokeWidth(text)
        }
    }

    /**
     * Selects the texts that a pen writes. Letters of outline fonts are built
     * by `PcbScene3dCopperOutlineTextFactory`.
     * @param {object[] | undefined} texts Copper text primitives.
     * @returns {object[]}
     */
    static strokeTexts(texts) {
        return (texts || []).filter(
            (text) => !PcbScene3dTrueTypeTextFactory.isTrueTypeText(text)
        )
    }

    /**
     * Places a point of an unturned text, which reads to the right and counts
     * `y` down, where the text puts it on the board.
     * @param {object} text Text primitive.
     * @param {{ x: number, y: number }} point Point of the unturned text.
     * @returns {{ x: number, y: number }}
     */
    static placePoint(text, point) {
        return PcbScene3dCopperTextFactory.#transformTextPoint(
            text,
            point,
            false
        )
    }

    /**
     * Builds one side-specific copper text group.
     * @param {any} THREE
     * @param {any[]} texts
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ side?: 'top' | 'bottom', mirrorY?: boolean, materialColor?: number, materialProperties?: { materialKind?: 'basic' | 'standard', roughness?: number, metalness?: number, transparent?: boolean, opacity?: number, toneMapped?: boolean, fog?: boolean }, filterSide?: boolean, glyphYUp?: boolean, drillCutouts?: { x: number, y: number }[][], preparedPolygonCache?: Map, preparedCutoutCache?: WeakMap }} [options]
     * @returns {any}
     */
    static buildGroup(THREE, texts, z, normalizeBoardPoint, options = {}) {
        const group = new THREE.Group()
        const positions = []
        const side = PcbScene3dCopperTextFactory.#normalizeSide(options?.side)
        const mirrorY = Boolean(options?.mirrorY)
        const glyphYUp = Boolean(options?.glyphYUp)
        const shouldFilterSide = options?.filterSide !== false
        group.name = 'copper-texts'
        ;(texts || [])
            .filter((text) =>
                shouldFilterSide
                    ? PcbScene3dCopperTextFactory.matchesSide(text, side)
                    : true
            )
            .forEach((text) => {
                PcbScene3dCopperTextFactory.#appendTextTriangles(
                    positions,
                    text,
                    z,
                    normalizeBoardPoint,
                    mirrorY,
                    glyphYUp
                )
            })

        if (!positions.length) {
            return group
        }

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        geometry.computeVertexNormals?.()
        const filteredGeometry =
            PcbScene3dCopperTextFactory.#filterDrillCutouts(
                THREE,
                geometry,
                options?.drillCutouts,
                options
            )

        if (
            !PcbScene3dCopperTextFactory.#hasGeometryPositions(filteredGeometry)
        ) {
            return group
        }

        const mesh = new THREE.Mesh(
            filteredGeometry,
            PcbScene3dCopperTextFactory.#buildMaterial(
                THREE,
                PcbScene3dCopperTextFactory.#resolveMaterialColor(
                    options?.materialColor
                ),
                options?.materialProperties
            )
        )
        mesh.name = 'copper-text'
        group.add(mesh)
        return group
    }

    /**
     * Removes text stroke triangles that overlap drill cutouts.
     * @param {any} THREE
     * @param {any} geometry
     * @param {{ x: number, y: number }[][] | undefined} drillCutouts
     * @param {{ preparedPolygonCache?: Map, preparedCutoutCache?: WeakMap }} options Build-scoped cutout caches.
     * @returns {any}
     */
    static #filterDrillCutouts(THREE, geometry, drillCutouts, options) {
        return Array.isArray(drillCutouts) && drillCutouts.length
            ? PcbScene3dCutoutGeometryFilter.filter(
                  THREE,
                  geometry,
                  drillCutouts,
                  {
                      preparedPolygonCache: options?.preparedPolygonCache,
                      preparedCutoutCache: options?.preparedCutoutCache
                  }
              )
            : geometry
    }

    /**
     * Returns true when a geometry still has triangle positions.
     * @param {any} geometry
     * @returns {boolean}
     */
    static #hasGeometryPositions(geometry) {
        const position =
            geometry?.getAttribute?.('position') ??
            geometry?.attributes?.get?.('position')

        return Boolean(position?.count || position?.array?.length)
    }

    /**
     * Appends all widened stroke segments for one text primitive.
     * @param {number[]} positions
     * @param {object} text
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @param {boolean} glyphYUp
     * @returns {void}
     */
    static #appendTextTriangles(
        positions,
        text,
        z,
        normalizeBoardPoint,
        mirrorY,
        glyphYUp
    ) {
        const width = PcbScene3dCopperTextFactory.#textStrokeWidth(text)

        PcbScene3dCopperTextFactory.#textStrokes(text, glyphYUp).forEach(
            (stroke) => {
                for (let index = 1; index < stroke.length; index += 1) {
                    const start = PcbScene3dCopperTextFactory.#normalizePoint(
                        normalizeBoardPoint,
                        stroke[index - 1],
                        mirrorY
                    )
                    const end = PcbScene3dCopperTextFactory.#normalizePoint(
                        normalizeBoardPoint,
                        stroke[index],
                        mirrorY
                    )

                    PcbScene3dCopperTextFactory.#appendTrackTriangles(
                        positions,
                        start,
                        end,
                        width,
                        z
                    )
                }
            }
        )
    }

    /**
     * Builds all KiCad stroke-font point lists for one text primitive.
     * @param {object} text
     * @param {boolean} glyphYUp
     * @param {number | undefined} alignmentStrokeWidth Stroke width used only for anchor adjustment.
     * @returns {{ x: number, y: number }[][]}
     */
    static #textStrokes(text, glyphYUp, alignmentStrokeWidth) {
        const lines = String(text?.value ?? text?.text ?? '').split('\n')
        const lineSpacing = PcbScene3dCopperTextFactory.#textLineSpacing(text)

        return lines.flatMap((line, index) =>
            PcbScene3dCopperTextFactory.#textLineStrokes(
                text,
                line,
                index,
                lines.length,
                lineSpacing,
                glyphYUp,
                alignmentStrokeWidth
            )
        )
    }

    /**
     * Builds transformed stroke point lists for one line.
     * @param {object} text
     * @param {string} line
     * @param {number} index
     * @param {number} lineCount
     * @param {number} lineSpacing
     * @param {boolean} glyphYUp
     * @param {number | undefined} alignmentStrokeWidth Stroke width used only for anchor adjustment.
     * @returns {{ x: number, y: number }[][]}
     */
    static #textLineStrokes(
        text,
        line,
        index,
        lineCount,
        lineSpacing,
        glyphYUp,
        alignmentStrokeWidth
    ) {
        const sizeX = PcbScene3dCopperTextFactory.#textWidth(text)
        const sizeY = PcbScene3dCopperTextFactory.#textHeight(text)
        const layout = PcbScene3dStrokeFont.layoutLine(line, {
            x: 0,
            y: 0,
            sizeX,
            sizeY
        })
        // A measured run starts at the insertion point and supplies its own
        // bearings. Other text uses the stroke font's advance and justification.
        const measured =
            lineCount === 1 &&
            Number.isFinite(text.strokeSpanMil) &&
            text.strokeSpanMil >= 0 &&
            text.hAlign === 'left'
        if (measured) {
            PcbScene3dCopperTextFactory.#fitStrokeSpan(
                layout.strokes,
                text.strokeSpanMil
            )
        }
        const x = measured
            ? Number(text.x || 0)
            : PcbScene3dCopperTextFactory.#textLineX(
                  text,
                  layout.width,
                  alignmentStrokeWidth
              )
        const y = PcbScene3dCopperTextFactory.#textLineY(
            text,
            index,
            lineCount,
            lineSpacing,
            alignmentStrokeWidth
        )

        return layout.strokes.map((stroke) =>
            stroke.map((point) =>
                PcbScene3dCopperTextFactory.#transformTextPoint(
                    text,
                    { x: point.x + x, y: point.y + y },
                    glyphYUp
                )
            )
        )
    }

    /**
     * Fits one glyph run's horizontal centerline extents about its left anchor.
     * layoutLine returns fresh point lists for each call.
     * @param {{x:number, y:number}[][]} strokes Local glyph strokes.
     * @param {number} span Authored distance between the outside centerlines.
     */
    static #fitStrokeSpan(strokes, span) {
        let left = Infinity
        let right = -Infinity
        for (const stroke of strokes) {
            for (const point of stroke) {
                left = Math.min(left, point.x)
                right = Math.max(right, point.x)
            }
        }
        const scale = right > left ? span / (right - left) : 0
        for (const stroke of strokes) {
            for (const point of stroke) {
                point.x = (point.x - left) * scale
            }
        }
    }

    /**
     * Resolves the baseline spacing of multiline text: the stated one, or the
     * one of KiCad.
     * @param {object} text
     * @returns {number}
     */
    static #textLineSpacing(text) {
        if (Number(text?.lineSpacing) > 0) return Number(text.lineSpacing)

        return (
            PcbScene3dCopperTextFactory.#textHeight(text) *
            PcbScene3dCopperTextFactory.#TEXT_LINE_SPACING_RATIO
        )
    }

    /**
     * Resolves vertical text size.
     * @param {object} text
     * @returns {number}
     */
    static #textHeight(text) {
        return PcbScene3dCopperTextFactory.#positiveTextSize(
            text?.sizeY,
            text?.sizeX,
            text?.height
        )
    }

    /**
     * Resolves horizontal text size.
     * @param {object} text
     * @returns {number}
     */
    static #textWidth(text) {
        return PcbScene3dCopperTextFactory.#positiveTextSize(
            text?.sizeX,
            text?.sizeY,
            text?.height
        )
    }

    /**
     * Resolves a positive text metric.
     * @param {number | undefined} primary
     * @param {number | undefined} secondary
     * @param {number | undefined} tertiary
     * @returns {number}
     */
    static #positiveTextSize(primary, secondary, tertiary) {
        return Math.max(
            Number(primary) ||
                Number(secondary) ||
                Number(tertiary) ||
                39.37007874,
            0.001
        )
    }

    /**
     * Resolves line origin from KiCad horizontal justification.
     * @param {object} text
     * @param {number} lineWidth
     * @param {number | undefined} alignmentStrokeWidth Stroke width used only for anchor adjustment.
     * @returns {number}
     */
    static #textLineX(text, lineWidth, alignmentStrokeWidth) {
        const fudge = PcbScene3dCopperTextFactory.#textStrokeHorizontalFudge(
            text,
            alignmentStrokeWidth
        )

        if (text?.hAlign === 'left') {
            return Number(text?.x || 0) + fudge
        }

        if (text?.hAlign === 'right') {
            return Number(text?.x || 0) - lineWidth - fudge
        }

        return Number(text?.x || 0) - lineWidth / 2
    }

    /**
     * Resolves one line baseline from KiCad vertical justification.
     * @param {object} text
     * @param {number} index
     * @param {number} lineCount
     * @param {number} lineSpacing
     * @param {number | undefined} alignmentStrokeWidth Stroke width used only for anchor adjustment.
     * @returns {number}
     */
    static #textLineY(
        text,
        index,
        lineCount,
        lineSpacing,
        alignmentStrokeWidth
    ) {
        if (text?.vAlign === 'baseline') {
            // The feet of the letters are one of the 21 units of a capital
            // letter below the baseline of the font.
            return (
                Number(text?.y || 0) -
                PcbScene3dCopperTextFactory.#textHeight(text) / 21 +
                lineSpacing * index
            )
        }

        const height = PcbScene3dCopperTextFactory.#textHeight(text)
        const blockHeight =
            height * PcbScene3dCopperTextFactory.#FIRST_LINE_HEIGHT_RATIO +
            lineSpacing * (lineCount - 1)
        let baseline =
            Number(text?.y || 0) +
            height -
            PcbScene3dCopperTextFactory.#textStrokeBaselineFudge(
                text,
                alignmentStrokeWidth
            )

        if (text?.vAlign === 'bottom') {
            baseline -= blockHeight
        } else if (text?.vAlign === 'center') {
            baseline -= blockHeight / 2
        }

        return baseline + lineSpacing * index
    }

    /**
     * Resolves KiCad text stroke width.
     * @param {object} text
     * @returns {number}
     */
    static #textStrokeWidth(text) {
        return Math.max(
            Number(text?.thickness) ||
                Number(text?.strokeWidth) ||
                4.7244094488,
            0.01
        )
    }

    /**
     * Resolves KiCad's small horizontal text adjustment.
     * @param {object} text
     * @param {number | undefined} alignmentStrokeWidth Stroke width used only for anchor adjustment.
     * @returns {number}
     */
    static #textStrokeHorizontalFudge(text, alignmentStrokeWidth) {
        return (
            PcbScene3dCopperTextFactory.#alignmentStrokeWidth(
                text,
                alignmentStrokeWidth
            ) / 1.52
        )
    }

    /**
     * Resolves KiCad's small baseline text adjustment.
     * @param {object} text
     * @param {number | undefined} alignmentStrokeWidth Stroke width used only for anchor adjustment.
     * @returns {number}
     */
    static #textStrokeBaselineFudge(text, alignmentStrokeWidth) {
        return (
            PcbScene3dCopperTextFactory.#alignmentStrokeWidth(
                text,
                alignmentStrokeWidth
            ) * PcbScene3dCopperTextFactory.#STROKE_BASELINE_FUDGE_RATIO
        )
    }

    /**
     * Resolves the stroke width used for source-anchor alignment adjustments.
     * @param {object} text Copper text primitive.
     * @param {number | undefined} alignmentStrokeWidth Optional paired-text reference width.
     * @returns {number}
     */
    static #alignmentStrokeWidth(text, alignmentStrokeWidth) {
        const candidate = Number(alignmentStrokeWidth)
        return Number.isFinite(candidate) && candidate > 0
            ? candidate
            : PcbScene3dCopperTextFactory.#textStrokeWidth(text)
    }

    /**
     * Rotates stroke points about their insertion anchor in the authored frame.
     * @param {object} text
     * @param {{ x: number, y: number }} point
     * @param {boolean} glyphYUp
     * @returns {{ x: number, y: number }}
     */
    static #transformTextPoint(text, point, glyphYUp) {
        // The font draws its glyphs for boards that count `y` down. The text of
        // a row that counts `y` up is turned over as a whole after its
        // rotation, so that it still turns counter-clockwise.
        const isYUpRow = text?.yAxis === 'up'
        const origin = {
            x: Number(text?.x || 0),
            y: Number(text?.y || 0)
        }
        const sourcePoint =
            glyphYUp && !isYUpRow
                ? PcbScene3dCopperTextFactory.#mirrorPointY(point, origin)
                : point

        const glyphPoint = text?.mirrored
            ? PcbScene3dCopperTextFactory.#mirrorPointX(sourcePoint, origin)
            : sourcePoint
        // A board-relative angle is independent of the glyph's handedness. Rows
        // that count `y` up always state their angles that way.
        const rotation = Number(text?.rotation || 0)
        const angle =
            text?.mirrored && !isYUpRow && text?.rotationFrame !== 'board'
                ? rotation
                : -rotation
        const textPoint = PcbScene3dCopperTextFactory.#rotatePoint(
            glyphPoint,
            origin,
            angle
        )
        return isYUpRow
            ? PcbScene3dCopperTextFactory.#mirrorPointY(textPoint, origin)
            : textPoint
    }

    /**
     * Mirrors one stroke-font point across the text anchor's local Y axis.
     * @param {{ x: number, y: number }} point
     * @param {{ x: number, y: number }} origin
     * @returns {{ x: number, y: number }}
     */
    static #mirrorPointX(point, origin) {
        return {
            x: origin.x - (Number(point?.x || 0) - origin.x),
            y: Number(point?.y || 0)
        }
    }

    /**
     * Mirrors one stroke-font point across the text anchor's local X axis.
     * @param {{ x: number, y: number }} point
     * @param {{ x: number, y: number }} origin
     * @returns {{ x: number, y: number }}
     */
    static #mirrorPointY(point, origin) {
        return {
            x: Number(point?.x || 0),
            y: origin.y - (Number(point?.y || 0) - origin.y)
        }
    }

    /**
     * Rotates one point around an origin.
     * @param {{ x: number, y: number }} point
     * @param {{ x: number, y: number }} origin
     * @param {number} angleDeg
     * @returns {{ x: number, y: number }}
     */
    static #rotatePoint(point, origin, angleDeg) {
        const angle = (Number(angleDeg || 0) * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const dx = Number(point?.x || 0) - origin.x
        const dy = Number(point?.y || 0) - origin.y

        return {
            x: origin.x + dx * cos - dy * sin,
            y: origin.y + dx * sin + dy * cos
        }
    }

    /**
     * Normalizes one board point and optionally mirrors it for underside use.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ x: number, y: number }} point
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }}
     */
    static #normalizePoint(normalizeBoardPoint, point, mirrorY) {
        const normalizedPoint = normalizeBoardPoint(point.x, point.y)

        return {
            x: normalizedPoint.x,
            y: mirrorY ? -normalizedPoint.y : normalizedPoint.y
        }
    }

    /**
     * Appends one widened stroke segment as two triangles.
     * @param {number[]} positions
     * @param {{ x: number, y: number }} start
     * @param {{ x: number, y: number }} end
     * @param {number} width
     * @param {number} z
     * @returns {void}
     */
    static #appendTrackTriangles(positions, start, end, width, z) {
        PcbScene3dStrokeGeometryBuilder.appendTrack(
            positions,
            start,
            end,
            width,
            z,
            { minWidth: 1 }
        )
    }

    /**
     * Builds the shared copper text material.
     * @param {any} THREE
     * @param {number} color
     * @param {{ materialKind?: 'basic' | 'standard', roughness?: number, metalness?: number, transparent?: boolean, opacity?: number, toneMapped?: boolean, fog?: boolean }} [materialProperties]
     * @returns {any}
     */
    static #buildMaterial(THREE, color, materialProperties = {}) {
        const materialKind = String(materialProperties?.materialKind || '')
        const Material =
            materialKind === 'basic' && THREE.MeshBasicMaterial
                ? THREE.MeshBasicMaterial
                : THREE.MeshStandardMaterial || THREE.MeshBasicMaterial
        const options = { ...materialProperties }
        delete options.materialKind

        if (Material === THREE.MeshBasicMaterial) {
            delete options.roughness
            delete options.metalness
        }

        return new Material({
            color,
            ...(Material === THREE.MeshStandardMaterial
                ? {
                      roughness: 0.38,
                      metalness: 0.55
                  }
                : {}),
            ...options,
            side: THREE.DoubleSide
        })
    }

    /**
     * Resolves a safe RGB material color.
     * @param {unknown} color
     * @returns {number}
     */
    static #resolveMaterialColor(color) {
        const numericColor = Number(color)

        return Number.isInteger(numericColor) &&
            numericColor >= 0 &&
            numericColor <= 0xffffff
            ? numericColor
            : PcbScene3dCopperTextFactory.#DEFAULT_MATERIAL_COLOR
    }

    /**
     * Normalizes a side option.
     * @param {string | undefined} side
     * @returns {'top' | 'bottom'}
     */
    static #normalizeSide(side) {
        return String(side || '').toLowerCase() === 'bottom' ? 'bottom' : 'top'
    }

    /**
     * Checks whether one text belongs to the requested copper side.
     * @param {object} text
     * @param {'top' | 'bottom'} side
     * @returns {boolean}
     */
    static matchesSide(text, side) {
        const layer = String(text?.layer || '').toUpperCase()
        const layerId = Number(text?.layerId ?? NaN)
        const textSide = String(text?.side || '').toLowerCase()

        if (layer) {
            return side === 'bottom' ? layer === 'B.CU' : layer === 'F.CU'
        }

        if (Number.isFinite(layerId)) {
            return side === 'bottom' ? layerId === 32 : layerId === 1
        }

        if (side === 'bottom') {
            return textSide === 'back' || textSide === 'bottom'
        }

        return textSide === 'front' || textSide === 'top'
    }
}
