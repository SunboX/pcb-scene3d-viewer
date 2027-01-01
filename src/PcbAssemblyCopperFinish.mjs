import { PcbAssemblyDrilledStrokeOutline } from './PcbAssemblyDrilledStrokeOutline.mjs'
import { PcbAssemblyFillGeometryResolver } from './PcbAssemblyFillGeometryResolver.mjs'
import { PcbAssemblyOpenings } from './PcbAssemblyOpenings.mjs'
import { PcbAssemblyPadMeshBuilder } from './PcbAssemblyPadMeshBuilder.mjs'
import { PcbAssemblyTextMeshBuilder } from './PcbAssemblyTextMeshBuilder.mjs'
import { PcbAssemblyViaMeshBuilder } from './PcbAssemblyViaMeshBuilder.mjs'
import { PcbScene3dBoardMaskOpenings } from './PcbScene3dBoardMaskOpenings.mjs'
import { PcbScene3dCopperDetailFilter } from './PcbScene3dCopperDetailFilter.mjs'
import { PcbScene3dCopperLayerFilter } from './PcbScene3dCopperLayerFilter.mjs'
import { PcbScene3dPadOutline } from './PcbScene3dPadOutline.mjs'
import { PcbScene3dViaLayerSpan } from './PcbScene3dViaLayerSpan.mjs'

/**
 * Tells copper under the solder mask from bare copper, by the rules of the 3D
 * view. All copper of a face has the same height, so a covered shape gives way
 * to the bare pads and keeps its metal color within openings of the mask.
 *
 * @typedef {import('./PcbAssemblyAreaCut.mjs').Area} Area
 * @typedef {{ suffix: string, color: number[], openings: Pick<PcbAssemblyOpenings, 'cut'> }} CutPart Piece of a shape in one color: what its name adds to that of the shape, and the cutter for its builder.
 * @typedef {{ bodies: PcbAssemblyOpenings, openings: PcbAssemblyOpenings, vias: PcbAssemblyOpenings }} BarePlaces Bare shapes with a body of their own, openings of the mask around them, and covered vias.
 */
export class PcbAssemblyCopperFinish {
    static #SIDES = ['top', 'bottom']

    /** @type {import('./PcbAssemblyBoardPalette.mjs').PcbAssemblyBoardPalette} */
    #palette

    /** @type {number[]} */
    #copper

    /** @type {boolean} */
    #hasMask

    /** @type {Set<object>} */
    #covered = new Set()

    /** @type {{ top: BarePlaces, bottom: BarePlaces } | null} */
    #bare = null

    /**
     * @param {object} sceneDescription Prepared scene description.
     * @param {import('./PcbAssemblyBoardPalette.mjs').PcbAssemblyBoardPalette} palette Colors by face and layer.
     * @param {number[]} copper Color of bare copper.
     */
    constructor(sceneDescription, palette, copper) {
        const detail = sceneDescription?.detail || {}
        const visible = PcbScene3dCopperDetailFilter.resolve(sceneDescription)
        this.#palette = palette
        this.#copper = copper
        // Without any statement on the mask the view shows all copper as it is.
        this.#hasMask = Boolean(sceneDescription?.detail) && visible !== detail
        if (!this.#hasMask) return

        const covered =
            PcbScene3dCopperDetailFilter.resolveCoveredByMask(sceneDescription)
        for (const list of [
            ...Object.values(covered),
            PcbScene3dCopperDetailFilter.resolveCoveredStandaloneVias(
                sceneDescription
            )
        ]) {
            for (const item of list) this.#covered.add(item)
        }
        // Letters of the mask layer can open copper letters at their place.
        for (const text of visible.copperTexts) this.#covered.delete(text)
        this.#bare = this.#barePlaces(detail)
    }

    /**
     * Divides a track, an arc, or a fill into its own body and what shows of it
     * in openings of the mask. Bare bodies take the place of covered ones.
     * @param {object} item Copper primitive.
     * @param {'top' | 'bottom'} side Board face.
     * @param {'tracks' | 'fills'} role Kind of copper.
     * @param {Area[]} areas What the holes leave of the shape.
     * @returns {{ areas: Area[], color: number[], bare: Area[] }}
     */
    divide(item, side, role, areas) {
        if (!areas.length || !this.#covered.has(item)) {
            return { areas, color: this.#plain(side, role), bare: [] }
        }

        const { outside, inside } = this.#split(side, areas)
        return {
            areas: outside,
            color: this.#palette.covered(side, role, areas[0].outer),
            bare: inside
        }
    }

    /**
     * Divides a copper text.
     * @param {object} text Copper text.
     * @param {'top' | 'bottom'} side Board face.
     * @param {Pick<PcbAssemblyOpenings, 'cut'>} holes Cutter of the holes of this face.
     * @returns {CutPart[]}
     */
    textParts(text, side, holes) {
        return this.#covered.has(text)
            ? this.#cutParts(text, side, holes)
            : [
                  {
                      suffix: '',
                      color: this.#plain(side, 'tracks'),
                      openings: holes
                  }
              ]
    }

    /**
     * Divides one face of a pad. Bare pads can lie on a covered one.
     * @param {object} pad Pad primitive.
     * @param {'top' | 'bottom'} side Board face.
     * @param {Pick<PcbAssemblyOpenings, 'cut'>} holes Cutter of the holes of this face.
     * @returns {CutPart[]}
     */
    padParts(pad, side, holes) {
        return this.#bare && PcbAssemblyCopperFinish.#isClosed(pad, side)
            ? this.#cutParts(pad, side, holes)
            : [{ suffix: '', color: this.#copper, openings: holes }]
    }

    /**
     * Divides a via at half of its height if its two faces differ in color.
     * @param {object} via Via primitive.
     * @param {number} height Height in mils.
     * @returns {{ suffix: string, color: number[], height: number, z: number }[]}
     */
    viaParts(via, height) {
        const [top, bottom] = PcbAssemblyCopperFinish.#SIDES.map((side) =>
            this.#isViaCovered(via, side)
                ? this.#palette.covered(
                      side,
                      'tracks',
                      PcbAssemblyCopperFinish.#placeOf(via)
                  )
                : this.#copper
        )
        if (top.every((channel, index) => channel === bottom[index])) {
            return [{ suffix: '', color: top, height, z: 0 }]
        }

        return [
            { suffix: '-top', color: top, height: height / 2, z: height / 4 },
            {
                suffix: '-bottom',
                color: bottom,
                height: height / 2,
                z: -height / 4
            }
        ]
    }

    /**
     * Returns a cutter for the covered piece of a shape and one for its bare
     * piece.
     * @param {{ x?: number, y?: number }} item Copper primitive.
     * @param {'top' | 'bottom'} side Board face.
     * @param {Pick<PcbAssemblyOpenings, 'cut'>} holes Cutter of the holes of this face.
     * @returns {CutPart[]}
     */
    #cutParts(item, side, holes) {
        const split = (areas) => this.#split(side, holes.cut(areas))
        return [
            {
                suffix: '',
                color: this.#palette.covered(
                    side,
                    'tracks',
                    PcbAssemblyCopperFinish.#placeOf(item)
                ),
                openings: { cut: (areas) => split(areas).outside }
            },
            {
                suffix: '-bare',
                color: this.#copper,
                openings: { cut: (areas) => split(areas).inside }
            }
        ]
    }

    /**
     * Divides areas at the openings of the mask. Bare bodies take the place of
     * covered ones. A covered via that lies partly in an opening takes the
     * place of the bare piece, so that no two colors share one surface.
     * @param {'top' | 'bottom'} side Board face.
     * @param {Area[]} areas Areas of covered copper.
     * @returns {{ outside: Area[], inside: Area[] }}
     */
    #split(side, areas) {
        const { bodies, openings, vias } = this.#bare[side]
        const { outside, inside } = openings.split(bodies.cut(areas))
        return { outside, inside: inside.length ? vias.cut(inside) : inside }
    }

    /**
     * Resolves the color of copper that no mask covers. Scenes without a mask
     * follow the colors that a caller chose for their tracks and fills.
     * @param {'top' | 'bottom'} side Board face.
     * @param {'tracks' | 'fills'} role Kind of copper.
     * @returns {number[]}
     */
    #plain(side, role) {
        return (!this.#hasMask && this.#palette[side][role]) || this.#copper
    }

    /**
     * Tells whether the mask covers a via on one face. The wall of a plated
     * hole belongs to its pad.
     * @param {object} via Via primitive.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    #isViaCovered(via, side) {
        return (
            !via?.barrelOnly &&
            this.#covered.has(via) &&
            via[side === 'bottom' ? 'isTentingBottom' : 'isTentingTop'] !==
                false
        )
    }

    /**
     * Finds the bare places of both faces.
     * @param {object} detail Scene detail.
     * @returns {{ top: BarePlaces, bottom: BarePlaces }}
     */
    #barePlaces(detail) {
        return Object.fromEntries(
            PcbAssemblyCopperFinish.#SIDES.map((side) => {
                const bodies = this.#openShapes(detail, side)
                const openings = PcbAssemblyCopperFinish.#maskLoops(
                    { maskOpenings: detail.maskOpenings },
                    side
                )
                for (const pad of detail.pads || []) {
                    if (PcbAssemblyCopperFinish.#isClosed(pad, side)) continue

                    const loops = PcbAssemblyCopperFinish.#maskLoops(
                        { pads: [pad] },
                        side
                    )
                    // An opening reaches past its pad and holds all of it.
                    if (loops.length) openings.push(...loops)
                    else {
                        bodies.push(
                            ...PcbAssemblyPadMeshBuilder.loops(pad, side)
                        )
                    }
                }
                const vias = []
                for (const via of detail.vias || []) {
                    if (
                        via?.barrelOnly ||
                        !PcbScene3dViaLayerSpan.reachesSide(via, side)
                    ) {
                        continue
                    }
                    if (this.#isViaCovered(via, side)) {
                        vias.push(PcbAssemblyViaMeshBuilder.loop(via))
                        continue
                    }
                    openings.push(
                        PcbAssemblyViaMeshBuilder.loop(via),
                        ...PcbAssemblyCopperFinish.#maskLoops(
                            { vias: [via] },
                            side
                        )
                    )
                }
                return [
                    side,
                    {
                        bodies: new PcbAssemblyOpenings(bodies),
                        openings: new PcbAssemblyOpenings(openings),
                        vias: new PcbAssemblyOpenings(vias)
                    }
                ]
            })
        )
    }

    /**
     * Returns the outlines of the bare tracks, arcs, fills, and letters.
     * @param {object} detail Scene detail.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {number[][][]}
     */
    #openShapes(detail, side) {
        const isOpen = (item) =>
            !this.#covered.has(item) &&
            (PcbScene3dCopperLayerFilter.hasLayer(item)
                ? PcbScene3dCopperLayerFilter.side(item)
                : 'top') === side
        const open = (list) => (list || []).filter(isOpen)
        const areas = [
            ...open(detail.tracks).flatMap((track) =>
                PcbAssemblyDrilledStrokeOutline.track(track)
            ),
            ...open(detail.arcs).flatMap((arc) =>
                PcbAssemblyDrilledStrokeOutline.arc(arc)
            ),
            ...[...open(detail.fills), ...open(detail.polygons)].flatMap(
                (fill) => PcbAssemblyFillGeometryResolver.resolveAll(fill)
            )
        ]
        for (const text of open(detail.copperTexts)) {
            PcbAssemblyTextMeshBuilder.build('', text, 0, 1, undefined, {
                cut: (letters) => {
                    areas.push(...letters)
                    return letters
                }
            })
        }
        return PcbScene3dPadOutline.polygons(
            areas.map(({ outer, holes }) => [outer, ...holes])
        )
    }

    /**
     * Returns the place that a primitive states.
     * @param {{ x?: number, y?: number }} item Copper primitive.
     * @returns {number[][]} One point.
     */
    static #placeOf(item) {
        return [[Number(item?.x || 0), Number(item?.y || 0)]]
    }

    /**
     * Returns the openings of the mask that were drawn or reach past pads or
     * vias.
     * @param {{ pads?: object[], vias?: object[], maskOpenings?: object[] }} detail Pads, vias, or drawn openings.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {number[][][]}
     */
    static #maskLoops(detail, side) {
        return PcbScene3dBoardMaskOpenings.resolve(detail, side).map(
            ({ points }) => points.map(({ x, y }) => [x, y])
        )
    }

    /**
     * Tells whether the mask has no opening over a pad.
     * @param {object} pad Pad primitive.
     * @param {'top' | 'bottom'} side Board face.
     * @returns {boolean}
     */
    static #isClosed(pad, side) {
        return (
            pad?.[
                side === 'bottom'
                    ? 'hasBottomSolderMaskOpening'
                    : 'hasTopSolderMaskOpening'
            ] === false
        )
    }
}
