import { strToU8, zipSync } from 'fflate'

const CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'
const MATERIAL = 'http://schemas.microsoft.com/3dmanufacturing/material/2015/02'
const PRODUCTION =
    'http://schemas.microsoft.com/3dmanufacturing/production/2015/06'

/**
 * Writes made-up 3MF files.
 */
export class ThreeMfFixtures {
    /**
     * Writes the mesh of a wedge of three different edges. Its right angle stands
     * on the origin.
     * @param {string[]} [triangleFields] Further attributes of the four triangles.
     * @returns {string}
     */
    static wedgeMesh(triangleFields = []) {
        const points = [
            [0, 0, 0],
            [3, 0, 0],
            [0, 1, 0],
            [0, 0, 2]
        ]
        const faces = [
            [0, 2, 1],
            [0, 1, 3],
            [0, 3, 2],
            [1, 2, 3]
        ]

        return (
            '<mesh><vertices>' +
            points
                .map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`)
                .join('') +
            '</vertices><triangles>' +
            faces
                .map(
                    ([a, b, c], index) =>
                        `<triangle v1="${a}" v2="${b}" v3="${c}" ${triangleFields[index] || ''}/>`
                )
                .join('') +
            '</triangles></mesh>'
        )
    }

    /**
     * Writes one model part.
     * @param {string} resources Resources of the part.
     * @param {string} items Items that the file shows.
     * @param {string} [fields] Further attributes of the model.
     * @returns {string}
     */
    static part(resources, items, fields = 'unit="millimeter"') {
        return (
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            `<model ${fields} xmlns="${CORE}" xmlns:m="${MATERIAL}" xmlns:p="${PRODUCTION}">` +
            `<resources>${resources}</resources><build>${items}</build></model>`
        )
    }

    /**
     * Packs model parts into one file.
     * @param {string | Record<string, string | Uint8Array>} parts Text of the main part, or content of all parts by name.
     * @param {string} [root] Name of the part that the package starts with.
     * @returns {Uint8Array}
     */
    static pack(parts, root = '3D/3dmodel.model') {
        const files = typeof parts === 'string' ? { [root]: parts } : parts

        return zipSync(
            Object.fromEntries(
                Object.entries({
                    '_rels/.rels':
                        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                        `<Relationship Target="/${root}" Id="rel0" ` +
                        'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
                    ...files
                }).map(([name, content]) => [
                    name,
                    typeof content === 'string' ? strToU8(content) : content
                ])
            )
        )
    }

    /**
     * Packs one wedge.
     * @param {string} [fields] Further attributes of the model.
     * @returns {Uint8Array}
     */
    static wedge(fields) {
        return ThreeMfFixtures.pack(
            ThreeMfFixtures.part(
                `<object id="1" type="model">${ThreeMfFixtures.wedgeMesh()}</object>`,
                '<item objectid="1"/>',
                fields
            )
        )
    }
}
