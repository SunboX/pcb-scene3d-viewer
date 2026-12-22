import { PcbAssemblyMeshUtils } from './PcbAssemblyMeshUtils.mjs'

const Y_UP_COORDINATE_SYSTEMS = new Set(['kicad-3d-y-up', 'circuitjson-mm'])

/**
 * @typedef {object} SceneFrame
 * @property {1 | -1} ySign `-1` when the scene counts `y` down, as seen from the top.
 * @property {1 | -1} componentTurn Sense of the rotation of component rows as seen from the top, `1` for counter-clockwise.
 */

/**
 * Tells how a scene counts, for the 3D view and the assembly export, and
 * brings its content into the right-handed export frame. Many
 * scenes count `y` down, as their source files do. Read as if `y` pointed up,
 * such a board comes out as its own mirror image.
 *
 * Board geometry is drawn in the axes of the scene and has to be mirrored.
 * Model files are drawn in their own right-handed axes, so a model only moves
 * and turns.
 */
export class PcbAssemblySceneFrame {
    /**
     * Resolves how a scene counts. A scene may state it with `yAxis` and
     * `componentRotation`. Otherwise the coordinate system tells the direction
     * of `y`, and component rows turn from `x` towards `y`.
     * @param {{ yAxis?: string, componentRotation?: string, coordinateSystem?: string } | null | undefined} sceneDescription Scene description.
     * @returns {SceneFrame}
     */
    static resolve(sceneDescription) {
        const yAxis = String(sceneDescription?.yAxis || '').toLowerCase()
        const isYUp =
            yAxis === 'up' ||
            (yAxis !== 'down' &&
                Y_UP_COORDINATE_SYSTEMS.has(
                    String(sceneDescription?.coordinateSystem || '')
                ))
        const ySign = isYUp ? 1 : -1
        const turn = { ccw: 1, cw: -1 }[
            String(sceneDescription?.componentRotation || '').toLowerCase()
        ]

        return { ySign, componentTurn: turn || ySign }
    }

    /**
     * Resolves the rotation of a component row from `x` towards `y` of the
     * scene, the sense in which the axes of the scene turn.
     * @param {{ rotationDeg?: number } | null | undefined} component Component row.
     * @param {SceneFrame} frame Scene frame.
     * @returns {number}
     */
    static componentRotationDeg(component, frame) {
        return (
            Number(component?.rotationDeg || 0) *
                frame.componentTurn *
                frame.ySign || 0
        )
    }

    /**
     * Brings one mesh that is drawn in the axes of the scene into the export
     * frame.
     * @param {{ vertices?: number[][], faces?: number[][] }} mesh Mesh in scene axes.
     * @param {SceneFrame} frame Scene frame.
     * @returns {object}
     */
    static orientSceneMesh(mesh, frame) {
        if (frame.ySign > 0) return mesh

        return {
            ...mesh,
            vertices: (mesh?.vertices || []).map((vertex) => [
                Number(vertex?.[0] || 0),
                -Number(vertex?.[1] || 0),
                Number(vertex?.[2] || 0)
            ]),
            // A mirrored face shows its back, so its corners run the other way.
            faces: (mesh?.faces || []).map((face) => [...face].reverse())
        }
    }

    /**
     * Places one body that is drawn in the axes of the scene.
     * @param {object} mesh Body mesh around its own origin.
     * @param {{ mountSide?: string, rotationDeg?: number, positionMil?: object }} placement Placement whose rotation turns from `x` towards `y` of the scene.
     * @param {SceneFrame} frame Scene frame.
     * @returns {object}
     */
    static placeSceneBody(mesh, placement, frame) {
        return PcbAssemblySceneFrame.orientSceneMesh(
            PcbAssemblyMeshUtils.transformMesh(mesh, placement),
            frame
        )
    }

    /**
     * Places the generated body of one component row.
     * @param {object} mesh Body mesh around its own origin.
     * @param {{ mountSide?: string, rotationDeg?: number, positionMil?: object }} component Component row.
     * @param {SceneFrame} frame Scene frame.
     * @returns {object}
     */
    static placeComponentBody(mesh, component, frame) {
        return PcbAssemblySceneFrame.placeSceneBody(
            mesh,
            {
                ...component,
                rotationDeg: PcbAssemblySceneFrame.componentRotationDeg(
                    component,
                    frame
                )
            },
            frame
        )
    }

    /**
     * Places one model mesh without mirroring its shape.
     * @param {object} mesh Model mesh.
     * @param {{ mountSide?: string, rotationDeg?: number, positionMil?: { x?: number, y?: number, z?: number }, modelTransform?: object | null }} placement Model placement, with a counter-clockwise rotation as seen from the top.
     * @param {SceneFrame} frame Scene frame.
     * @returns {object}
     */
    static placeModel(mesh, placement, frame) {
        const position = placement?.positionMil || {}

        return PcbAssemblyMeshUtils.transformMesh(mesh, {
            ...placement,
            positionMil: {
                ...position,
                y: Number(position.y || 0) * frame.ySign
            }
        })
    }
}
