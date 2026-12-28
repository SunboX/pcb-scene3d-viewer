import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dMeasuredBodies } from './PcbScene3dMeasuredBodies.mjs'
import { PcbScene3dPadCorners } from './PcbScene3dPadCorners.mjs'

/**
 * Builds flat board-surface markers for the currently selected component.
 */
export class PcbScene3dSelectionMarkerFactory {
    static #MARKER_PADDING_MIL = 8
    static #MARKER_Z_OFFSET_MIL = 8
    static #MIN_MARKER_SPAN_MIL = 24

    /**
     * Builds one selected-component outline marker.
     * @param {any} THREE Three.js namespace.
     * @param {object} sceneDescription Normalized scene description.
     * @param {string | object} designator Selected component key or the scene component itself.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint Board/detail coordinate normalizer.
     * @param {{ color?: number, boardSurface?: boolean, pads?: object[] }} [options] Marker options. Use boardSurface for hidden bodies and pads to reuse the owner index.
     * @returns {any | null}
     */
    static build(
        THREE,
        sceneDescription,
        designator,
        normalizePoint,
        options = {}
    ) {
        if (!THREE || typeof normalizePoint !== 'function') {
            return null
        }

        const owner =
            typeof designator === 'object'
                ? designator
                : PcbScene3dSelectionMarkerFactory.#componentByKey(
                      sceneDescription,
                      designator
                  )
        const component = PcbScene3dMeasuredBodies.drawn(owner)
        if (!component) return null

        const pads =
            options.pads ??
            PcbScene3dSelectionMarkerFactory.indexPads(sceneDescription).get(
                owner
            ) ??
            []
        const bounds =
            PcbScene3dSelectionMarkerFactory.#boundsFromPads(pads) ||
            PcbScene3dSelectionMarkerFactory.#boundsFromComponentBody(
                component,
                sceneDescription
            )
        const paddedBounds =
            PcbScene3dSelectionMarkerFactory.#expandBounds(bounds)
        if (!paddedBounds) {
            return null
        }

        const z = PcbScene3dSelectionMarkerFactory.#markerZ(
            sceneDescription?.board,
            options.boardSurface
                ? { mountSide: component.mountSide }
                : component
        )
        const points = PcbScene3dSelectionMarkerFactory.#markerPoints(
            paddedBounds,
            z,
            normalizePoint
        )
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(points.flat(), 3)
        )
        const material = new THREE.LineBasicMaterial({
            color: Number(options?.color || 0x14c5e6),
            transparent: true,
            opacity: 1,
            toneMapped: false,
            depthTest: true,
            depthWrite: false
        })
        const line = new THREE.LineLoop(geometry, material)
        line.renderOrder = 1000

        const root = new THREE.Group()
        root.userData.scene3dSelectionMarker = {
            designator: String(
                component.designator || PcbScene3dComponentKey.of(component)
            )
        }
        root.add(line)
        return root
    }

    /**
     * Finds one component by its key.
     * @param {object} sceneDescription Normalized scene description.
     * @param {string} componentKey Component key.
     * @returns {object | null}
     */
    static #componentByKey(sceneDescription, componentKey) {
        const selectedKey = String(componentKey || '').trim()
        if (!selectedKey) {
            return null
        }

        return (
            (Array.isArray(sceneDescription?.components)
                ? sceneDescription.components
                : []
            ).find(
                (component) =>
                    PcbScene3dComponentKey.of(component) === selectedKey
            ) || null
        )
    }

    /**
     * Group pads once per scene. Source indices survive omitted footprints.
     * Older scenes without an owner index can use a unique reference.
     * @param {object} sceneDescription Normalized scene.
     * @returns {Map<object, object[]>} Pads by component identity.
     */
    static indexPads(sceneDescription) {
        const indices = new Map()
        const references = new Map()
        for (const component of sceneDescription?.components || []) {
            const index = component.componentIndex
            if (Number.isInteger(index) && index >= 0) {
                indices.set(index, indices.has(index) ? null : component)
            }
            const ref = component.designator
            if (ref) references.set(ref, references.has(ref) ? null : component)
        }
        const groups = new Map()
        for (const pad of sceneDescription?.detail?.pads || []) {
            const owner = indices.has(pad.componentIndex)
                ? indices.get(pad.componentIndex)
                : references.get(pad.footprintReference)
            if (!owner) continue
            if (!groups.has(owner)) groups.set(owner, [])
            groups.get(owner).push(pad)
        }
        return groups
    }

    /**
     * Resolves an axis-aligned board-space bounds box from owned pad surfaces.
     * @param {object[]} pads Pad records.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
     */
    static #boundsFromPads(pads) {
        return PcbScene3dSelectionMarkerFactory.#boundsFromPoints(
            pads.flatMap((pad) => PcbScene3dPadCorners.resolve(pad))
        )
    }

    /**
     * Resolves an axis-aligned board-space bounds box from component body data.
     * @param {object} component Scene component.
     * @param {object | undefined} sceneDescription Scene description.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
     */
    static #boundsFromComponentBody(component, sceneDescription) {
        const board = sceneDescription?.board
        const centerX =
            Number(component?.boardPositionMil?.x) ||
            Number(component?.positionMil?.x || 0) + Number(board?.centerX || 0)
        const centerY =
            Number(component?.boardPositionMil?.y) ||
            Number(component?.positionMil?.y || 0) + Number(board?.centerY || 0)
        const width = Number(component?.body?.sizeMil?.width || 0)
        const depth = Number(component?.body?.sizeMil?.depth || 0)
        if (
            !Number.isFinite(centerX) ||
            !Number.isFinite(centerY) ||
            !(width > 0) ||
            !(depth > 0)
        ) {
            return null
        }

        const rotationDeg = PcbAssemblySceneFrame.componentRotationDeg(
            component,
            PcbAssemblySceneFrame.resolve(sceneDescription)
        )
        const angle = (rotationDeg * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        return PcbScene3dSelectionMarkerFactory.#boundsFromPoints(
            [
                { x: -width / 2, y: -depth / 2 },
                { x: width / 2, y: -depth / 2 },
                { x: width / 2, y: depth / 2 },
                { x: -width / 2, y: depth / 2 }
            ].map((corner) => ({
                x: centerX + corner.x * cos - corner.y * sin,
                y: centerY + corner.x * sin + corner.y * cos
            }))
        )
    }

    /**
     * Resolves a bounds box from finite points.
     * @param {{ x: number, y: number }[]} points Candidate points.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
     */
    static #boundsFromPoints(points) {
        const finitePoints = (points || []).filter(
            (point) => Number.isFinite(point.x) && Number.isFinite(point.y)
        )
        if (!finitePoints.length) {
            return null
        }

        const xs = finitePoints.map((point) => point.x)
        const ys = finitePoints.map((point) => point.y)
        return {
            minX: Math.min(...xs),
            minY: Math.min(...ys),
            maxX: Math.max(...xs),
            maxY: Math.max(...ys)
        }
    }

    /**
     * Adds marker padding and a minimum clickable/visible span.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number } | null} bounds Bounds.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
     */
    static #expandBounds(bounds) {
        if (!bounds) {
            return null
        }

        const centerX = (bounds.minX + bounds.maxX) / 2
        const centerY = (bounds.minY + bounds.maxY) / 2
        const width = Math.max(
            bounds.maxX -
                bounds.minX +
                PcbScene3dSelectionMarkerFactory.#MARKER_PADDING_MIL * 2,
            PcbScene3dSelectionMarkerFactory.#MIN_MARKER_SPAN_MIL
        )
        const height = Math.max(
            bounds.maxY -
                bounds.minY +
                PcbScene3dSelectionMarkerFactory.#MARKER_PADDING_MIL * 2,
            PcbScene3dSelectionMarkerFactory.#MIN_MARKER_SPAN_MIL
        )

        return {
            minX: centerX - width / 2,
            minY: centerY - height / 2,
            maxX: centerX + width / 2,
            maxY: centerY + height / 2
        }
    }

    /**
     * Builds normalized marker line points.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Board-space bounds.
     * @param {number} z Marker z position.
     * @param {(x: number, y: number) => { x: number, y: number }} normalizePoint Coordinate normalizer.
     * @returns {number[][]}
     */
    static #markerPoints(bounds, z, normalizePoint) {
        return [
            [bounds.minX, bounds.minY],
            [bounds.maxX, bounds.minY],
            [bounds.maxX, bounds.maxY],
            [bounds.minX, bounds.maxY]
        ].map(([x, y]) => {
            const point = normalizePoint(x, y)
            return [point.x, point.y, z]
        })
    }

    /**
     * Resolves marker z above the mounted board face.
     * @param {{ thicknessMil?: number } | undefined} board Board metadata.
     * @param {{ mountSide?: string }} component Scene component.
     * @returns {number}
     */
    static #markerZ(board, component) {
        const side = String(component?.mountSide || 'top').toLowerCase()
        const bodyOuterZ = PcbScene3dSelectionMarkerFactory.#bodyOuterMarkerZ(
            board,
            component,
            side
        )
        if (Number.isFinite(bodyOuterZ)) {
            return bodyOuterZ
        }

        const topZ =
            Number(board?.thicknessMil || 0) / 2 +
            PcbScene3dSelectionMarkerFactory.#MARKER_Z_OFFSET_MIL
        return side === 'bottom' ? -topZ : topZ
    }

    /**
     * Resolves a marker Z outside the selected fallback body when body-centered
     * placement metadata is available.
     * @param {{ thicknessMil?: number } | undefined} board Board metadata.
     * @param {{ positionMil?: { z?: number }, body?: { sizeMil?: { height?: number } } }} component Scene component.
     * @param {string} side Normalized mount side.
     * @returns {number}
     */
    static #bodyOuterMarkerZ(board, component, side) {
        const centerZ = Number(component?.positionMil?.z)
        const height = Number(component?.body?.sizeMil?.height)
        const halfBoardThickness = Number(board?.thicknessMil || 0) / 2

        if (
            !Number.isFinite(centerZ) ||
            !Number.isFinite(height) ||
            !(height > 0) ||
            Math.abs(centerZ) <= halfBoardThickness
        ) {
            return Number.NaN
        }

        const offset =
            height / 2 + PcbScene3dSelectionMarkerFactory.#MARKER_Z_OFFSET_MIL
        return side === 'bottom' ? centerZ - offset : centerZ + offset
    }
}
