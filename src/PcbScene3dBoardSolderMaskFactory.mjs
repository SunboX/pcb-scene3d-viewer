import { PcbScene3dMaskEdge } from './PcbScene3dMaskEdge.mjs'
import { PcbScene3dBoardMaterialPalette } from './PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dBoardMaskOpenings } from './PcbScene3dBoardMaskOpenings.mjs'
import { PcbScene3dBoardShapeFactory } from './PcbScene3dBoardShapeFactory.mjs'
import { PcbScene3dLaminateCoverage } from './PcbScene3dLaminateCoverage.mjs'
import { PcbScene3dMaterialFinish } from './PcbScene3dMaterialFinish.mjs'
import { PcbScene3dShapeGeometryFactory } from './PcbScene3dShapeGeometryFactory.mjs'
import { PcbScene3dSurfaceStack } from './PcbScene3dSurfaceStack.mjs'

/** Renders the solder mask as a thin film above the drilled laminate. */
export class PcbScene3dBoardSolderMaskFactory {
    /**
     * Reuses the existing caps of a generated body when their footprint matches
     * the film. Only sides with exposed substrate need a separate cap.
     * @param {any} THREE Three.js namespace.
     * @param {any} mesh Board extrusion with mask, core and plated wall materials.
     * @param {object} scene Scene with one board contour.
     * @param {Function} normalize Board coordinate transform.
     */
    static applyToBoard(THREE, mesh, scene, normalize) {
        if (!mesh.geometry?.attributes?.position?.count) return
        const separate = new Set()
        let openings
        if (scene.boardAssemblyModel) {
            // Assembly films are separate even on faces without clearances.
            openings = {
                top: PcbScene3dBoardMaskOpenings.resolve(
                    scene.detail,
                    'top',
                    normalize
                ),
                bottom: PcbScene3dBoardMaskOpenings.resolve(
                    scene.detail,
                    'bottom',
                    normalize
                )
            }
            if (!openings.top.length && !openings.bottom.length) return
            separate.add('top')
            separate.add('bottom')
        } else {
            const shapes = [mesh.geometry.parameters.shapes].flat()
            openings = this.#addFilm(
                THREE,
                mesh,
                shapes,
                scene,
                normalize,
                '',
                separate
            )
        }
        const core = separate.size ? this.#addExposedCore(mesh) : 0
        this.#liftCaps(mesh.geometry, separate, core)
        PcbScene3dLaminateCoverage.apply(THREE, mesh.geometry, openings)
    }

    /**
     * A narrow recess receives less light than the open board edge. Attenuate
     * only its matte floor, preserving the edge hue in linear color space.
     * @param {any} mesh Generated substrate.
     * @returns {number} Material index for the exposed laminate.
     */
    static #addExposedCore(mesh) {
        const material = mesh.material[1].clone()
        material.color.multiplyScalar(0.3)
        material.roughness = 0.82
        return mesh.material.push(material) - 1
    }

    /**
     * Board assemblies keep independent front and back materials.
     * @param {any} THREE Three.js namespace.
     * @param {object} scene Scene description.
     * @param {(x:number, y:number) => {x:number, y:number}} [normalize] Scene transform.
     * @returns {any} Assembly mask group.
     */
    static buildGroup(THREE, scene, normalize = (x, y) => ({ x, y })) {
        const group = new THREE.Group()
        group.name = 'board-solder-mask'
        const hasBoardAssemblyModel = Boolean(scene?.boardAssemblyModel)
        if (
            !hasBoardAssemblyModel ||
            !PcbScene3dBoardMaterialPalette.isGeneratedBodyVisible({
                hasBoardAssemblyModel
            })
        ) {
            return group
        }
        const board = scene?.board || {}
        const contours = board.contours?.filter(Boolean) || []
        if (!contours.length) contours.push(board)
        contours.forEach((contour, index) => {
            const piece = { ...board, ...contour, contours: [] }
            const shapes = PcbScene3dBoardShapeFactory.buildShapes(
                THREE,
                piece,
                scene.detail,
                normalize
            )
            const suffix = contours.length === 1 ? '' : '-' + (index + 1)
            this.#addFilm(
                THREE,
                group,
                shapes,
                { ...scene, board: piece },
                normalize,
                suffix
            )
        })
        return group
    }

    /**
     * Builds each side from the same drilled contour as the board. The two
     * films share their geometry unless the design opens one of the masks.
     * @param {any} THREE Three.js namespace.
     * @param {any} target Board mesh or assembly mask group.
     * @param {any[]} shapes Substrate shapes.
     * @param {object} scene Scene with one contour.
     * @param {Function} normalize Scene transform.
     * @param {string} suffix Contour name suffix.
     * @param {Set<string>} [separate] Collect sides needing their own cap on generated boards.
     * @returns {object} The same face openings in local board coordinates for the laminate edge.
     */
    static #addFilm(THREE, target, shapes, scene, normalize, suffix, separate) {
        const half = Number(scene.board?.thicknessMil || 0) / 2
        const bySide = {}
        let rimMaterial
        let sharedRim
        let sharedCap
        for (const side of ['top', 'bottom']) {
            const sign = side === 'top' ? 1 : -1
            const name = 'board-solder-mask-' + side + suffix
            const openings = PcbScene3dBoardMaskOpenings.resolve(
                scene.detail,
                side,
                normalize
            )
            bySide[side] = openings
            const surface = PcbScene3dBoardShapeFactory.maskShapes(
                THREE,
                shapes,
                openings
            )
            const material = separate
                ? target.material[0]
                : this.#buildMaterial(
                      THREE,
                      scene.board,
                      sign === 1 ? THREE.FrontSide : THREE.BackSide,
                      scene.sourceFormat
                  )
            rimMaterial ??= material
            let parent = target
            if (!separate || openings.length) {
                separate?.add(side)
                if (!surface.length) continue
                const geometry =
                    (!openings.length && sharedCap) ||
                    PcbScene3dShapeGeometryFactory.flat(
                        THREE,
                        surface,
                        PcbScene3dBoardShapeFactory.curveSegments
                    )
                if (!openings.length) sharedCap = geometry
                parent = new THREE.Mesh(geometry, material)
                parent.name = name
                parent.position.z = sign * (half + PcbScene3dSurfaceStack.mask)
                target.add(parent)
            }

            const rim =
                (!openings.length && sharedRim) ||
                this.#rimGeometry(THREE, surface)
            if (!openings.length) sharedRim = rim
            const edge = new THREE.Mesh(rim, rimMaterial)
            edge.name = name + '-rim'
            // Wall normals face outwards on both sides. Only the cap needs
            // a BackSide material when reflecting a lower assembly rim.
            edge.scale.z = sign
            edge.position.z =
                sign * half - (parent === target ? 0 : parent.position.z)
            parent.add(edge)
            const taper = PcbScene3dMaskEdge.build(
                THREE,
                shapes,
                openings,
                material,
                sign
            )
            if (taper) {
                taper.position.z = edge.position.z
                parent.add(taper)
            }
        }
        return bySide
    }

    /**
     * Both extrusion implementations store each cap pair as equal blocks of
     * bottom then top triangles in group zero. Bare faces use the core finish.
     * The separate wall groups keep their original height and plating.
     * @param {any} geometry Fresh non-indexed board extrusion.
     * @param {Set<string>} separate Faces with their own mask sheet.
     * @param {number} core Material for the exposed laminate.
     */
    static #liftCaps(geometry, separate, core) {
        const positions = geometry.attributes.position.array
        const groups = geometry.groups
        geometry.clearGroups()
        for (const group of groups) {
            if (group.materialIndex !== 0) {
                geometry.addGroup(group.start, group.count, group.materialIndex)
                continue
            }
            if (separate.size !== 1) {
                geometry.addGroup(group.start, group.count, core)
                if (separate.size === 2) continue
            }
            const count = group.count / 2
            for (const side of ['bottom', 'top']) {
                const sign = side === 'top' ? 1 : -1
                const start = group.start + (sign > 0 ? count : 0)
                const bare = separate.has(side)
                if (separate.size === 1)
                    geometry.addGroup(start, count, bare ? core : 0)
                if (!bare) {
                    const rise = sign * PcbScene3dSurfaceStack.mask
                    for (
                        let i = 3 * start + 2;
                        i < (start + count) * 3;
                        i += 3
                    ) {
                        positions[i] += rise
                    }
                }
            }
        }
        geometry.attributes.position.needsUpdate = true
    }

    /**
     * Closes the outer edge, aperture edges and drill mouths without
     * triangulating the board a second time. Winding is opposite for holes.
     * @param {any} THREE Three.js namespace.
     * @param {any[]} shapes Mask outlines and holes.
     * @returns {any} One reusable strip of side walls.
     */
    static #rimGeometry(THREE, shapes) {
        const rings = []
        let edges = 0
        for (const shape of shapes) {
            for (const path of [shape, ...shape.holes]) {
                const ring = path.getPoints(
                    PcbScene3dBoardShapeFactory.curveSegments
                )
                if (ring.length < 3) continue
                if (ring[0].equals(ring.at(-1))) ring.pop()
                if (THREE.ShapeUtils.isClockWise(ring) === (path === shape))
                    ring.reverse()
                rings.push(ring)
                edges += ring.length
            }
        }
        const positions = new Float32Array(edges * 12)
        const normals = new Float32Array(edges * 12)
        const indices = new Uint32Array(edges * 6)
        const h = PcbScene3dSurfaceStack.mask
        let index = 0
        for (const ring of rings) {
            let a = ring.at(-1)
            for (const b of ring) {
                const dx = b.x - a.x
                const dy = b.y - a.y
                const length = Math.hypot(dx, dy)
                if (length > 1e-8) {
                    const first = index * 4
                    positions.set(
                        [a.x, a.y, 0, b.x, b.y, 0, b.x, b.y, h, a.x, a.y, h],
                        index * 12
                    )
                    for (let vertex = first; vertex < first + 4; vertex++) {
                        normals[3 * vertex] = dy / length
                        normals[3 * vertex + 1] = -dx / length
                    }
                    indices.set(
                        [
                            first,
                            first + 1,
                            first + 2,
                            first,
                            first + 2,
                            first + 3
                        ],
                        index * 6
                    )
                    index++
                }
                a = b
            }
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.BufferAttribute(positions.subarray(0, index * 12), 3)
        )
        geometry.setAttribute(
            'normal',
            new THREE.BufferAttribute(normals.subarray(0, index * 12), 3)
        )
        geometry.setIndex(
            new THREE.BufferAttribute(indices.subarray(0, index * 6), 1)
        )
        return geometry
    }

    /**
     * Builds the solder-mask material.
     * @param {any} THREE Three.js namespace.
     * @param {{ surfaceColor?: number }} board Board metadata.
     * @param {number} side Rendered material side.
     * @param {string | undefined} sourceFormat Scene source format.
     * @returns {any}
     */
    static #buildMaterial(THREE, board, side, sourceFormat) {
        return new THREE.MeshStandardMaterial({
            color: PcbScene3dBoardMaterialPalette.resolveBoardSurfaceColor(
                board,
                {
                    hasBoardAssemblyModel: true,
                    sourceFormat
                }
            ),
            ...PcbScene3dMaterialFinish.semiMatteSolderMaskProperties(),
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            side
        })
    }
}
