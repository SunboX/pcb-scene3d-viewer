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
     * @param {{ trackMesh?: any | null, arcMesh?: any | null, fillMesh?: any | null, textMesh?: any | null, exposedMesh?: any | null, coveredTrackColor?: number, coveredFillColor?: number, separateCoveredCopper?: boolean, rims?: object, z?: number, mirrorY?: boolean }} options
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
            separateCoveredCopper = false,
            rims = {},
            z = 0,
            mirrorY = false
        } = {}
    ) {
        const group = new THREE.Group()

        const layers = [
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
            [
                textMesh,
                'mask-covered-copper-text',
                rims.textMesh,
                separateCoveredCopper ? coveredTrackColor : undefined
            ]
        ].filter(([mesh]) => mesh)
        const overrides = new Map()
        for (const [mesh, , , color] of layers) {
            // Editable layers must stay independent even when their initial
            // colors match. Fixed palettes can share one continuous coating.
            const custom = PcbScene3dBoardMaterialPalette.isRgb(color)
            if (!custom && !separateCoveredCopper) continue
            const role = mesh === fillMesh ? 'fills' : 'tracks'
            const key = separateCoveredCopper ? role : color
            if (!overrides.has(key)) {
                const material = mesh.material.clone()
                if (custom) material.color.setHex(color)
                overrides.set(key, material)
            }
            mesh.material = overrides.get(key)
            if (separateCoveredCopper) {
                mesh.userData.scene3dCoveredCopper = { bottom: mirrorY, role }
            }
        }
        for (const [mesh, name, rim] of layers) {
            // A shared coating and depth make overlapping copper indistinguishable
            // without polygon unions on every routing segment. With separate
            // colors one of them has to win, or both flicker through each other.
            const rise =
                fillMesh && mesh.material !== fillMesh.material
                    ? PcbScene3dSurfaceStack.routeRise
                    : 0
            this.#addCompressedMesh(THREE, group, mesh, name, z, {
                rim,
                rise,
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
     * @param {{ keepSideWalls: boolean, rise?: number, rim?: number[] }} options Surface geometry options.
     * @returns {void}
     */
    static #addCompressedMesh(THREE, group, mesh, name, z, options) {
        const { rise = 0 } = options
        PcbScene3dGeometryZCompressor.compressMaskCoveredCopperMesh(
            mesh,
            z,
            rise
        )
        if (options.keepSideWalls === true) {
            PcbScene3dMaskCoveredCopperSurfaceFilter.keepOuterRelief(mesh)
        } else {
            PcbScene3dMaskCoveredCopperSurfaceFilter.keepOuterSurface(mesh)
        }
        if (options.rim)
            this.#appendRim(THREE, mesh.geometry, z, options.rim, rise)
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
     * @param {number} rise Extra height of the outer face.
     */
    static #appendRim(THREE, geometry, z, rim, rise) {
        const base = z - PcbScene3dSurfaceStack.copperCenter
        const low = base + PcbScene3dSurfaceStack.copper
        const high = base + PcbScene3dSurfaceStack.covered + rise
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
        const threshold =
            z -
            PcbScene3dSurfaceStack.copperCenter +
            PcbScene3dSurfaceStack.copper +
            0.001
        // The freshly computed normals are flat, one per packed triangle.
        const normals = normal.array
        const positions = position.array
        for (let i = 2; i < normals.length; i += 9) {
            if (Math.abs(normals[i]) > 0.001) continue
            for (let corner = i; corner < i + 9; corner += 3) {
                if (positions[corner] <= threshold) continue
                normals[corner - 2] *= 0.6
                normals[corner - 1] *= 0.6
                normals[corner] = 0.8
            }
        }
    }
}
