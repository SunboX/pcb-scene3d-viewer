const DATA_URI = /^data:/iu
const GLTF_IMAGE_DATA_URI = /^data:image\/(?:png|jpeg)[;,]/iu

/**
 * Decides which picture lies on a face and where, for exported GLTF files.
 */
export class PcbAssemblyGltfTextureMapping {
    /**
     * Keeps the pictures of a mesh that a GLTF file may hold. GLTF 2.0 knows
     * PNG and JPEG only. Other programs refuse a file with an SVG picture, or
     * show the face black.
     * @param {{ texture?: { top?: string, bottom?: string } } | null | undefined} mesh Source mesh.
     * @returns {{ top: string, bottom: string }}
     */
    static pictures(mesh) {
        const usable = (uri) => {
            const text = String(uri || '')
            return DATA_URI.test(text) && !GLTF_IMAGE_DATA_URI.test(text)
                ? ''
                : text
        }

        return {
            top: usable(mesh?.texture?.top),
            bottom: usable(mesh?.texture?.bottom)
        }
    }

    /**
     * Returns the picture that a model brings along, when a GLTF file may hold
     * it and every vertex states its place in it.
     * @param {{ vertices?: number[][], picture?: { uri: string, coordinates: number[][] } } | null | undefined} mesh Source mesh.
     * @returns {({ uri: string, coordinates: number[][] } & import('./PcbAssemblyGltfTextures.mjs').TextureUse) | null}
     */
    static ownPicture(mesh) {
        const picture = mesh?.picture

        return GLTF_IMAGE_DATA_URI.test(String(picture?.uri || '')) &&
            Array.isArray(picture.coordinates) &&
            picture.coordinates.length === mesh?.vertices?.length
            ? picture
            : null
    }

    /**
     * Resolves which picture lies on a face.
     * @param {{ top: string, bottom: string }} pictures Usable pictures.
     * @param {number[]} normal Face normal in the axes of the mesh.
     * @returns {'top' | 'bottom' | 'solid'}
     */
    static faceKind(pictures, normal) {
        if (normal[2] > 0.5 && pictures.top) return 'top'
        if (normal[2] < -0.5 && pictures.bottom) return 'bottom'
        return 'solid'
    }

    /**
     * Resolves the area a picture covers: the one the mesh states, or the
     * extent of the mesh.
     * @param {{ vertices?: number[][], texture?: { bounds?: { minX?: number, minY?: number, maxX?: number, maxY?: number } } }} mesh Source mesh.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static bounds(mesh) {
        const stated = mesh?.texture?.bounds
        if (
            Number(stated?.maxX) > Number(stated?.minX) &&
            Number(stated?.maxY) > Number(stated?.minY)
        ) {
            return {
                minX: Number(stated.minX),
                maxX: Number(stated.maxX),
                minY: Number(stated.minY),
                maxY: Number(stated.maxY)
            }
        }

        const vertices = Array.isArray(mesh?.vertices) ? mesh.vertices : []
        return vertices.reduce(
            (bounds, vertex) => ({
                minX: Math.min(bounds.minX, Number(vertex?.[0] || 0)),
                maxX: Math.max(bounds.maxX, Number(vertex?.[0] || 0)),
                minY: Math.min(bounds.minY, Number(vertex?.[1] || 0)),
                maxY: Math.max(bounds.maxY, Number(vertex?.[1] || 0))
            }),
            {
                minX: Infinity,
                maxX: -Infinity,
                minY: Infinity,
                maxY: -Infinity
            }
        )
    }

    /**
     * Resolves the place of a vertex in a picture. The upper edge of the
     * picture is the north of the board.
     * @param {number[]} vertex Source vertex.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds Area of the picture.
     * @returns {number[]}
     */
    static coordinates(vertex, bounds) {
        const width = Math.max(bounds.maxX - bounds.minX, 0.001)
        const height = Math.max(bounds.maxY - bounds.minY, 0.001)
        return [
            (Number(vertex?.[0] || 0) - bounds.minX) / width,
            1 - (Number(vertex?.[1] || 0) - bounds.minY) / height
        ]
    }
}
