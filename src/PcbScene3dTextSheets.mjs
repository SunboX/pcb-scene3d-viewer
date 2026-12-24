/**
 * @typedef {object} PcbScene3dTextPlane
 * @property {any} geometry Flat plane that shows the picture of the text.
 * @property {{ x: number, y: number, z: number }} position Place of the plane.
 * @property {{ width: number, height: number, paint: (canvas: HTMLCanvasElement, x: number, y: number) => void }} picture Size of the picture in pixels, and what writes it onto a canvas.
 * @property {boolean} canShare Whether the picture may lie beside others.
 */

/**
 * @typedef {object} PcbScene3dTextSheet
 * @property {{ plane: PcbScene3dTextPlane, x: number, y: number }[]} places Texts with the first column and row of their picture.
 * @property {number} width Width in pixels.
 * @property {number} height Height in pixels.
 */

/**
 * Shows several texts from one picture. The graphics card needs a texture for
 * every picture, and a draw call for it in every frame.
 */
export class PcbScene3dTextSheets {
    /** Longest side of a sheet in pixels. Every graphics card can hold it. */
    static #MAX_SIZE = 2048

    /**
     * Pixels between two texts. Pictures are averaged for views from far away,
     * and the letters of one text must not show up beside the next one.
     */
    static #GAP = 8

    /**
     * The lower left corners of all texts lie on a grid of this number of
     * pixels. Views from far away show pictures of half, a quarter, an eighth,
     * and so on of the size, counted from there. So letters look the same in
     * them as in a picture of their own.
     */
    static #GRID = 16

    /**
     * Gives every text its place on a sheet, in rows of similar height. A text
     * that cannot share its picture gets a sheet that is as large as itself.
     * @param {PcbScene3dTextPlane[]} planes Texts that look the same.
     * @returns {PcbScene3dTextSheet[]}
     */
    static layOut(planes) {
        const maxSize = PcbScene3dTextSheets.#MAX_SIZE
        const shared = planes.filter(
            ({ canShare, picture }) =>
                canShare &&
                PcbScene3dTextSheets.#withGap(
                    Math.max(picture.width, picture.height)
                ) <= maxSize
        )
        // One text alone gains nothing from a larger picture.
        const together = new Set(shared.length > 1 ? shared : [])
        const sheets = planes
            .filter((plane) => !together.has(plane))
            .map((plane) => ({
                places: [{ plane, x: 0, y: 0 }],
                width: plane.picture.width,
                height: plane.picture.height
            }))
        const maxWidth = PcbScene3dTextSheets.#resolveMaxWidth(together)
        let sheet
        let x = 0
        let y = 0
        for (const plane of [...together].sort(
            (left, right) => right.picture.height - left.picture.height
        )) {
            const width = PcbScene3dTextSheets.#withGap(plane.picture.width)
            const height = PcbScene3dTextSheets.#withGap(plane.picture.height)
            if (x + width > maxWidth) {
                x = 0
                y = sheet.height
            }
            if (!sheet || y + height > maxSize) {
                sheet = { places: [], width: 0, height: 0 }
                sheets.push(sheet)
                x = 0
                y = 0
            }
            sheet.places.push({
                plane,
                x,
                y: y + height - plane.picture.height
            })
            sheet.width = Math.max(sheet.width, x + width)
            sheet.height = Math.max(sheet.height, y + height)
            x += width
        }
        return sheets
    }

    /**
     * Resolves how wide the rows of a sheet may get. Sheets are about as high
     * as they are wide.
     * @param {Iterable<PcbScene3dTextPlane>} planes Texts that share pictures.
     * @returns {number}
     */
    static #resolveMaxWidth(planes) {
        let area = 0
        let widest = 0
        for (const { picture } of planes) {
            const width = PcbScene3dTextSheets.#withGap(picture.width)
            area += width * PcbScene3dTextSheets.#withGap(picture.height)
            widest = Math.max(widest, width)
        }
        return Math.min(
            Math.max(Math.ceil(Math.sqrt(area)), widest),
            PcbScene3dTextSheets.#MAX_SIZE
        )
    }

    /**
     * Resolves the first place on the grid where another text may start.
     * @param {number} size Width or height of a picture in pixels.
     * @returns {number}
     */
    static #withGap(size) {
        const grid = PcbScene3dTextSheets.#GRID
        return Math.ceil((size + PcbScene3dTextSheets.#GAP) / grid) * grid
    }

    /**
     * Writes all texts of a sheet onto a canvas.
     * @param {PcbScene3dTextSheet} sheet Sheet.
     * @param {HTMLCanvasElement} canvas New canvas.
     * @returns {HTMLCanvasElement} The canvas.
     */
    static paint({ places, width, height }, canvas) {
        canvas.width = width
        canvas.height = height
        for (const { plane, x, y } of places) plane.picture.paint(canvas, x, y)
        return canvas
    }

    /**
     * Collects the corners of all texts on a sheet.
     * @param {any} THREE Three.js namespace.
     * @param {PcbScene3dTextSheet} sheet Sheet.
     * @param {1 | -1} direction -1 turns each text over at its own place.
     * @returns {any}
     */
    static buildGeometry(THREE, { places, width, height }, direction) {
        const positions = []
        const normals = []
        const uvs = []
        const indexes = []
        for (const { plane, x, y } of places) {
            const { position, normal, uv } = plane.geometry.attributes
            const { picture } = plane
            const start = positions.length / 3
            for (let corner = 0; corner < position.count; corner += 1) {
                positions.push(
                    plane.position.x + position.getX(corner),
                    plane.position.y + position.getY(corner) * direction,
                    plane.position.z + position.getZ(corner)
                )
                uvs.push(
                    (x + uv.getX(corner) * picture.width) / width,
                    // Pictures count from the top, textures from the bottom.
                    1 - (y + (1 - uv.getY(corner)) * picture.height) / height
                )
            }
            normals.push(...normal.array)
            const faces = Array.from(
                plane.geometry.index.array,
                (index) => start + index
            )
            // Light falls on the front, also when a text is turned over.
            indexes.push(...(direction < 0 ? faces.reverse() : faces))
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        geometry.setAttribute(
            'normal',
            new THREE.Float32BufferAttribute(normals, 3)
        )
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
        geometry.setIndex(indexes)
        return geometry
    }
}
