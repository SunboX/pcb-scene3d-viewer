import { PcbAssemblyColor } from './PcbAssemblyColor.mjs'
import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'
import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'

const DEFAULT_COLOR = 0x808080
const ROUND_SEGMENTS = 32
const SPHERE_RINGS = 16

/**
 * Builds export meshes for the simple bodies a board file describes itself,
 * the ones the 3D view builds with `PcbScene3dStaticBodyFactory`.
 */
export class PcbAssemblyStaticBodyMeshBuilder {
    /**
     * Builds the placed meshes of all static bodies that can be seen.
     * @param {{ staticBodyPlacements?: object[] } | null | undefined} sceneDescription Prepared scene description.
     * @returns {object[]}
     */
    static build(sceneDescription) {
        const frame = PcbAssemblySceneFrame.resolve(sceneDescription)
        const placements = Array.isArray(sceneDescription?.staticBodyPlacements)
            ? sceneDescription.staticBodyPlacements
            : []
        const counts = new Map()

        return placements.flatMap((placement) => {
            const designator =
                PcbAssemblyMeshUtils.safeName(
                    placement?.designator || placement?.selectionKey || 'static'
                ) || 'static'
            const mesh = PcbAssemblyStaticBodyMeshBuilder.place(
                placement,
                'component-' +
                    designator +
                    '-solid-' +
                    ((counts.get(designator) || 0) + 1),
                frame
            )
            if (!mesh) return []

            counts.set(designator, (counts.get(designator) || 0) + 1)
            return [mesh]
        })
    }

    /**
     * Builds the placed mesh of one static body.
     * @param {object} placement Static body placement.
     * @param {string} name Mesh name.
     * @param {import('./PcbAssemblySceneFrame.mjs').SceneFrame} frame Scene frame.
     * @returns {object | null} Mesh, or `null` for an unknown shape or an invisible body.
     */
    static place(placement, name, frame) {
        const shape = PcbAssemblyStaticBodyMeshBuilder.#shape(
            placement?.geometry
        )
        const opacity = PcbAssemblyStaticBodyMeshBuilder.#opacity(placement)
        if (!shape || opacity === 0) return null

        return PcbAssemblySceneFrame.placeSceneBody(
            {
                ...shape,
                name,
                color: PcbAssemblyStaticBodyMeshBuilder.#color(placement),
                ...(opacity < 1 ? { opacity } : {})
            },
            // The shape stands in its own place already.
            { ...placement, modelTransform: null },
            frame
        )
    }

    /**
     * Returns whether a placement has a shape that can be built.
     * @param {{ geometry?: object } | null | undefined} placement Static body placement.
     * @returns {boolean}
     */
    static isBuildable(placement) {
        return Boolean(
            PcbAssemblyStaticBodyMeshBuilder.#shape(placement?.geometry)
        )
    }

    /**
     * Builds one body around its own center.
     * @param {{ kind?: string, verticesMil?: { x?: number, y?: number }[], heightMil?: number, radiusMil?: number } | null | undefined} geometry Body geometry.
     * @returns {{ vertices: number[][], faces: number[][] } | null}
     */
    static #shape(geometry) {
        const kind = String(geometry?.kind || '').toLowerCase()
        const height = Number(geometry?.heightMil || 0)
        const radius = Number(geometry?.radiusMil || 0)
        if (kind === 'sphere') {
            return radius > 0
                ? PcbAssemblyStaticBodyMeshBuilder.#sphere(radius)
                : null
        }
        if (!(height > 0)) return null

        if (kind === 'extruded-polygon') {
            const vertices = Array.isArray(geometry.verticesMil)
                ? geometry.verticesMil
                : []
            return PcbAssemblyMeshUtils.prism(
                kind,
                vertices.map((vertex) => [
                    Number(vertex?.x || 0),
                    Number(vertex?.y || 0)
                ]),
                0,
                height
            )
        }
        if (!(radius > 0)) return null

        if (kind === 'cylinder') {
            return PcbAssemblyMeshUtils.cylinder(kind, {
                radius,
                height,
                segments: ROUND_SEGMENTS
            })
        }
        return kind === 'cone'
            ? PcbAssemblyStaticBodyMeshBuilder.#cone(radius, height)
            : null
    }

    /**
     * Builds a cone that stands on its base.
     * @param {number} radius Base radius.
     * @param {number} height Height.
     * @returns {{ vertices: number[][], faces: number[][] }}
     */
    static #cone(radius, height) {
        const base = PcbAssemblyMeshUtils.circlePoints(
            0,
            0,
            radius,
            ROUND_SEGMENTS
        )

        return {
            vertices: [
                ...base.map(([x, y]) => [x, y, -height / 2]),
                [0, 0, height / 2]
            ],
            faces: [
                [...base.keys()].reverse(),
                ...base.map((_point, index) => [
                    index,
                    (index + 1) % base.length,
                    base.length
                ])
            ]
        }
    }

    /**
     * Builds a sphere from rings of equal height angle.
     * @param {number} radius Radius.
     * @returns {{ vertices: number[][], faces: number[][] }}
     */
    static #sphere(radius) {
        const vertices = [[0, 0, -radius]]
        for (let ring = 1; ring < SPHERE_RINGS; ring += 1) {
            const angle = (ring * Math.PI) / SPHERE_RINGS - Math.PI / 2
            PcbAssemblyMeshUtils.circlePoints(
                0,
                0,
                radius * Math.cos(angle),
                ROUND_SEGMENTS
            ).forEach(([x, y]) =>
                vertices.push([x, y, radius * Math.sin(angle)])
            )
        }
        const northPole = vertices.push([0, 0, radius]) - 1
        const at = (ring, index) =>
            1 + (ring - 1) * ROUND_SEGMENTS + (index % ROUND_SEGMENTS)
        const faces = []

        for (let index = 0; index < ROUND_SEGMENTS; index += 1) {
            faces.push([0, at(1, index + 1), at(1, index)])
            for (let ring = 1; ring < SPHERE_RINGS - 1; ring += 1) {
                faces.push([
                    at(ring, index),
                    at(ring, index + 1),
                    at(ring + 1, index + 1),
                    at(ring + 1, index)
                ])
            }
            faces.push([
                at(SPHERE_RINGS - 1, index),
                at(SPHERE_RINGS - 1, index + 1),
                northPole
            ])
        }

        return { vertices, faces }
    }

    /**
     * Resolves the color of a body. The single channels come first, because
     * the packed value counts them in the order of its source file.
     * @param {{ bodyColor?: object, geometry?: { bodyColor?: object, color?: number } }} placement Static body placement.
     * @returns {number[]}
     */
    static #color(placement) {
        const stated = placement?.bodyColor || placement?.geometry?.bodyColor
        const channels = [
            stated?.rgb?.red,
            stated?.rgb?.green,
            stated?.rgb?.blue
        ].map((channel) => Number(channel))
        if (channels.every((channel) => Number.isFinite(channel))) {
            return PcbAssemblyColor.fromDisplay(
                channels.map((channel) =>
                    Math.min(1, Math.max(0, channel / 0xff))
                )
            )
        }

        const packed = Number(stated?.raw ?? placement?.geometry?.color)
        const color = Number.isInteger(packed) ? packed : DEFAULT_COLOR

        return PcbAssemblyColor.fromDisplay(
            [16, 8, 0].map((shift) => ((color >> shift) & 0xff) / 0xff)
        )
    }

    /**
     * Resolves the opacity of a body, from `0` for an invisible one to `1`.
     * @param {{ bodyOpacity?: number, geometry?: { bodyOpacity?: number } }} placement Static body placement.
     * @returns {number}
     */
    static #opacity(placement) {
        const opacity = Number(
            placement?.bodyOpacity ?? placement?.geometry?.bodyOpacity ?? 1
        )

        return Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1
    }
}
