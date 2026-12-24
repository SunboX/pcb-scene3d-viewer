import { PcbScene3dOutlineTextAlignment } from './PcbScene3dOutlineTextAlignment.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dTextSheets } from './PcbScene3dTextSheets.mjs'

const COVERED = '#ffffff'
const UNCOVERED = '#000000'

/**
 * Builds browser-font-backed text planes for Altium TrueType labels.
 */
export class PcbScene3dTrueTypeTextFactory {
    static #CANVAS_SCALE = 2
    static #DEFAULT_FONT_FAMILY = 'Arial'
    static #DEFAULT_MATERIAL_COLOR = 0xf8f6ef
    static #LINE_HEIGHT_RATIO = 1.16
    static #DEFAULT_TRUETYPE_EM_SCALE = 0.895
    static #MIN_CANVAS_PADDING = 2
    static #TEXTURE_PADDING_RATIO = 0.14
    /**
     * Loads of embedded fonts that were started, by font.
     * @type {Map<string, Promise<void>>}
     */
    static #fontLoads = new Map()

    /**
     * Loads embedded Altium font payloads into the browser font set. Each font
     * loads once, and every caller waits until all of its fonts are there:
     * letters are painted only once.
     * @param {{ name?: string, style?: string, format?: string, mimeType?: string, payloadBase64?: string, metrics?: { weightClass?: number } }[]} embeddedFonts
     * @returns {Promise<void>}
     */
    static async prepareEmbeddedFonts(embeddedFonts) {
        if (
            typeof globalThis.FontFace !== 'function' ||
            !globalThis.document?.fonts?.add
        ) {
            return
        }

        const fonts = (
            Array.isArray(embeddedFonts) ? embeddedFonts : []
        ).filter((font) => font?.name && font?.payloadBase64)

        await Promise.all(
            fonts.map((font) => PcbScene3dTrueTypeTextFactory.#fontLoad(font))
        )
    }

    /**
     * Checks whether a normalized text primitive requests TrueType rendering.
     * @param {object} text
     * @returns {boolean}
     */
    static isTrueTypeText(text) {
        const fontTypeName = String(text?.fontTypeName || '').toUpperCase()

        return (
            text?.isTrueType === true ||
            Number(text?.fontType) === 1 ||
            fontTypeName.includes('TRUETYPE')
        )
    }

    /**
     * Resolves the size of the font em of one text.
     * @param {object} text
     * @returns {number} Size in mil.
     */
    static emSize(text) {
        return PcbScene3dTrueTypeTextFactory.#textHeight(text)
    }

    /**
     * Resolves the filled rectangle behind an inverted text. It starts on the
     * left above the anchor of the text, which lies on the first baseline.
     * @param {object} text
     * @param {{ width: number, height: number, ascent: number }} metrics Size of the written lines.
     * @returns {{ width: number, height: number, anchorX: number, anchorY: number }}
     */
    static invertedPlate(text, metrics) {
        const padding = PcbScene3dTrueTypeTextFactory.#resolveTexturePadding(
            text,
            PcbScene3dTrueTypeTextFactory.#textHeight(text),
            true
        )
        const { width, height, anchorX, anchorY } =
            PcbScene3dTrueTypeTextFactory.#resolveTextureLayout(
                text,
                metrics,
                padding,
                true
            )

        return { width, height, anchorX, anchorY }
    }

    /**
     * Builds one group containing texture-backed text meshes. Texts that can
     * share a picture share a mesh as well.
     * @param {any} THREE
     * @param {object[]} texts
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {{ materialColor?: number, mirrorY?: boolean, materialProperties?: { roughness?: number, metalness?: number } }} [options] `materialProperties` states the finish of letters that take part in the lighting.
     * @returns {any}
     */
    static buildGroup(THREE, texts, z, normalizeBoardPoint, options = {}) {
        const group = new THREE.Group()
        group.name = 'true-type-texts'
        const written = (Array.isArray(texts) ? texts : []).filter((text) =>
            PcbScene3dTrueTypeTextFactory.isTrueTypeText(text)
        )
        const context = written.length
            ? PcbScene3dTrueTypeTextFactory.#createCanvas()?.getContext?.('2d')
            : null
        if (
            !context ||
            !THREE?.CanvasTexture ||
            !THREE?.Mesh ||
            (!THREE?.MeshStandardMaterial && !THREE?.MeshBasicMaterial) ||
            !THREE?.PlaneGeometry
        ) {
            return group
        }

        const planes = written.map((text) =>
            PcbScene3dTrueTypeTextFactory.#buildPlane(
                THREE,
                context,
                text,
                z,
                normalizeBoardPoint,
                Boolean(options?.mirrorY)
            )
        )
        for (const sheet of PcbScene3dTextSheets.layOut(planes)) {
            group.add(
                PcbScene3dTrueTypeTextFactory.#buildSheetMesh(
                    THREE,
                    sheet,
                    options
                )
            )
        }

        return group
    }

    /**
     * Builds the plane of one text, and what paints its picture.
     * @param {any} THREE
     * @param {CanvasRenderingContext2D} context Context that measures letters.
     * @param {object} text
     * @param {number} z
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {boolean} mirrorY
     * @returns {import('./PcbScene3dTextSheets.mjs').PcbScene3dTextPlane}
     */
    static #buildPlane(THREE, context, text, z, normalizeBoardPoint, mirrorY) {
        const { layout, picture } = PcbScene3dTrueTypeTextFactory.#buildPicture(
            context,
            text
        )

        return {
            geometry: PcbScene3dTrueTypeTextFactory.#buildPlaneGeometry(
                THREE,
                layout.width,
                layout.height,
                layout.anchorX,
                layout.anchorY,
                text
            ),
            position: {
                ...PcbScene3dTrueTypeTextFactory.#normalizePoint(
                    normalizeBoardPoint,
                    Number(text?.x || 0),
                    Number(text?.y || 0),
                    mirrorY
                ),
                z
            },
            picture,
            // The filled edge of an inverted text is the edge of its picture.
            canShare: !text?.isInverted
        }
    }

    /**
     * Builds the mesh of all texts on a sheet.
     * @param {any} THREE
     * @param {import('./PcbScene3dTextSheets.mjs').PcbScene3dTextSheet} sheet
     * @param {{ materialColor?: number, mirrorY?: boolean, materialProperties?: object }} options
     * @returns {any}
     */
    static #buildSheetMesh(THREE, sheet, options) {
        const mirrorY = Boolean(options?.mirrorY)
        const [{ plane }] = sheet.places
        const isShared = sheet.places.length > 1
        const mesh = new THREE.Mesh(
            isShared
                ? PcbScene3dTextSheets.buildGeometry(THREE, sheet, 1)
                : plane.geometry,
            PcbScene3dTrueTypeTextFactory.#buildMaterial(
                THREE,
                PcbScene3dTrueTypeTextFactory.#buildTexture(THREE, sheet),
                PcbScene3dTrueTypeTextFactory.#resolveMaterialColor(
                    options?.materialColor
                ),
                options?.materialProperties
            )
        )

        mesh.name = 'true-type-text'
        mesh.userData = mesh.userData || {}
        mesh.userData.scene3dViewCompensation = true
        mesh.userData.scene3dViewCompensationAxes = {
            x: false,
            y: !mirrorY,
            z: false
        }
        if (!mirrorY) {
            mesh.userData.scene3dViewCompensationAxisSources = {
                y: 'board-mirror'
            }
        }
        if (!isShared) {
            const { x, y, z } = plane.position
            mesh.position.set(x, y, z)
            return mesh
        }
        // Translucent objects are drawn from back to front, judged by a single
        // point. Texts all over the board have none, but they lie below
        // everything that is mounted on it.
        mesh.renderOrder = -0.5
        if (!mirrorY) {
            // Each text turns over at its own place, not all of them together.
            mesh.userData.scene3dViewCompensationGeometries = {
                upright: mesh.geometry,
                turned: PcbScene3dTextSheets.buildGeometry(THREE, sheet, -1)
            }
        }

        return mesh
    }

    /**
     * Builds plane geometry anchored at the text insertion point. The plane is
     * turned itself and not its mesh, because the mesh is flipped for scenes
     * that count `y` down. A flip after the turn keeps the angle of the text,
     * a flip before it would reverse the angle.
     * @param {any} THREE
     * @param {number} width
     * @param {number} height
     * @param {number} anchorX
     * @param {number} anchorY
     * @param {object} text
     * @returns {any}
     */
    static #buildPlaneGeometry(THREE, width, height, anchorX, anchorY, text) {
        const geometry = new THREE.PlaneGeometry(width, height)

        geometry.translate?.(width / 2 - anchorX, anchorY - height / 2, 0)
        if (text?.mirrored) {
            geometry.scale?.(-1, 1, 1)
            PcbScene3dTrueTypeTextFactory.#reverseFaces(geometry)
        }
        geometry.rotateZ?.((Number(text?.rotation || 0) * Math.PI) / 180)

        return geometry
    }

    /**
     * Turns the faces of a mirrored plane back to the side of its normals, so
     * that light falls on the letters and not on their back.
     * @param {any} geometry
     * @returns {void}
     */
    static #reverseFaces(geometry) {
        const index = geometry.index?.array

        for (let face = 0; face + 2 < (index?.length || 0); face += 3) {
            const corner = index[face + 1]
            index[face + 1] = index[face + 2]
            index[face + 2] = corner
        }
    }

    /**
     * Resolves the board-space dimensions of one text, and the coverage
     * picture that belongs to it.
     * @param {CanvasRenderingContext2D} context Context that measures letters.
     * @param {object} text
     * @returns {{ layout: { width: number, height: number, baselineX: number, baselineY: number, anchorX: number, anchorY: number }, picture: { width: number, height: number, paint: (canvas: HTMLCanvasElement, x: number, y: number) => void } }}
     */
    static #buildPicture(context, text) {
        const knockout = Boolean(text?.isInverted)
        const scale = PcbScene3dTrueTypeTextFactory.#CANVAS_SCALE
        const lines = PcbScene3dTrueTypeTextFactory.#textLines(text)
        const fontSize = PcbScene3dTrueTypeTextFactory.#textHeight(text)
        const font = PcbScene3dTrueTypeTextFactory.#buildCanvasFont(
            text,
            fontSize
        )
        const metrics = PcbScene3dTrueTypeTextFactory.#measureLines(
            context,
            lines,
            font,
            fontSize
        )
        const padding = PcbScene3dTrueTypeTextFactory.#resolveTexturePadding(
            text,
            fontSize,
            knockout
        )
        const layout = PcbScene3dTrueTypeTextFactory.#resolveTextureLayout(
            text,
            metrics,
            padding,
            knockout
        )

        return {
            layout,
            picture: {
                width: Math.ceil(layout.width * scale),
                height: Math.ceil(layout.height * scale),
                paint: (canvas, x, y) =>
                    PcbScene3dTrueTypeTextFactory.#drawText(
                        canvas,
                        text,
                        lines,
                        font,
                        knockout,
                        metrics,
                        layout,
                        x,
                        y
                    )
            }
        }
    }

    /**
     * Builds the coverage texture of a sheet.
     * @param {any} THREE
     * @param {import('./PcbScene3dTextSheets.mjs').PcbScene3dTextSheet} sheet
     * @returns {any}
     */
    static #buildTexture(THREE, sheet) {
        const texture = new THREE.CanvasTexture(
            PcbScene3dTextSheets.paint(
                sheet,
                PcbScene3dTrueTypeTextFactory.#createCanvas()
            )
        )
        texture.needsUpdate = true

        return texture
    }

    /**
     * Creates a canvas when the runtime has a browser document.
     * @returns {HTMLCanvasElement | null}
     */
    static #createCanvas() {
        return globalThis.document?.createElement?.('canvas') || null
    }

    /**
     * Splits one text primitive into drawable lines.
     * @param {object} text
     * @returns {string[]}
     */
    static #textLines(text) {
        const value = String(text?.value ?? text?.text ?? '')
        const lines = value.split(/\r?\n/u)

        return lines.length ? lines : ['']
    }

    /**
     * Resolves the requested text height in mil.
     * @param {object} text
     * @returns {number}
     */
    static #textHeight(text) {
        const height = Math.max(
            Number(text?.sizeX) || Number(text?.height) || Number(text?.sizeY),
            1
        )

        return height * PcbScene3dTrueTypeTextFactory.#fontScale(text)
    }

    /**
     * Resolves the imported TrueType scale used for browser outline fonts.
     * @param {object} text
     * @returns {number}
     */
    static #fontScale(text) {
        if (Number.isFinite(Number(text?.trueTypeFontScale))) {
            return Math.max(Number(text.trueTypeFontScale), 0.01)
        }

        if (Number.isFinite(Number(text?.fontMetrics?.emScaleFromPcbHeight))) {
            return Math.max(Number(text.fontMetrics.emScaleFromPcbHeight), 0.01)
        }

        return PcbScene3dTrueTypeTextFactory.#DEFAULT_TRUETYPE_EM_SCALE
    }

    /**
     * Returns the only load of a font, which later callers share. Texts in a
     * font that cannot be loaded use another one.
     * @param {{ name?: string, style?: string, payloadBase64?: string, metrics?: { weightClass?: number } }} font
     * @returns {Promise<void>}
     */
    static #fontLoad(font) {
        const key = [
            PcbScene3dTrueTypeTextFactory.#cleanFontFamily(font?.name),
            PcbScene3dTrueTypeTextFactory.#fontStyleForFont(font),
            PcbScene3dTrueTypeTextFactory.#fontWeightForFont(font),
            String(font?.payloadBase64 || '').length
        ].join('\0')
        const loads = PcbScene3dTrueTypeTextFactory.#fontLoads

        if (!loads.has(key)) {
            loads.set(
                key,
                PcbScene3dTrueTypeTextFactory.#loadEmbeddedFont(font).catch(
                    () => {}
                )
            )
        }
        return loads.get(key)
    }

    /**
     * Loads one embedded font face and registers it with document.fonts.
     * @param {{ name?: string, style?: string, format?: string, mimeType?: string, payloadBase64?: string, metrics?: { weightClass?: number } }} font
     * @returns {Promise<void>}
     */
    static async #loadEmbeddedFont(font) {
        const face = new globalThis.FontFace(
            PcbScene3dTrueTypeTextFactory.#cleanFontFamily(font?.name),
            PcbScene3dTrueTypeTextFactory.#fontFaceSource(font),
            {
                style: PcbScene3dTrueTypeTextFactory.#fontStyleForFont(font),
                weight: String(
                    PcbScene3dTrueTypeTextFactory.#fontWeightForFont(font)
                )
            }
        )
        const loadedFace = await face.load()

        globalThis.document.fonts.add(loadedFace)
    }

    /**
     * Builds the CSS source string for one embedded font payload.
     * @param {{ format?: string, mimeType?: string, payloadBase64?: string }} font
     * @returns {string}
     */
    static #fontFaceSource(font) {
        return (
            'url(data:' +
            PcbScene3dTrueTypeTextFactory.#fontMimeType(font) +
            ';base64,' +
            PcbScene3dTrueTypeTextFactory.#sanitizeBase64(font?.payloadBase64) +
            ") format('" +
            PcbScene3dTrueTypeTextFactory.#fontFormat(font) +
            "')"
        )
    }

    /**
     * Resolves a CSS font-style value from embedded font metadata.
     * @param {{ style?: string }} font
     * @returns {'normal' | 'italic'}
     */
    static #fontStyleForFont(font) {
        return /italic|oblique/iu.test(String(font?.style || ''))
            ? 'italic'
            : 'normal'
    }

    /**
     * Resolves a CSS font-weight value from embedded font metadata.
     * @param {{ style?: string, metrics?: { weightClass?: number } }} font
     * @returns {number}
     */
    static #fontWeightForFont(font) {
        if (Number(font?.metrics?.weightClass) >= 100) {
            return Number(font.metrics.weightClass)
        }

        return /bold/iu.test(String(font?.style || '')) ? 700 : 400
    }

    /**
     * Resolves a browser font MIME type.
     * @param {{ mimeType?: string, format?: string }} font
     * @returns {string}
     */
    static #fontMimeType(font) {
        if (font?.mimeType) {
            return PcbScene3dTrueTypeTextFactory.#escapeCssUrlToken(
                font.mimeType
            )
        }

        return font?.format === 'opentype' ? 'font/otf' : 'font/ttf'
    }

    /**
     * Resolves a CSS font format label.
     * @param {{ format?: string }} font
     * @returns {'opentype' | 'truetype'}
     */
    static #fontFormat(font) {
        return font?.format === 'opentype' ? 'opentype' : 'truetype'
    }

    /**
     * Keeps a base64 font payload constrained to data-URI-safe characters.
     * @param {string | undefined} value
     * @returns {string}
     */
    static #sanitizeBase64(value) {
        return String(value || '').replace(/[^A-Za-z0-9+/=]/gu, '')
    }

    /**
     * Escapes a short CSS URL token.
     * @param {string | undefined} value
     * @returns {string}
     */
    static #escapeCssUrlToken(value) {
        return String(value || '').replace(/[^A-Za-z0-9./+-]/gu, '')
    }

    /**
     * Builds the CSS font string used for canvas rendering.
     * @param {object} text
     * @param {number} fontSize
     * @returns {string}
     */
    static #buildCanvasFont(text, fontSize) {
        const weight =
            text?.isBold || Number(text?.fontWeight) >= 600 ? '700' : '400'
        const style = text?.isItalic ? 'italic' : 'normal'
        const family = PcbScene3dTrueTypeTextFactory.#buildCanvasFontFamily(
            text?.fontFamily || text?.fontName
        )

        return `${style} ${weight} ${fontSize}px ${family}`
    }

    /**
     * Resolves transparent texture padding around one text run.
     * @param {object} text
     * @param {number} fontSize
     * @param {boolean} knockout
     * @returns {number}
     */
    static #resolveTexturePadding(text, fontSize, knockout) {
        const basePadding = Math.max(
            fontSize * PcbScene3dTrueTypeTextFactory.#TEXTURE_PADDING_RATIO,
            PcbScene3dTrueTypeTextFactory.#MIN_CANVAS_PADDING
        )

        if (!knockout) {
            return basePadding
        }

        const marginBorderWidth = Number(text?.marginBorderWidth)

        return Number.isFinite(marginBorderWidth) && marginBorderWidth >= 0
            ? marginBorderWidth
            : basePadding
    }

    /**
     * Builds a CSS family stack for one Altium TrueType font name.
     * @param {unknown} family
     * @returns {string}
     */
    static #buildCanvasFontFamily(family) {
        const cleaned = PcbScene3dTrueTypeTextFactory.#cleanFontFamily(family)
        const quoted = PcbScene3dTrueTypeTextFactory.#quoteFontFamily(cleaned)

        if (PcbScene3dTrueTypeTextFactory.#isMonospaceFamily(cleaned)) {
            return [
                quoted,
                '"Menlo"',
                '"Monaco"',
                '"Liberation Mono"',
                '"Courier New"',
                'monospace'
            ].join(', ')
        }

        if (PcbScene3dTrueTypeTextFactory.#isArialFamily(cleaned)) {
            return [
                quoted,
                '"Helvetica Neue"',
                'Helvetica',
                'Arial',
                'sans-serif'
            ].join(', ')
        }

        return [quoted, 'Arial', 'sans-serif'].join(', ')
    }

    /**
     * Removes Altium fixed-field padding from one font family name.
     * @param {unknown} family
     * @returns {string}
     */
    static #cleanFontFamily(family) {
        const raw = String(
            family || PcbScene3dTrueTypeTextFactory.#DEFAULT_FONT_FAMILY
        )
        const cleaned = raw.split('\0')[0]?.trim() || ''

        return cleaned || PcbScene3dTrueTypeTextFactory.#DEFAULT_FONT_FAMILY
    }

    /**
     * Quotes one CSS font family safely.
     * @param {string} family
     * @returns {string}
     */
    static #quoteFontFamily(family) {
        return `"${family.replace(/["\\]/gu, '\\$&')}"`
    }

    /**
     * Checks whether an imported family is Arial-like.
     * @param {unknown} family
     * @returns {boolean}
     */
    static #isArialFamily(family) {
        return /^arial(?:\b|$)/iu.test(
            PcbScene3dTrueTypeTextFactory.#cleanFontFamily(family)
        )
    }

    /**
     * Checks whether an imported family is a common PCB monospace font.
     * @param {unknown} family
     * @returns {boolean}
     */
    static #isMonospaceFamily(family) {
        return /^(consolas|courier|courier new|menlo|monaco|liberation mono)$/iu.test(
            PcbScene3dTrueTypeTextFactory.#cleanFontFamily(family)
        )
    }

    /**
     * Measures text lines with browser font metrics and stable fallbacks.
     * @param {CanvasRenderingContext2D} context
     * @param {string[]} lines
     * @param {string} font
     * @param {number} fontSize
     * @returns {{ width: number, lineWidths: number[], height: number, ascent: number, descent: number, lineHeight: number }}
     */
    static #measureLines(context, lines, font, fontSize) {
        context.font = font

        const measured = lines.map((line) => context.measureText(line || ' '))
        const ascent = PcbScene3dTrueTypeTextFactory.#resolveMeasuredExtent(
            measured,
            'actualBoundingBoxAscent',
            fontSize * 0.82
        )
        const descent = PcbScene3dTrueTypeTextFactory.#resolveMeasuredExtent(
            measured,
            'actualBoundingBoxDescent',
            fontSize * 0.18
        )
        const glyphHeight = Math.max(ascent + descent, 1)
        const lineHeight = Math.max(
            glyphHeight * PcbScene3dTrueTypeTextFactory.#LINE_HEIGHT_RATIO,
            glyphHeight
        )

        const lineWidths = measured.map((metric) => Number(metric.width))

        return {
            width: Math.max(...lineWidths),
            lineWidths,
            height: glyphHeight + lineHeight * (lines.length - 1),
            ascent,
            descent,
            lineHeight
        }
    }

    /** @param {TextMetrics[]} measured @param {'actualBoundingBoxAscent' | 'actualBoundingBoxDescent'} field @param {number} fallback @returns {number} */
    static #resolveMeasuredExtent(measured, field, fallback) {
        const values = measured
            .map((metric) => Number(metric?.[field]))
            .filter((value) => Number.isFinite(value) && value > 0)

        return values.length ? Math.max(...values) : fallback
    }

    /** @param {object} text @param {{ width: number, height: number, ascent: number }} metrics @param {number} padding @param {boolean} knockout @returns {{ width: number, height: number, baselineX: number, baselineY: number, anchorX: number, anchorY: number }} */
    static #resolveTextureLayout(text, metrics, padding, knockout) {
        const authoredRectangle =
            PcbScene3dTrueTypeTextFactory.#resolveAuthoredRectangle(
                text,
                knockout
            )
        const width =
            authoredRectangle?.width || Math.max(metrics.width, 1) + padding * 2
        const height =
            authoredRectangle?.height ||
            Math.max(metrics.height, 1) + padding * 2

        if (!authoredRectangle) {
            return {
                width,
                height,
                baselineX: padding,
                baselineY: padding + Number(metrics.ascent || 0),
                ...PcbScene3dOutlineTextAlignment.anchor(
                    text,
                    { width, height, margin: padding },
                    padding,
                    padding + Number(metrics.ascent || 0)
                )
            }
        }
        const baselineX = PcbScene3dTrueTypeTextFactory.#authoredBaselineX(
            text,
            metrics,
            authoredRectangle.width,
            padding
        )
        const baselineY = PcbScene3dTrueTypeTextFactory.#authoredBaselineY(
            text,
            metrics,
            authoredRectangle.height,
            padding
        )

        return {
            width,
            height,
            baselineX,
            baselineY,
            ...PcbScene3dOutlineTextAlignment.anchor(
                text,
                { width, height, margin: 0 },
                baselineX,
                baselineY
            )
        }
    }

    /**
     * Resolves authored inverted rectangle dimensions from source metadata.
     * @param {object} text
     * @param {boolean} knockout
     * @returns {{ width: number, height: number } | null}
     */
    static #resolveAuthoredRectangle(text, knockout) {
        const width = Number(text?.textboxRectWidth)
        const height = Number(text?.textboxRectHeight)

        if (
            !knockout ||
            !Boolean(text?.useInvertedRectangle) ||
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width <= 0 ||
            height <= 0
        ) {
            return null
        }

        return { width, height }
    }

    /**
     * Resolves horizontal baseline inside an authored rectangle.
     * @param {object} text
     * @param {{ width: number }} metrics
     * @param {number} width
     * @param {number} padding
     * @returns {number}
     */
    static #authoredBaselineX(text, metrics, width, padding) {
        const column = PcbScene3dTrueTypeTextFactory.#justificationColumn(text)
        const remainingWidth = Math.max(width - Number(metrics.width || 0), 0)

        if (column === 1) {
            return remainingWidth / 2
        }

        if (column === 2) {
            return remainingWidth
        }

        return Math.min(padding, remainingWidth)
    }

    /**
     * Resolves vertical baseline inside an authored rectangle.
     * @param {object} text
     * @param {{ height: number, ascent: number }} metrics
     * @param {number} height
     * @param {number} padding
     * @returns {number}
     */
    static #authoredBaselineY(text, metrics, height, padding) {
        const row = PcbScene3dTrueTypeTextFactory.#justificationRow(text)
        const remainingHeight = Math.max(
            height - Number(metrics.height || 0),
            0
        )

        if (row === 1) {
            return remainingHeight / 2 + Number(metrics.ascent || 0)
        }

        if (row === 2) {
            return remainingHeight + Number(metrics.ascent || 0)
        }

        return Math.min(padding, remainingHeight) + Number(metrics.ascent || 0)
    }

    /** @param {object} text @returns {0 | 1 | 2 | null} */
    static #justificationColumn(text) {
        const justification = Number(text?.textboxRectJustification)

        return Number.isInteger(justification) && justification > 0
            ? Math.max(0, Math.min(2, Math.floor((justification - 1) / 3)))
            : null
    }

    /** @param {object} text @returns {0 | 1 | 2 | null} */
    static #justificationRow(text) {
        const justification = Number(text?.textboxRectJustification)

        return Number.isInteger(justification) && justification > 0
            ? (justification - 1) % 3
            : null
    }

    /**
     * Draws the coverage of one text: white where its color is, black elsewhere.
     * The picture has neither the color nor transparent pixels, because those
     * are black and would darken the edges when the graphics card averages.
     * @param {HTMLCanvasElement} canvas
     * @param {object} text
     * @param {string[]} lines
     * @param {string} font
     * @param {boolean} knockout Whether the letters are cut out of a rectangle.
     * @param {{ width: number, lineWidths: number[], lineHeight: number }} metrics
     * @param {{ width: number, height: number, baselineX: number, baselineY: number }} layout
     * @param {number} x First column of the picture on the canvas.
     * @param {number} y First row of the picture on the canvas.
     * @returns {void}
     */
    static #drawText(
        canvas,
        text,
        lines,
        font,
        knockout,
        metrics,
        layout,
        x,
        y
    ) {
        const context = canvas.getContext('2d')
        const scale = PcbScene3dTrueTypeTextFactory.#CANVAS_SCALE
        const { width, height, baselineX, baselineY } = layout

        // Letters that reach beyond their picture must not touch the next one.
        context.setTransform?.(scale, 0, 0, scale, x, y)
        context.save?.()
        context.beginPath?.()
        context.rect?.(0, 0, width, height)
        context.clip?.()
        context.fillStyle = knockout ? COVERED : UNCOVERED
        context.fillRect?.(0, 0, width, height)
        context.font = font
        context.textAlign = 'left'
        context.textBaseline = 'alphabetic'

        context.fillStyle = knockout ? UNCOVERED : COVERED
        lines.forEach((line, index) => {
            context.fillText(
                line,
                baselineX +
                    PcbScene3dOutlineTextAlignment.indent(
                        text,
                        metrics.width,
                        metrics.lineWidths[index]
                    ),
                baselineY + metrics.lineHeight * index
            )
        })
        context.restore?.()
    }

    /**
     * Builds a transparent glossy material for one coverage texture.
     * @param {any} THREE
     * @param {any} texture
     * @param {number} color Color of the text.
     * @param {{ roughness?: number, metalness?: number }} [finish] Finish of a lit surface.
     * @returns {any}
     */
    static #buildMaterial(THREE, texture, color, finish) {
        const isLit = Boolean(finish && THREE.MeshStandardMaterial)
        const Material =
            (!isLit && THREE.MeshBasicMaterial) || THREE.MeshStandardMaterial
        const materialOptions = {
            color,
            alphaMap: texture,
            transparent: true,
            opacity: 0.96,
            alphaTest: 0.02,
            depthWrite: false,
            toneMapped: isLit,
            fog: isLit,
            side: THREE.DoubleSide,
            // Back and front of a flat plate never show at the same time, so
            // the renderer need not draw it once for each.
            forceSinglePass: true
        }

        if (Material === THREE.MeshStandardMaterial) {
            Object.assign(
                materialOptions,
                finish || PcbScene3dMaterialFinish.glossySilkscreenProperties()
            )
        }

        return new Material(materialOptions)
    }

    /**
     * Normalizes one board point and optionally mirrors it for underside use.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @param {number} x
     * @param {number} y
     * @param {boolean} mirrorY
     * @returns {{ x: number, y: number }}
     */
    static #normalizePoint(normalizeBoardPoint, x, y, mirrorY) {
        const point = normalizeBoardPoint(x, y)

        return {
            x: point.x,
            y: mirrorY ? -point.y : point.y
        }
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
            : PcbScene3dTrueTypeTextFactory.#DEFAULT_MATERIAL_COLOR
    }
}
