import { unzipSync } from 'fflate'

import { PcbAssemblyAffineMatrix } from './PcbAssemblyAffineMatrix.mjs'
import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'

const MIL_PER_UNIT = Object.freeze({
    micron: 1 / 25.4,
    millimeter: 1000 / 25.4,
    centimeter: 10000 / 25.4,
    inch: 1000,
    foot: 12000,
    meter: 1000000 / 25.4
})
const WRAP_MODES = Object.freeze({
    wrap: 'repeat',
    mirror: 'mirror',
    clamp: 'clamp',
    none: 'clamp'
})
const MODEL_RELATIONSHIP = /\/3dmanufacturing\/.*\/3dmodel$/iu
// Comments, CDATA sections and processing instructions match without a name.
const TAG_PATTERN =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([^\s/>!?]+)((?:[^>"'/]|"[^"]*"|'[^']*')*)(\/?)>/gu
const ATTRIBUTE_PATTERN = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu
const ENTITY_PATTERN = /&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/giu
const ENTITIES = Object.freeze({
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'"
})

/**
 * @typedef {object} ThreeMfReference
 * @property {string} objectId Id of the object.
 * @property {string} path Model part that holds the object, empty for the same part.
 * @property {readonly number[]} matrix Matrix of the object, row by row.
 */

/**
 * @typedef {object} ThreeMfTriangle
 * @property {number[]} corners Indexes of the three vertices.
 * @property {string} paletteId Id of the color list or of the list of places in a picture, empty for none.
 * @property {number[]} colorIndexes Index in that list for every corner.
 */

/**
 * @typedef {object} ThreeMfObject
 * @property {string} name Name of the object.
 * @property {number[][]} vertices Vertices in the unit of the file.
 * @property {ThreeMfTriangle[]} triangles Triangles of the mesh.
 * @property {ThreeMfReference[]} components Objects that this object consists of.
 */

/**
 * @typedef {object} ThreeMfTexture
 * @property {string} path Name of the picture in the package.
 * @property {'clamp' | 'mirror' | 'repeat'} wrapS What lies beside the picture.
 * @property {'clamp' | 'mirror' | 'repeat'} wrapT What lies above and below the picture.
 * @property {boolean} isPixelated Whether the pixels of the picture stay sharp.
 */

/**
 * @typedef {object} ThreeMfPart
 * @property {number} milPerUnit Length of one unit in mils.
 * @property {Map<string, ThreeMfObject>} objects Objects by id.
 * @property {Map<string, number[][]>} palettes Color lists by id, every color as linear RGBA from 0 to 1.
 * @property {Map<string, ThreeMfTexture>} textures Pictures by id.
 * @property {Map<string, { textureId: string, coordinates: number[][] }>} textureGroups Lists of places in a picture by id, with `v` from the lower edge up.
 * @property {ThreeMfReference[]} items Objects that the file shows.
 */

/**
 * Reads the model parts of a 3MF package. It works without a DOM, so that
 * exports run outside of browsers too.
 */
export class PcbAssemblyThreeMfReader {
    /**
     * Reads all model parts of a package and the pictures they use.
     * @param {Uint8Array} bytes Package bytes.
     * @returns {{ rootPath: string, parts: Map<string, ThreeMfPart>, pictures: Map<string, Uint8Array> }}
     */
    static read(bytes) {
        const { rootPath, files } = PcbAssemblyThreeMfReader.#open(bytes)
        const parts = new Map(
            [...files].map(([path, content]) => [
                path,
                PcbAssemblyThreeMfReader.#readPart(content)
            ])
        )
        const picturePaths = new Set(
            [...parts.values()].flatMap((part) =>
                [...part.textures.values()].map((texture) => texture.path)
            )
        )

        return {
            rootPath,
            parts,
            pictures: picturePaths.size
                ? PcbAssemblyThreeMfReader.#unpack(bytes, (path) =>
                      picturePaths.has(path)
                  )
                : new Map()
        }
    }

    /**
     * Reads the length of one unit of a package in mils. Files that cannot be
     * read count as millimeters, the default of the format.
     * @param {Uint8Array} bytes Package bytes.
     * @returns {number}
     */
    static milPerUnit(bytes) {
        try {
            const { rootPath, files } = PcbAssemblyThreeMfReader.#open(bytes)
            for (const tag of PcbAssemblyThreeMfReader.#tags(
                files.get(rootPath)
            )) {
                if (tag.name === 'model') {
                    return PcbAssemblyThreeMfReader.#milPerUnit(tag.attributes)
                }
            }
        } catch {
            // The loader of the model reports what is wrong with the file.
        }

        return MIL_PER_UNIT.millimeter
    }

    /**
     * Turns the name of a model part into the key of the part lists. Names of
     * parts do not depend on case.
     * @param {unknown} path Part name.
     * @returns {string}
     */
    static partKey(path) {
        return String(path || '')
            .replace(/^\/+/u, '')
            .toLowerCase()
    }

    /**
     * Unpacks the model parts and finds the one that the package starts with.
     * @param {Uint8Array} bytes Package bytes.
     * @returns {{ rootPath: string, files: Map<string, Uint8Array> }}
     */
    static #open(bytes) {
        const entries = PcbAssemblyThreeMfReader.#unpack(bytes, (path) =>
            /\.(?:model|rels)$/u.test(path)
        )
        const files = new Map(
            [...entries].filter(([path]) => path.endsWith('.model'))
        )
        const relationships = entries.get('_rels/.rels')
        const targets = relationships
            ? [...PcbAssemblyThreeMfReader.#tags(relationships)]
                  .filter(
                      ({ name, attributes }) =>
                          name === 'Relationship' &&
                          MODEL_RELATIONSHIP.test(attributes.get('Type') || '')
                  )
                  .map(({ attributes }) =>
                      PcbAssemblyThreeMfReader.partKey(attributes.get('Target'))
                  )
            : []
        const rootPath = [...targets, '3d/3dmodel.model', ...files.keys()].find(
            (path) => files.has(path)
        )
        if (!rootPath) {
            throw new Error('No model part was found in 3MF.')
        }

        return { rootPath, files }
    }

    /**
     * Unpacks some files of a package.
     * @param {Uint8Array} bytes Package bytes.
     * @param {(path: string) => boolean} isWanted Decides by the key of a file.
     * @returns {Map<string, Uint8Array>} Contents by key.
     */
    static #unpack(bytes, isWanted) {
        const files = unzipSync(bytes, {
            filter: ({ name }) =>
                isWanted(PcbAssemblyThreeMfReader.partKey(name))
        })

        return new Map(
            Object.entries(files).map(([name, content]) => [
                PcbAssemblyThreeMfReader.partKey(name),
                content
            ])
        )
    }

    /**
     * Reads one model part.
     * @param {Uint8Array} content XML bytes.
     * @returns {ThreeMfPart}
     */
    static #readPart(content) {
        const part = {
            milPerUnit: MIL_PER_UNIT.millimeter,
            objects: new Map(),
            palettes: new Map(),
            textures: new Map(),
            textureGroups: new Map(),
            items: []
        }
        let object = null
        let palette = null
        let textureGroup = null

        for (const { name, attributes } of PcbAssemblyThreeMfReader.#tags(
            content
        )) {
            switch (name) {
                case 'model':
                    part.milPerUnit =
                        PcbAssemblyThreeMfReader.#milPerUnit(attributes)
                    break
                case 'basematerials':
                case 'colorgroup':
                    palette = []
                    part.palettes.set(attributes.get('id') || '', palette)
                    break
                case 'base':
                    palette?.push(
                        PcbAssemblyThreeMfReader.#color(
                            attributes.get('displaycolor')
                        )
                    )
                    break
                case 'color':
                    palette?.push(
                        PcbAssemblyThreeMfReader.#color(attributes.get('color'))
                    )
                    break
                case 'texture2d':
                    part.textures.set(
                        attributes.get('id') || '',
                        PcbAssemblyThreeMfReader.#texture(attributes)
                    )
                    break
                case 'texture2dgroup':
                    textureGroup = {
                        textureId: attributes.get('texid') || '',
                        coordinates: []
                    }
                    part.textureGroups.set(
                        attributes.get('id') || '',
                        textureGroup
                    )
                    break
                case 'tex2coord':
                    textureGroup?.coordinates.push(
                        ['u', 'v'].map((axis) => Number(attributes.get(axis)))
                    )
                    break
                case 'object':
                    object = {
                        name: attributes.get('name') || '',
                        paletteId: attributes.get('pid') || '',
                        colorIndex: Number(attributes.get('pindex') || 0),
                        vertices: [],
                        triangles: [],
                        components: []
                    }
                    part.objects.set(attributes.get('id') || '', object)
                    break
                case 'vertex':
                    object?.vertices.push(
                        ['x', 'y', 'z'].map((axis) =>
                            Number(attributes.get(axis))
                        )
                    )
                    break
                case 'triangle':
                    object?.triangles.push(
                        PcbAssemblyThreeMfReader.#triangle(attributes, object)
                    )
                    break
                case 'component':
                    object?.components.push(
                        PcbAssemblyThreeMfReader.#reference(attributes)
                    )
                    break
                case 'item':
                    part.items.push(
                        PcbAssemblyThreeMfReader.#reference(attributes)
                    )
                    break
            }
        }

        return part
    }

    /**
     * Reads the description of one picture.
     * @param {Map<string, string>} attributes Attributes of the picture.
     * @returns {ThreeMfTexture}
     */
    static #texture(attributes) {
        const wrap = (name) => {
            const style = attributes.get(name) || ''
            return Object.hasOwn(WRAP_MODES, style)
                ? WRAP_MODES[style]
                : WRAP_MODES.wrap
        }

        return {
            path: PcbAssemblyThreeMfReader.partKey(attributes.get('path')),
            wrapS: wrap('tilestyleu'),
            wrapT: wrap('tilestylev'),
            isPixelated: attributes.get('filter') === 'nearest'
        }
    }

    /**
     * Reads one triangle. It takes the color of the object when it has none of
     * its own, and the color of its first corner for the other two.
     * @param {Map<string, string>} attributes Attributes of the triangle.
     * @param {{ paletteId: string, colorIndex: number }} object Object of the triangle.
     * @returns {ThreeMfTriangle}
     */
    static #triangle(attributes, object) {
        const first = Number(attributes.get('p1') ?? object.colorIndex)

        return {
            corners: ['v1', 'v2', 'v3'].map((name) =>
                Number(attributes.get(name))
            ),
            paletteId: attributes.get('pid') || object.paletteId,
            colorIndexes: [
                first,
                Number(attributes.get('p2') ?? first),
                Number(attributes.get('p3') ?? first)
            ]
        }
    }

    /**
     * Reads a reference to an object. The file writes matrices column by column.
     * @param {Map<string, string>} attributes Attributes of a component or item.
     * @returns {ThreeMfReference}
     */
    static #reference(attributes) {
        const values = (attributes.get('transform') || '')
            .trim()
            .split(/\s+/u)
            .map(Number)

        return {
            objectId: attributes.get('objectid') || '',
            path: PcbAssemblyThreeMfReader.partKey(attributes.get('path')),
            matrix:
                values.length === 12 && values.every(Number.isFinite)
                    ? [0, 1, 2].flatMap((row) =>
                          [0, 3, 6, 9].map((column) => values[column + row])
                      )
                    : PcbAssemblyAffineMatrix.IDENTITY
        }
    }

    /**
     * Resolves the unit of a model tag.
     * @param {Map<string, string>} attributes Attributes of the model tag.
     * @returns {number}
     */
    static #milPerUnit(attributes) {
        const unit = attributes.get('unit') || ''

        return Object.hasOwn(MIL_PER_UNIT, unit)
            ? MIL_PER_UNIT[unit]
            : MIL_PER_UNIT.millimeter
    }

    /**
     * Reads a color such as `#RRGGBB` or `#RRGGBBAA`.
     * @param {string | undefined} text Color text.
     * @returns {number[] | null}
     */
    static #color(text) {
        const digits = /^#([0-9a-f]{6})([0-9a-f]{2})?$/iu.exec(
            String(text || '').trim()
        )
        if (!digits) return null

        return PcbAssemblyColor.fromDisplay(
            (digits[1] + (digits[2] || 'ff'))
                .match(/../gu)
                .map((channel) => parseInt(channel, 16) / 255)
        )
    }

    /**
     * Lists the opening tags of an XML file, without namespace prefixes.
     * @param {Uint8Array} content XML bytes.
     * @returns {Generator<{ name: string, attributes: Map<string, string> }>}
     */
    static *#tags(content) {
        const text = new TextDecoder().decode(content)

        for (const [, end, name, attributes] of text.matchAll(TAG_PATTERN)) {
            if (!name || end) continue
            yield {
                name: PcbAssemblyThreeMfReader.#localName(name),
                attributes: PcbAssemblyThreeMfReader.#attributes(attributes)
            }
        }
    }

    /**
     * Reads the attributes of one tag.
     * @param {string} text Attribute text.
     * @returns {Map<string, string>}
     */
    static #attributes(text) {
        const attributes = new Map()

        for (const [, name, double, single] of text.matchAll(
            ATTRIBUTE_PATTERN
        )) {
            attributes.set(
                PcbAssemblyThreeMfReader.#localName(name),
                PcbAssemblyThreeMfReader.#decode(double ?? single)
            )
        }

        return attributes
    }

    /**
     * Drops the namespace prefix of a name.
     * @param {string} name Name.
     * @returns {string}
     */
    static #localName(name) {
        return name.slice(name.indexOf(':') + 1)
    }

    /**
     * Replaces the character references of an attribute value.
     * @param {string} value Attribute value.
     * @returns {string}
     */
    static #decode(value) {
        if (!value.includes('&')) return value

        return value.replace(ENTITY_PATTERN, (match, hex, decimal, name) => {
            if (name) return ENTITIES[name.toLowerCase()]
            const code = hex ? parseInt(hex, 16) : Number(decimal)
            return code <= 0x10ffff ? String.fromCodePoint(code) : match
        })
    }
}
