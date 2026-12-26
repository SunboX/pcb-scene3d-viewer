import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dFlatNormals } from './PcbScene3dFlatNormals.mjs'
import { PcbScene3dGeometryZCompressor } from './PcbScene3dGeometryZCompressor.mjs'
import { PcbScene3dMaskCoveredCopperSurfaceFilter } from './PcbScene3dMaskCoveredCopperSurfaceFilter.mjs'
import { PcbScene3dSurfaceStack } from './PcbScene3dSurfaceStack.mjs'
import { PcbScene3dTriangleBuffer } from './PcbScene3dTriangleBuffer.mjs'

/**
 * Builds side-specific copper relief groups that sit below solder mask.
 */
export class PcbScene3dMaskCoveredCopperSideGroupBuilder {
    static #RENDER_ORDER = 10

    /**
     * Builds one side group from prepared mask-covered copper meshes.
     * @param {any} THREE Three.js namespace.
     * @param {{ trackMesh?: any | null, arcMesh?: any | null, fillMesh?: any | null, textMesh?: any | null, exposedMesh?: any | null, coveredTrackColor?: number, coveredFillColor?: number, rims?: object, z?: number, mirrorY?: boolean }} options
     * @returns {any}
     */
    static build(
        THREE,
        {
            trackMesh = null,
            arcMesh = null,
            fillMesh = null,
            textMesh = null,
            exposedMesh = null,
            coveredTrackColor,
            coveredFillColor,
            rims = {},
            z = 0,
            mirrorY = false
        } = {}
    ) {
        const group = new THREE.Group()

        // A shared coating and depth make overlapping copper indistinguishable
        // without polygon unions on every routing segment.
        const overrides = new Map()
        for (const [mesh, name, rim, color] of [
            [
                trackMesh,
                'mask-covered-copper-tracks',
                rims.trackMesh,
                coveredTrackColor
            ],
            [
                arcMesh,
                'mask-covered-copper-arcs',
                rims.arcMesh,
                coveredTrackColor
            ],
            [
                fillMesh,
                'mask-covered-copper-fills',
                rims.fillMesh,
                coveredFillColor
            ],
            [textMesh, 'mask-covered-copper-text', rims.textMesh]
        ]) {
            if (!mesh) continue
            // A view can request separate display colors without changing
            // the physical height or recoloring a shared source material.
            if (PcbScene3dBoardMaterialPalette.isRgb(color)) {
                if (!overrides.has(color)) {
                    const material = mesh.material.clone()
                    material.color.setHex(color)
                    overrides.set(color, material)
                }
                mesh.material = overrides.get(color)
            }
            this.#addCompressedMesh(THREE, group, mesh, name, z, {
                rim,
                keepSideWalls: mesh !== textMesh
            })
        }

        if (exposedMesh) group.add(exposedMesh)
        if (mirrorY && group.children.length) {
            group.rotation.x = Math.PI
        }

        return group
    }

    /**
     * Compresses one mesh into mask relief space before adding it to a group.
     * @param {any} THREE Three.js namespace.
     * @param {any} group Parent group.
     * @param {any} mesh Mesh to add.
     * @param {string} name Scene object name.
     * @param {number} z Source center Z.
     * @param {{ keepSideWalls: boolean, rim?: number[] }} options Surface geometry options.
     * @returns {void}
     */
    static #addCompressedMesh(THREE, group, mesh, name, z, options) {
        PcbScene3dGeometryZCompressor.compressMaskCoveredCopperMesh(mesh, z)
        if (options.keepSideWalls === true) {
            PcbScene3dMaskCoveredCopperSurfaceFilter.keepOuterRelief(mesh)
        } else {
            PcbScene3dMaskCoveredCopperSurfaceFilter.keepOuterSurface(mesh)
        }
        if (options.rim) this.#appendRim(THREE, mesh.geometry, z, options.rim)
        PcbScene3dFlatNormals.compute(THREE, mesh.geometry)
        if (options.keepSideWalls) this.#rollEdge(mesh.geometry, z)
        mesh.name = name
        mesh.renderOrder = this.#RENDER_ORDER
        group.add(mesh)
    }

    /**
     * Join the exposed metal to the mask without extending down through the
     * copper. Append to the covered mesh to share its material and draw call.
     * @param {any} THREE Three.js namespace.
     * @param {any} geometry Prepared covered copper with its final height.
     * @param {number} z Copper center.
     * @param {number[]} rim Directed edge segments.
     */
    static #appendRim(THREE, geometry, z, rim) {
        const base = z - PcbScene3dSurfaceStack.copperCenter
        const low = base + PcbScene3dSurfaceStack.copper
        const high = base + PcbScene3dSurfaceStack.covered
        const original = geometry.attributes.position.array
        const triangles = new PcbScene3dTriangleBuffer(
            original.length + (rim.length / 4) * 18
        )
        triangles.append(original)
        for (let i = 0; i < rim.length; i += 4) {
            const ax = rim[i],
                ay = rim[i + 1],
                bx = rim[i + 2],
                by = rim[i + 3]
            triangles.appendTriangle(ax, ay, low, bx, by, low, bx, by, high)
            triangles.appendTriangle(ax, ay, low, bx, by, high, ax, ay, high)
        }
        const Attribute = THREE.BufferAttribute || THREE.Float32BufferAttribute
        geometry.setAttribute('position', new Attribute(triangles.values, 3))
    }

    /**
     * Round the reflection on the shoulder of the coating. Its lower edge
     * remains nearly vertical and the broad top stays flat and smooth.
     */
    static #rollEdge(geometry, z) {
        const { position, normal } = geometry.attributes || {}
        if (!normal?.count) return
        const copper =
            z -
            PcbScene3dSurfaceStack.copperCenter +
            PcbScene3dSurfaceStack.copper
        for (let i = 0; i < normal.count; i++) {
            if (
                Math.abs(normal.getZ(i)) > 0.001 ||
                position.getZ(i) <= copper + 0.001
            )
                continue
            normal.setXYZ(i, normal.getX(i) * 0.6, normal.getY(i) * 0.6, 0.8)
        }
    }
}
