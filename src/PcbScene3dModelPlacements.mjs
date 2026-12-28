import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'
import { PcbScene3dComponentKey } from './PcbScene3dComponentKey.mjs'

/**
 * Resolves which component models a scene shows and where they stand. The 3D
 * view and the assembly export share these rules.
 */
export class PcbScene3dModelPlacements {
    /**
     * Resolves the explicit placements of a scene, followed by the models that
     * are only named by a component row.
     * @param {{ components?: object[], externalPlacements?: object[] } | null | undefined} sceneDescription Scene description.
     * @returns {object[]}
     */
    static resolve(sceneDescription) {
        const explicit = Array.isArray(sceneDescription?.externalPlacements)
            ? sceneDescription.externalPlacements
            : []

        return [
            ...explicit,
            ...PcbScene3dModelPlacements.companions(sceneDescription)
        ]
    }

    /**
     * Resolves the models that are only named by a component row, such as model
     * files that lie next to a board.
     * @param {{ components?: object[], externalPlacements?: object[] } | null | undefined} sceneDescription Scene description.
     * @returns {object[]}
     */
    static companions(sceneDescription) {
        const explicitKeys = new Set(
            (Array.isArray(sceneDescription?.externalPlacements)
                ? sceneDescription.externalPlacements
                : []
            )
                .map((placement) => PcbScene3dComponentKey.of(placement))
                .filter(Boolean)
        )
        const { componentTurn } =
            PcbAssemblySceneFrame.resolve(sceneDescription)

        return (
            Array.isArray(sceneDescription?.components)
                ? sceneDescription.components
                : []
        )
            .filter(
                (component) =>
                    component?.externalModel &&
                    !explicitKeys.has(PcbScene3dComponentKey.of(component))
            )
            .map((component) =>
                PcbScene3dModelPlacements.#companionPlacement(
                    component,
                    componentTurn
                )
            )
    }

    /**
     * Builds the placement of a model that is only named by a component row.
     * @param {{ designator?: string, componentKey?: string, componentIndex?: number, mountSide?: string, rotationDeg?: number, positionMil?: { x?: number, y?: number, z?: number }, body?: { sizeMil?: { height?: number } }, modelTransform?: object, externalModel?: object }} component Component row.
     * @param {1 | -1} componentTurn Sense of the rotation of component rows.
     * @returns {object}
     */
    static #companionPlacement(component, componentTurn) {
        const mountSide = String(component?.mountSide || 'top')
        const isBottom = mountSide.toLowerCase() === 'bottom'
        // The row states the center of the body. A model stands on the board,
        // half the height of the body below that center. The file does not say
        // how high it stands, so the seating rules have to find its lowest
        // plane.
        const halfHeight = Number(component?.body?.sizeMil?.height || 0) / 2

        return {
            designator: String(component?.designator || 'component'),
            ...(component?.componentKey
                ? { componentKey: component.componentKey }
                : {}),
            ...(Number.isInteger(component.componentIndex)
                ? { componentIndex: component.componentIndex }
                : {}),
            mountSide,
            rotationDeg: Number(component?.rotationDeg || 0) * componentTurn,
            positionMil: {
                x: Number(component?.positionMil?.x || 0),
                y: Number(component?.positionMil?.y || 0),
                z:
                    Number(component?.positionMil?.z || 0) +
                    (isBottom ? halfHeight : -halfHeight)
            },
            bodyPositionMil: { x: 0, y: 0 },
            bodyRotationDeg: 0,
            modelTransform: PcbScene3dModelPlacements.#modelTransform(
                component?.modelTransform
            ),
            externalModel: component.externalModel,
            seatOnBoard: true
        }
    }

    /**
     * Completes a model transform in its current or its legacy shape.
     * @param {{ rotationDeg?: object, offsetMil?: object, dxMil?: number, dyMil?: number, dzMil?: number, scale?: object } | null | undefined} modelTransform Model transform.
     * @returns {{ rotationDeg: { x: number, y: number, z: number }, offsetMil: { x: number, y: number, z: number }, scale: { x: number, y: number, z: number } }}
     */
    static #modelTransform(modelTransform) {
        const rotation = modelTransform?.rotationDeg || {}
        const offset = modelTransform?.offsetMil || {}
        const scale = modelTransform?.scale || {}

        return {
            rotationDeg: {
                x: Number(rotation.x || 0),
                y: Number(rotation.y || 0),
                z: Number(rotation.z || 0)
            },
            offsetMil: {
                x: Number(offset.x ?? modelTransform?.dxMil ?? 0),
                y: Number(offset.y ?? modelTransform?.dyMil ?? 0),
                z: Number(offset.z ?? modelTransform?.dzMil ?? 0)
            },
            scale: {
                x: Number(scale.x ?? 1) || 1,
                y: Number(scale.y ?? 1) || 1,
                z: Number(scale.z ?? 1) || 1
            }
        }
    }
}
