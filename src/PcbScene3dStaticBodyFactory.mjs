import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dCopperSeat } from './PcbScene3dCopperSeat.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'
import { PcbScene3dComponentAdjustment } from './PcbScene3dComponentAdjustment.mjs'
import { PcbScene3dMountRig } from './PcbScene3dMountRig.mjs'
import { PcbScene3dTransparentMeshSplitter } from './PcbScene3dTransparentMeshSplitter.mjs'
import { PcbScene3dTransparentMountFaceCuller } from './PcbScene3dTransparentMountFaceCuller.mjs'

/**
 * Builds authored static component-body render roots.
 */
export class PcbScene3dStaticBodyFactory {
    static #DEFAULT_COLOR = 0x808080

    /**
     * Builds all renderable static body roots.
     * @param {any} THREE Three.js namespace.
     * @param {object[]} placements Static body placements.
     * @param {object} [sceneDescription] Board whose copper supports the bodies.
     * @returns {{ rootGroup: any, adjustmentGroup: any, placement: object }[]}
     */
    static buildMany(THREE, placements, sceneDescription) {
        if (!Array.isArray(placements)) return []
        const parts = PcbScene3dCopperSeat.hasCopper(sceneDescription)
            ? PcbScene3dStaticBodyFactory.#seated(
                  placements,
                  sceneDescription.board
              )
            : placements
        return parts
            .map((placement) =>
                PcbScene3dStaticBodyFactory.build(THREE, placement)
            )
            .filter(Boolean)
    }

    /**
     * A package can consist of many solids. Use a single support plane per
     * side and owner, removing the authored standoff before comparing it with
     * the copper. Do not pull a raised cover or a pin tip down onto a pad.
     * @param {object[]} placements Original placements, in rendering order.
     * @param {object} board Substrate dimensions.
     * @returns {object[]} Render-local placements. Source data stays unchanged.
     */
    static #seated(placements, board) {
        const groups = { top: new Map(), bottom: new Map() }
        const parts = placements.map((placement) => {
            const geometry = placement?.geometry
            if (!geometry) return null
            const side =
                String(placement.mountSide).toLowerCase() === 'bottom'
                    ? 'bottom'
                    : 'top'
            const sign = side === 'top' ? 1 : -1
            const middle = sign * Number(placement.positionMil?.z)
            const half =
                geometry.kind === 'sphere'
                    ? Number(geometry.radiusMil)
                    : Number(geometry.heightMil) / 2
            if (!(half > 0) || !Number.isFinite(middle + half)) return null

            const key = PcbScene3dComponentKey.of(placement) || placement
            const group = groups[side].get(key) || {
                side,
                sign,
                support: Infinity
            }
            groups[side].set(key, group)
            const base = middle - half
            if (base < 0) {
                // Prismatic through leads have a fixed tip on the far side.
                if (
                    middle + half < board.thicknessMil / 2 ||
                    !['cylinder', 'extruded-polygon'].includes(geometry.kind)
                )
                    return null
                return { group, pin: true }
            }
            const clearance = Number(
                geometry.standoffHeightMil ?? geometry.minZMil ?? 0
            )
            if (Number.isFinite(clearance))
                group.support = Math.min(group.support, base - clearance)
            return { group, pin: false }
        })
        return placements.map((placement, i) => {
            if (!parts[i]) return placement
            const { group, pin } = parts[i]
            const { sign, side, support } = group
            const dz = PcbScene3dCopperSeat.offset(board, sign * support, side)
            if (!dz) return placement
            const { positionMil, geometry } = placement
            // Extend a pin only at the case end. Simply translating the pin
            // would retract a short protrusion into the far annulus.
            const z = Number(positionMil.z) + (pin ? dz / 2 : dz)
            return {
                ...placement,
                positionMil: { ...positionMil, z },
                geometry: pin
                    ? {
                          ...geometry,
                          heightMil: Number(geometry.heightMil) + sign * dz
                      }
                    : geometry
            }
        })
    }

    /**
     * Builds one authored static body root.
     * @param {any} THREE Three.js namespace.
     * @param {{ designator?: string, selectionKey?: string, mountSide?: string, rotationDeg?: number, positionMil?: { x?: number, y?: number, z?: number }, geometry?: object, bodyColor?: object, bodyOpacity?: number }} placement Static body placement.
     * @returns {{ rootGroup: any, adjustmentGroup: any, placement: object } | null}
     */
    static build(THREE, placement) {
        const geometry = PcbScene3dStaticBodyFactory.#buildGeometry(
            THREE,
            placement?.geometry
        )
        if (!geometry) {
            return null
        }

        const opacity = PcbScene3dStaticBodyFactory.#resolveOpacity(placement)
        const transparent = opacity < 1
        const color = PcbScene3dStaticBodyFactory.#resolveColor(placement)
        const material = new THREE.MeshStandardMaterial({
            color,
            ...PcbScene3dMaterialFinish.bodyProperties(color),
            transparent,
            opacity,
            depthWrite: !transparent
        })
        const mesh = new THREE.Mesh(geometry, material)
        const renderObject = transparent
            ? PcbScene3dTransparentMeshSplitter.build(THREE, mesh)
            : mesh
        const mountRig = PcbScene3dMountRig.create(THREE, placement)
        const adjustmentGroup =
            PcbScene3dStaticBodyFactory.#buildAdjustmentGroup(THREE, placement)
        const selectionKey =
            PcbScene3dStaticBodyFactory.resolveSelectionKey(placement)

        mountRig.rootGroup.userData.scene3dSelection = {
            designator: selectionKey,
            displayDesignator: String(
                placement?.designator || selectionKey || 'static-body'
            ),
            sourceType: 'static-body'
        }
        PcbScene3dStaticBodyFactory.#applyVariantMetadata(
            mountRig.rootGroup,
            placement
        )
        adjustmentGroup.add(renderObject)
        mountRig.faceGroup.add(adjustmentGroup)
        if (transparent) {
            PcbScene3dTransparentMountFaceCuller.apply(
                THREE,
                placement,
                mountRig.rootGroup
            )
        }

        return {
            rootGroup: mountRig.rootGroup,
            adjustmentGroup,
            placement
        }
    }

    /**
     * Resolves the selectable key for one static body placement.
     * @param {{ componentKey?: string, designator?: string, selectionKey?: string }} placement Static body placement.
     * @returns {string}
     */
    static resolveSelectionKey(placement) {
        return String(
            placement?.selectionKey ||
                PcbScene3dComponentKey.of(placement) ||
                'static-body'
        ).trim()
    }

    /**
     * Builds the geometry for one supported static body.
     * @param {any} THREE Three.js namespace.
     * @param {{ kind?: string, verticesMil?: { x?: number, y?: number }[], heightMil?: number, radiusMil?: number }} geometry Static body geometry.
     * @returns {any | null}
     */
    static #buildGeometry(THREE, geometry) {
        const kind = String(geometry?.kind || '').toLowerCase()
        if (kind === 'extruded-polygon') {
            return PcbScene3dStaticBodyFactory.#buildExtrudedPolygon(
                THREE,
                geometry
            )
        }
        if (kind === 'cylinder') {
            return PcbScene3dStaticBodyFactory.#buildCylinder(THREE, geometry)
        }
        if (kind === 'cone') {
            return PcbScene3dStaticBodyFactory.#buildCone(THREE, geometry)
        }
        if (kind === 'sphere') {
            return PcbScene3dStaticBodyFactory.#buildSphere(THREE, geometry)
        }

        return null
    }

    /**
     * Builds an extruded polygon geometry centered on its authored Z midpoint.
     * @param {any} THREE Three.js namespace.
     * @param {{ verticesMil?: { x?: number, y?: number }[], heightMil?: number }} geometry Static body geometry.
     * @returns {any | null}
     */
    static #buildExtrudedPolygon(THREE, geometry) {
        const vertices = Array.isArray(geometry?.verticesMil)
            ? geometry.verticesMil
            : []
        const heightMil = Number(geometry?.heightMil || 0)
        if (vertices.length < 3 || !(heightMil > 0)) {
            return null
        }

        const shape = new THREE.Shape()
        shape.moveTo(Number(vertices[0].x || 0), Number(vertices[0].y || 0))
        vertices.slice(1).forEach((vertex) => {
            shape.lineTo(Number(vertex.x || 0), Number(vertex.y || 0))
        })
        shape.closePath()

        const extrudedGeometry = new THREE.ExtrudeGeometry(shape, {
            depth: heightMil,
            bevelEnabled: false
        })
        extrudedGeometry.translate?.(0, 0, -heightMil / 2)
        return extrudedGeometry
    }

    /**
     * Builds a cylinder body geometry.
     * @param {any} THREE Three.js namespace.
     * @param {{ radiusMil?: number, heightMil?: number }} geometry Static body geometry.
     * @returns {any | null}
     */
    static #buildCylinder(THREE, geometry) {
        const radiusMil = Number(geometry?.radiusMil || 0)
        const heightMil = Number(geometry?.heightMil || 0)
        if (!(radiusMil > 0) || !(heightMil > 0)) {
            return null
        }

        return new THREE.CylinderGeometry(
            radiusMil,
            radiusMil,
            heightMil,
            32
        ).rotateX(Math.PI / 2)
    }

    /**
     * Builds a cone body geometry.
     * @param {any} THREE Three.js namespace.
     * @param {{ radiusMil?: number, heightMil?: number }} geometry Static body geometry.
     * @returns {any | null}
     */
    static #buildCone(THREE, geometry) {
        const radiusMil = Number(geometry?.radiusMil || 0)
        const heightMil = Number(geometry?.heightMil || 0)
        if (!(radiusMil > 0) || !(heightMil > 0)) {
            return null
        }

        if (typeof THREE.ConeGeometry === 'function') {
            return new THREE.ConeGeometry(radiusMil, heightMil, 32).rotateX(
                Math.PI / 2
            )
        }

        return new THREE.CylinderGeometry(0, radiusMil, heightMil, 32).rotateX(
            Math.PI / 2
        )
    }

    /**
     * Builds a sphere body geometry.
     * @param {any} THREE Three.js namespace.
     * @param {{ radiusMil?: number }} geometry Static body geometry.
     * @returns {any | null}
     */
    static #buildSphere(THREE, geometry) {
        const radiusMil = Number(geometry?.radiusMil || 0)
        if (!(radiusMil > 0) || typeof THREE.SphereGeometry !== 'function') {
            return null
        }

        return new THREE.SphereGeometry(radiusMil, 32, 16)
    }

    /**
     * Builds the transform node used by live component adjustments.
     * @param {any} THREE Three.js namespace.
     * @param {{ componentKey?: string, designator?: string, selectionKey?: string }} placement Static body placement.
     * @returns {any}
     */
    static #buildAdjustmentGroup(THREE, placement) {
        const adjustmentGroup = new THREE.Group()
        adjustmentGroup.userData.scene3dAdjustmentTarget = true
        adjustmentGroup.userData.scene3dAdjustmentDesignator = String(
            PcbScene3dStaticBodyFactory.resolveSelectionKey(placement)
        )
        adjustmentGroup.userData.scene3dAdjustmentBaseline =
            PcbScene3dComponentAdjustment.neutral()
        return adjustmentGroup
    }

    /**
     * Copies authored variant grouping metadata onto the selectable root.
     * @param {any} rootGroup Static body root group.
     * @param {{ coLocatedVariantGroupKey?: string }} placement Static body placement.
     * @returns {void}
     */
    static #applyVariantMetadata(rootGroup, placement) {
        const groupKey = String(
            placement?.coLocatedVariantGroupKey || ''
        ).trim()
        if (groupKey) {
            rootGroup.userData.scene3dVariantGroupKey = groupKey
        }
    }

    /**
     * Resolves static body display color.
     * @param {{ bodyColor?: object, geometry?: object }} placement Static body placement.
     * @returns {number}
     */
    static #resolveColor(placement) {
        const rawColor = Number(
            placement?.bodyColor?.raw ??
                placement?.geometry?.bodyColor?.raw ??
                placement?.geometry?.color
        )
        return Number.isInteger(rawColor)
            ? rawColor
            : PcbScene3dStaticBodyFactory.#DEFAULT_COLOR
    }

    /**
     * Resolves static body opacity.
     * @param {{ bodyOpacity?: number, geometry?: object }} placement Static body placement.
     * @returns {number}
     */
    static #resolveOpacity(placement) {
        const opacity = Number(
            placement?.bodyOpacity ?? placement?.geometry?.bodyOpacity
        )
        if (!Number.isFinite(opacity)) {
            return 1
        }

        return Math.min(1, Math.max(0, opacity))
    }
}
