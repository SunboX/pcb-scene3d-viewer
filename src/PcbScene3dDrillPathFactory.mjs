/**
 * Builds reusable circular and slotted drill paths for the 3D PCB scene.
 */
export class PcbScene3dDrillPathFactory {
    static #PAD_HOLE_SHAPE_RECT = 1
    static #PAD_HOLE_SHAPE_SLOT = 2
    static #ARC_SEGMENTS = 12

    /**
     * Appends all board drill holes from pads and vias to one board shape.
     * @param {any} THREE
     * @param {any} shape
     * @param {{ pads?: any[], vias?: any[] }} detail
     * @param {(x: number, y: number) => { x: number, y: number }} normalizeBoardPoint
     * @returns {void}
     */
    static appendBoardDrills(THREE, shape, detail, normalizeBoardPoint) {
        for (const drillSpec of PcbScene3dDrillPathFactory.resolveBoardDrillSpecs(
            detail
        )) {
            const point = normalizeBoardPoint(drillSpec.x, drillSpec.y)
            const holePath = PcbScene3dDrillPathFactory.buildDrillPath(THREE, {
                ...drillSpec,
                x: point.x,
                y: point.y
            })
            if (!holePath) {
                continue
            }

            shape.holes.push(holePath)
        }
    }

    /**
     * Resolves deduped board-space drill specs from pads and vias.
     * @param {{ pads?: any[], vias?: any[] }} detail
     * @returns {{ x: number, y: number, diameter: number, width?: number, height?: number, shape?: 'circle' | 'pill' | 'rect', slotLength?: number | null, rotationDeg?: number | null }[]}
     */
    static resolveBoardDrillSpecs(detail) {
        const seen = new Set()
        const drillSpecs = [
            ...PcbScene3dDrillPathFactory.#resolveViaDrillSpecs(
                detail?.vias || []
            ),
            ...PcbScene3dDrillPathFactory.#resolvePadDrillSpecs(
                detail?.pads || []
            )
        ]
        const output = []

        for (const drillSpec of drillSpecs) {
            const key = PcbScene3dDrillPathFactory.drillKey(drillSpec)
            if (seen.has(key)) {
                continue
            }

            seen.add(key)
            output.push(drillSpec)
        }

        return output
    }

    /**
     * Tells whether a drill is round.
     * @param {{ diameter?: number, shape?: string, slotLength?: number | null }} drillSpec
     * @returns {boolean}
     */
    static isCircular(drillSpec) {
        const diameter = Number(drillSpec?.diameter || 0)
        const slotLength = Number(drillSpec?.slotLength || 0)

        return (
            diameter > 0 &&
            drillSpec?.shape !== 'rect' &&
            slotLength <= diameter + 0.001
        )
    }

    /**
     * Builds a key that tells round drills apart.
     * @param {{ x?: number, y?: number, holeDiameter?: number, diameter?: number, holeOffsetX?: number, holeOffsetY?: number }} drill Drill, or the pad or via that has it.
     * @returns {string}
     */
    static circleKey(drill) {
        return [
            Number(drill?.x || 0) + Number(drill?.holeOffsetX || 0),
            Number(drill?.y || 0) + Number(drill?.holeOffsetY || 0),
            drill?.holeDiameter || drill?.diameter
        ]
            .map(PcbScene3dDrillPathFactory.#steps)
            .join(':')
    }

    /**
     * Builds one local pad drill path centered on the pad origin.
     * @param {any} THREE
     * @param {{ holeDiameter?: number, holeWidth?: number, holeHeight?: number, holeShape?: number | null, holeSlotLength?: number | null, holeRotation?: number | null, rotation?: number | null }} pad
     * @returns {any | null}
     */
    static buildPadHolePath(THREE, pad) {
        const drillSpec = PcbScene3dDrillPathFactory.#resolvePadDrillSpec(pad)
        return drillSpec
            ? PcbScene3dDrillPathFactory.buildDrillPath(THREE, {
                  ...drillSpec,
                  x: 0,
                  y: 0,
                  rotationDeg:
                      drillSpec.shape === 'circle'
                          ? 0
                          : PcbScene3dDrillPathFactory.#normalizeAngle(
                                Number(drillSpec.rotationDeg || 0) -
                                    Number(pad?.rotation || 0)
                            )
              })
            : null
    }

    /**
     * Builds one local via drill path centered on the via origin.
     * @param {any} THREE
     * @param {{ holeDiameter?: number }} via
     * @returns {any | null}
     */
    static buildViaHolePath(THREE, via) {
        const holeDiameter = Number(via?.holeDiameter || 0)
        if (holeDiameter <= 0) {
            return null
        }

        return PcbScene3dDrillPathFactory.buildDrillPath(THREE, {
            x: 0,
            y: 0,
            diameter: holeDiameter,
            width: holeDiameter,
            height: holeDiameter,
            shape: 'circle',
            slotLength: null,
            rotationDeg: 0
        })
    }

    /**
     * Builds one drill path from a normalized drill descriptor.
     * @param {any} THREE
     * @param {{ x: number, y: number, diameter: number, width?: number, height?: number, shape?: 'circle' | 'pill' | 'rect', slotLength?: number | null, rotationDeg?: number | null }} drillSpec
     * @returns {any | null}
     */
    static buildDrillPath(THREE, drillSpec) {
        const diameter = Number(drillSpec?.diameter || 0)
        if (diameter <= 0) {
            return null
        }

        if (drillSpec?.shape === 'rect') {
            return PcbScene3dDrillPathFactory.#buildRectPath(THREE, drillSpec)
        }

        if (Number(drillSpec?.slotLength || 0) > diameter + 0.001) {
            return PcbScene3dDrillPathFactory.#buildSlotPath(THREE, drillSpec)
        }

        return PcbScene3dDrillPathFactory.#buildCirclePath(THREE, drillSpec)
    }

    /**
     * Resolves board-space via drill specs from normalized via detail.
     * @param {{ x?: number, y?: number, holeDiameter?: number }[]} vias
     * @returns {{ x: number, y: number, diameter: number, width: number, height: number, shape: 'circle', slotLength: null, rotationDeg: 0 }[]}
     */
    static #resolveViaDrillSpecs(vias) {
        return (vias || [])
            .map((via) => {
                const diameter = Number(via?.holeDiameter || 0)
                if (diameter <= 0) {
                    return null
                }

                return {
                    x: Number(via?.x || 0),
                    y: Number(via?.y || 0),
                    diameter,
                    width: diameter,
                    height: diameter,
                    shape: 'circle',
                    slotLength: null,
                    rotationDeg: 0
                }
            })
            .filter(Boolean)
    }

    /**
     * Resolves board-space pad drill specs from normalized pad detail.
     * @param {any[]} pads
     * @returns {{ x: number, y: number, diameter: number, width?: number, height?: number, shape?: 'circle' | 'pill' | 'rect', slotLength?: number | null, rotationDeg?: number | null }[]}
     */
    static #resolvePadDrillSpecs(pads) {
        return (pads || [])
            .map((pad) => {
                const drillSpec =
                    PcbScene3dDrillPathFactory.#resolvePadDrillSpec(pad)
                if (!drillSpec) {
                    return null
                }

                return {
                    ...drillSpec,
                    x: Number(pad?.x || 0) + Number(pad?.holeOffsetX || 0),
                    y: Number(pad?.y || 0) + Number(pad?.holeOffsetY || 0),
                    rotationDeg:
                        drillSpec.shape === 'circle'
                            ? 0
                            : PcbScene3dDrillPathFactory.#normalizeAngle(
                                  Number(drillSpec.rotationDeg || 0)
                              )
                }
            })
            .filter(Boolean)
    }

    /**
     * Resolves one pad-local drill spec when the pad is through-hole.
     * @param {{ holeDiameter?: number, holeWidth?: number, holeHeight?: number, holeShape?: number | null, holeSlotLength?: number | null, holeRotation?: number | null }} pad
     * @returns {{ diameter: number, width: number, height: number, shape: 'circle' | 'pill' | 'rect', slotLength?: number | null, rotationDeg?: number | null } | null}
     */
    static #resolvePadDrillSpec(pad) {
        const diameter = Number(pad?.holeDiameter || 0)
        if (diameter <= 0) {
            return null
        }

        const holeShape = Number(pad?.holeShape)
        const shape =
            holeShape === PcbScene3dDrillPathFactory.#PAD_HOLE_SHAPE_RECT
                ? 'rect'
                : holeShape === PcbScene3dDrillPathFactory.#PAD_HOLE_SHAPE_SLOT
                  ? 'pill'
                  : 'circle'
        const width = Number(pad?.holeWidth || diameter)
        const height = Number(pad?.holeHeight || diameter)
        const slotLength =
            shape === 'pill' && Number(pad?.holeSlotLength || 0) > diameter
                ? Number(pad?.holeSlotLength || 0)
                : null

        return {
            diameter,
            width,
            height,
            shape,
            slotLength,
            rotationDeg: Number(pad?.holeRotation ?? pad?.rotation ?? 0)
        }
    }

    /**
     * Builds one rotated rectangular drill path.
     * @param {any} THREE
     * @param {{ x: number, y: number, diameter: number, width?: number, height?: number, rotationDeg?: number | null }} drillSpec
     * @returns {any}
     */
    static #buildRectPath(THREE, drillSpec) {
        const halfWidth = Math.max(
            Number(drillSpec?.width || drillSpec?.diameter || 0) / 2,
            0.6
        )
        const halfHeight = Math.max(
            Number(drillSpec?.height || drillSpec?.diameter || 0) / 2,
            0.6
        )
        const rotationRad = (Number(drillSpec.rotationDeg || 0) * Math.PI) / 180
        const centerX = Number(drillSpec.x || 0)
        const centerY = Number(drillSpec.y || 0)
        const points = [
            { x: -halfWidth, y: -halfHeight },
            { x: halfWidth, y: -halfHeight },
            { x: halfWidth, y: halfHeight },
            { x: -halfWidth, y: halfHeight }
        ].map((point) =>
            PcbScene3dDrillPathFactory.#rotateAndTranslatePoint(
                point,
                rotationRad,
                centerX,
                centerY
            )
        )
        const path = new THREE.Path()
        path.moveTo(points[0].x, points[0].y)
        for (let index = 1; index < points.length; index += 1) {
            path.lineTo(points[index].x, points[index].y)
        }
        path.closePath()
        return path
    }

    /**
     * Builds one circular drill path.
     * @param {any} THREE
     * @param {{ x: number, y: number, diameter: number }} drillSpec
     * @returns {any}
     */
    static #buildCirclePath(THREE, drillSpec) {
        const radius = Math.max(Number(drillSpec.diameter || 0) / 2, 0.6)
        const path = new THREE.Path()
        const centerX = Number(drillSpec.x || 0)
        const centerY = Number(drillSpec.y || 0)

        path.moveTo(centerX + radius, centerY)
        path.absarc(centerX, centerY, radius, 0, Math.PI, false)
        path.absarc(centerX, centerY, radius, Math.PI, Math.PI * 2, false)
        path.closePath()
        return path
    }

    /**
     * Builds one slotted drill path as a rotated rounded rectangle.
     * @param {any} THREE
     * @param {{ x: number, y: number, diameter: number, width?: number, height?: number, shape?: string, slotLength?: number | null, rotationDeg?: number | null }} drillSpec
     * @returns {any}
     */
    static #buildSlotPath(THREE, drillSpec) {
        const points = PcbScene3dDrillPathFactory.#buildSlotPoints(drillSpec)
        const path = new THREE.Path()

        if (!points.length) {
            return path
        }

        path.moveTo(points[0].x, points[0].y)
        for (let index = 1; index < points.length; index += 1) {
            path.lineTo(points[index].x, points[index].y)
        }
        path.closePath()
        return path
    }

    /**
     * Builds one rotated slot outline as sampled points.
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }} drillSpec
     * @returns {{ x: number, y: number }[]}
     */
    static #buildSlotPoints(drillSpec) {
        const diameter = Math.max(Number(drillSpec.diameter || 0), 1.2)
        const radius = Math.max(diameter / 2, 0.6)
        const slotLength = Math.max(Number(drillSpec.slotLength || 0), diameter)
        const straightHalf = Math.max(slotLength / 2 - radius, 0)
        const rotationRad = (Number(drillSpec.rotationDeg || 0) * Math.PI) / 180
        const sampledPoints = []

        PcbScene3dDrillPathFactory.#appendArcPoints(
            sampledPoints,
            straightHalf,
            0,
            radius,
            -Math.PI / 2,
            Math.PI / 2
        )
        PcbScene3dDrillPathFactory.#appendArcPoints(
            sampledPoints,
            -straightHalf,
            0,
            radius,
            Math.PI / 2,
            (Math.PI * 3) / 2
        )

        return sampledPoints.map((point) =>
            PcbScene3dDrillPathFactory.#rotateAndTranslatePoint(
                point,
                rotationRad,
                Number(drillSpec.x || 0),
                Number(drillSpec.y || 0)
            )
        )
    }

    /**
     * Appends sampled points for one drill-cap arc.
     * @param {{ x: number, y: number }[]} points
     * @param {number} cx
     * @param {number} cy
     * @param {number} radius
     * @param {number} startAngle
     * @param {number} endAngle
     * @returns {void}
     */
    static #appendArcPoints(points, cx, cy, radius, startAngle, endAngle) {
        for (
            let index = 0;
            index <= PcbScene3dDrillPathFactory.#ARC_SEGMENTS;
            index += 1
        ) {
            const t = index / PcbScene3dDrillPathFactory.#ARC_SEGMENTS
            const angle = startAngle + (endAngle - startAngle) * t
            points.push({
                x: cx + Math.cos(angle) * radius,
                y: cy + Math.sin(angle) * radius
            })
        }
    }

    /**
     * Rotates one local point around the origin and translates it into place.
     * @param {{ x: number, y: number }} point
     * @param {number} rotationRad
     * @param {number} dx
     * @param {number} dy
     * @returns {{ x: number, y: number }}
     */
    static #rotateAndTranslatePoint(point, rotationRad, dx, dy) {
        const cos = Math.cos(rotationRad)
        const sin = Math.sin(rotationRad)

        return {
            x: point.x * cos - point.y * sin + dx,
            y: point.x * sin + point.y * cos + dy
        }
    }

    /**
     * Builds one stable dedupe key for a board drill.
     * @param {{ x: number, y: number, diameter: number, slotLength?: number | null, rotationDeg?: number | null }} drillSpec
     * @returns {string}
     */
    static drillKey(drillSpec) {
        const { x, y, diameter, width, height, slotLength, rotationDeg } =
            drillSpec
        return (
            [
                x,
                y,
                diameter,
                width || diameter,
                height || diameter,
                slotLength,
                rotationDeg
            ]
                .map(PcbScene3dDrillPathFactory.#steps)
                .join(':') +
            ':' +
            (drillSpec.shape || 'circle')
        )
    }

    /**
     * Counts a length or an angle in steps of 0.0001. Keys of whole numbers are
     * built many times faster than keys with four decimals.
     * @param {number | null | undefined} value Length in mil, or angle in degrees.
     * @returns {number}
     */
    static #steps(value) {
        return Math.round(Number(value || 0) * 10000)
    }

    /**
     * Normalizes one angle into the inclusive `[0, 360)` range.
     * @param {number} angleDeg
     * @returns {number}
     */
    static #normalizeAngle(angleDeg) {
        const normalized = Number(angleDeg || 0) % 360
        return normalized < 0 ? normalized + 360 : normalized
    }
}
