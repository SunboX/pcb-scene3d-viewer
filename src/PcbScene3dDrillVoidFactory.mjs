import { PcbScene3dWorkProgress } from './PcbScene3dWorkProgress.mjs'
import { PcbScene3dBoardShapeFactory } from './PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dDrillPathFactory } from './PcbScene3dDrillPathFactory.mjs'

/**
 * Builds open drill-interior surfaces for board-assembly substrates.
 */
export class PcbScene3dDrillVoidFactory {
    static #DEFAULT_INTERIOR_COLOR = 0xf4f0ea
    static #INTERIOR_RADIUS_SCALE = 0.86
    static #INTERIOR_SEGMENTS = 18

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
            roughness: 0.82,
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
            1,
            true
        )
        geometryCache.set(cacheKey, geometry)
        return geometry
    }
}
