import { PcbScene3dWorkProgress } from './PcbScene3dWorkProgress.mjs'
import { PcbScene3dBoardShapeFactory } from './PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dDrillPathFactory } from './PcbScene3dDrillPathFactory.mjs'

/**
 * Builds open drill-interior surfaces for board-assembly substrates.
 */
export class PcbScene3dDrillVoidFactory {
    static #DEFAULT_INTERIOR_COLOR = 0xf4f0ea
    // Follow the bore closely without crossing its faceted copper lining.
    // A deeply inset wall leaves a bright, disconnected band at the mouth.
    static #INTERIOR_RADIUS_SCALE = 0.975
    static #INTERIOR_SEGMENTS = 32

    /**
     * Builds open-ended circular drill interiors without capping apertures.
     * @param {any} THREE
     * @param {{ pads?: any[], vias?: any[] }} [detail]
     * @param {number} [topZ]
     * @param {number} [bottomZ]
     * @param {(x: number, y: number) => { x: number, y: number }} [normalizeBoardPoint]
     * @param {{ enabled?: boolean, color?: number, board?: object, hasBoardAssemblyModel?: boolean, sourceFormat?: string }} [options]
     * @returns {any}
     */
    static buildGroup(
        THREE,
        detail = {},
        topZ = 0,
        bottomZ = 0,
        normalizeBoardPoint = (x, y) => ({ x, y }),
        options = {}
    ) {
        const group = new THREE.Group()
        group.name = 'drill-voids'
        if (!options?.enabled) {
            return group
        }

        const material = PcbScene3dDrillVoidFactory.#buildInteriorMaterial(
            THREE,
            options
        )
        const geometryCache = new Map()
        const depth = Math.max(Math.abs(Number(topZ) - Number(bottomZ)), 1)
        const centerZ = (Number(topZ || 0) + Number(bottomZ || 0)) / 2
        // An interior would stand in the middle of an opening that a drill
        // shares with the board edge or with another hole.
        const openDrillKeys = PcbScene3dBoardShapeFactory.openDrillKeys(
            THREE,
            options?.board,
            detail,
            normalizeBoardPoint
        )

        const drills = PcbScene3dDrillPathFactory.resolveBoardDrillSpecs(detail)
        for (const drillSpec of PcbScene3dWorkProgress.items(
            drills,
            'drills',
            options.onProgress
        )) {
            if (
                !PcbScene3dDrillPathFactory.isCircular(drillSpec) ||
                openDrillKeys.has(
                    PcbScene3dDrillPathFactory.circleKey(drillSpec)
                )
            ) {
                continue
            }

            const mesh = PcbScene3dDrillVoidFactory.#buildInteriorMesh(
                THREE,
                geometryCache,
                drillSpec,
                depth,
                centerZ,
                material,
                normalizeBoardPoint
            )
            if (mesh) {
                group.add(mesh)
            }
        }

        return group
    }

    /**
     * Builds the shared drill-interior material.
     * @param {any} THREE
     * @param {{ color?: number, board?: object, hasBoardAssemblyModel?: boolean, sourceFormat?: string }} options
     * @returns {any}
     */
    static #buildInteriorMaterial(THREE, options) {
        return new THREE.MeshStandardMaterial({
            color: PcbScene3dDrillVoidFactory.#resolveInteriorColor(options),
            vertexColors: true,
            roughness: 0.9,
            envMapIntensity: 0.18,
            metalness: 0,
            side: THREE.DoubleSide
        })
    }

    /**
     * Resolves the drill-interior display color.
     * @param {{ color?: number, board?: object, hasBoardAssemblyModel?: boolean, sourceFormat?: string }} options
     * @returns {number}
     */
    static #resolveInteriorColor(options) {
        if (Number.isInteger(options?.color)) {
            return options.color
        }

        if (options?.board) {
            return PcbScene3dBoardMaterialPalette.resolveBoardSurfaceColor(
                options.board,
                {
                    hasBoardAssemblyModel: Boolean(
                        options?.hasBoardAssemblyModel
                    ),
                    sourceFormat: options?.sourceFormat
                }
            )
        }

        return PcbScene3dDrillVoidFactory.#DEFAULT_INTERIOR_COLOR
    }

    /**
     * Builds one open circular drill-interior mesh.
     * @param {any} THREE
     * @param {Map<string, any>} geometryCache
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null }} drillSpec
     * @param {number} depth
     * @param {number} centerZ
     * @param {any} material
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @returns {any | null}
     */
    static #buildInteriorMesh(
        THREE,
        geometryCache,
        drillSpec,
        depth,
        centerZ,
        material,
        normalizeBoardPoint
    ) {
        const point = normalizeBoardPoint(
            Number(drillSpec?.x || 0),
            Number(drillSpec?.y || 0)
        )
        const mesh = new THREE.Mesh(
            PcbScene3dDrillVoidFactory.#resolveGeometry(
                THREE,
                geometryCache,
                Number(drillSpec?.diameter || 0),
                depth
            ),
            material
        )
        mesh.name = 'drill-void-interior'
        mesh.position.set(point.x, point.y, centerZ)
        mesh.rotation.x = Math.PI / 2
        return mesh
    }

    /**
     * Resolves a reusable open-cylinder geometry for a circular drill.
     * @param {any} THREE
     * @param {Map<string, any>} geometryCache
     * @param {number} diameter
     * @param {number} depth
     * @returns {any}
     */
    static #resolveGeometry(THREE, geometryCache, diameter, depth) {
        const radius = Math.max(
            (Math.max(Number(diameter || 0), 1) / 2) *
                PcbScene3dDrillVoidFactory.#INTERIOR_RADIUS_SCALE,
            0.6
        )
        const cacheKey = [radius.toFixed(4), depth.toFixed(4)].join(':')
        const cached = geometryCache.get(cacheKey)
        if (cached) {
            return cached
        }

        const geometry = new THREE.CylinderGeometry(
            radius,
            radius,
            depth,
            PcbScene3dDrillVoidFactory.#INTERIOR_SEGMENTS,
            4,
            true
        )
        // A deep, narrow bore sees very little of the surrounding light.
        // The mouths share the same soft falloff from either direction.
        const position = geometry.attributes?.position
        if (position?.count) {
            geometry.userData.scene3dDrillInterior = true
            const colors = new Uint8Array(3 * position.count)
            for (let i = 0; i < position.count; i++) {
                const end = depth / 2
                const y = position.getY(i)
                const distance = end - Math.abs(y)
                // Concentrate the intermediate rings near the openings.
                const inset =
                    distance < end * 0.75
                        ? Math.min(distance, radius * 0.75)
                        : distance
                position.setY(i, Math.sign(y) * (end - inset))
                const visibility = 1 / (1 + (inset / radius) ** 2)
                const light = Math.round(255 * (0.035 + 0.43 * visibility))
                colors.fill(light, i * 3, i * 3 + 3)
            }
            geometry.setAttribute(
                'color',
                new THREE.BufferAttribute(colors, 3, true)
            )
        }
        geometryCache.set(cacheKey, geometry)
        return geometry
    }
}
