import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dCopperFactory } from '../src/PcbScene3dCopperFactory.mjs'
import { PcbScene3dMaskCoveredCopperMaterial } from '../src/PcbScene3dMaskCoveredCopperMaterial.mjs'
import * as THREE from 'three'

/**
 * Finds a scene object by name.
 * @param {any} root Root object.
 * @param {string} name Object name.
 * @returns {any | null}
 */
function findObjectByName(root, name) {
    let found = null
    root.traverse?.((child) => {
        if (!found && child.name === name) {
            found = child
        }
    })
    return found
}

/**
 * Resolves bounds for a packed XYZ position array.
 * @param {ArrayLike<number>} positions Position buffer.
 * @returns {{ minZ: number, maxZ: number }}
 */
function resolveZBounds(positions) {
    let minZ = Infinity
    let maxZ = -Infinity
    for (let index = 2; index < positions.length; index += 3) {
        minZ = Math.min(minZ, Number(positions[index]))
        maxZ = Math.max(maxZ, Number(positions[index]))
    }
    return { minZ, maxZ }
}

/**
 * Resolves distinct rounded Z planes from a packed XYZ position array.
 * @param {ArrayLike<number>} positions Position buffer.
 * @returns {Set<string>}
 */
function resolveZPlanes(positions) {
    const planes = new Set()
    for (let index = 2; index < positions.length; index += 3) {
        planes.add(Number(positions[index]).toFixed(4))
    }
    return planes
}

/**
 * Checks whether one triangle spans more than one Z plane.
 * @param {ArrayLike<number>} positions Position buffer.
 * @returns {boolean}
 */
function hasMixedZTriangle(positions) {
    for (let index = 0; index < positions.length; index += 9) {
        const zValues = [
            positions[index + 2],
            positions[index + 5],
            positions[index + 8]
        ]
        if (Math.max(...zValues) - Math.min(...zValues) > 0.001) {
            return true
        }
    }
    return false
}

/**
 * Resolves one RGB channel tuple from a hex color.
 * @param {number} color Hex color.
 * @returns {{ red: number, green: number, blue: number }}
 */
function resolveRgb(color) {
    return {
        red: (color >> 16) & 255,
        green: (color >> 8) & 255,
        blue: color & 255
    }
}

/**
 * Resolves the dominant RGB channel name.
 * @param {number} color Hex color.
 * @returns {'red' | 'green' | 'blue'}
 */
function resolveDominantChannel(color) {
    const rgb = resolveRgb(color)
    return Object.entries(rgb).sort((left, right) => right[1] - left[1])[0][0]
}

/**
 * Measures RGB distance between two hex colors.
 * @param {number} first First hex color.
 * @param {number} second Second hex color.
 * @returns {number}
 */
function colorDistance(first, second) {
    const firstRgb = resolveRgb(first)
    const secondRgb = resolveRgb(second)

    return Math.hypot(
        firstRgb.red - secondRgb.red,
        firstRgb.green - secondRgb.green,
        firstRgb.blue - secondRgb.blue
    )
}

/**
 * Verifies that mask-covered copper keeps the solder-mask palette dominant.
 * @param {number} color Covered-copper color.
 * @param {number} solderMaskColor Solder-mask color.
 * @param {number} exposedCopperColor Exposed-copper color.
 * @returns {void}
 */
function assertMaskDominantCoveredColor(
    color,
    solderMaskColor,
    exposedCopperColor
) {
    assert.equal(
        resolveDominantChannel(color),
        resolveDominantChannel(solderMaskColor)
    )
    assert.ok(
        colorDistance(color, solderMaskColor) <
            colorDistance(color, exposedCopperColor)
    )
    const rgb = resolveRgb(color)
    assert.ok(rgb.red / Math.max(rgb.green, 1) < 0.72)
}

/**
 * Verifies that broad covered copper pours remain visible through solder mask.
 * @param {number} color Covered-copper fill color.
 * @param {number} solderMaskColor Solder-mask color.
 * @returns {void}
 */
function assertVisibleCoveredPourColor(color, solderMaskColor) {
    assert.ok(colorDistance(color, solderMaskColor) >= 10)
}

/**
 * Verifies that non-green solder mask palettes do not inherit the green tint.
 * @param {number} color Covered-copper color.
 * @param {number} solderMaskColor Solder-mask color.
 * @returns {void}
 */
function assertKeepsMaskHue(color, solderMaskColor) {
    assert.equal(
        resolveDominantChannel(color),
        resolveDominantChannel(solderMaskColor)
    )
    assert.ok(colorDistance(color, solderMaskColor) < 70)
}

test('neutral and mixed masks retain their hue across the covered copper', () => {
    for (const mask of [0, 0x888888, 0xffffff, 0x009999, 0xeeee00, 0xaa00aa]) {
        const material = PcbScene3dMaskCoveredCopperMaterial.build(THREE, {
            solderMaskColor: mask
        })
        const color = material.color.getHex()
        const original = Object.values(resolveRgb(mask))
        const rendered = Object.values(resolveRgb(color))
        for (const [i, channel] of original.entries()) {
            assert.equal(rendered[i], rendered[original.indexOf(channel)])
        }
        assert.ok(colorDistance(mask, color) < 36)
    }
    const slightlyGreen =
        PcbScene3dMaskCoveredCopperMaterial.resolveColor(0x009a99)
    const slightlyBlue =
        PcbScene3dMaskCoveredCopperMaterial.resolveColor(0x00999a)
    assert.ok(colorDistance(slightlyGreen, slightlyBlue) < 5)
})

test('a covered trace inside a pour shares its finish and relief', () => {
    const solderMaskColor = 0x2a5f27
    const exposedCopperColor = 0xd9a61d
    const group = PcbScene3dCopperFactory.buildMaskCoveredGroup(
        THREE,
        {
            tracks: [
                {
                    x1: 10,
                    y1: 25,
                    x2: 70,
                    y2: 25,
                    width: 12,
                    layerId: 1
                }
            ],
            arcs: [],
            fills: [
                {
                    layerId: 1,
                    points: [
                        { x: 0, y: 0 },
                        { x: 80, y: 0 },
                        { x: 80, y: 50 },
                        { x: 0, y: 50 }
                    ]
                }
            ]
        },
        5,
        -5,
        (x, y) => ({ x, y }),
        { solderMaskColor }
    )

    const trackMesh = findObjectByName(group, 'mask-covered-copper-tracks')
    const fillMesh = findObjectByName(group, 'mask-covered-copper-fills')
    const trackBounds = resolveZBounds(
        trackMesh.geometry.attributes.position.array
    )
    const fillBounds = resolveZBounds(
        fillMesh.geometry.attributes.position.array
    )

    assert.equal(trackMesh.material, fillMesh.material)
    assertMaskDominantCoveredColor(
        fillMesh.material.color.getHex(),
        solderMaskColor,
        exposedCopperColor
    )
    assertVisibleCoveredPourColor(
        fillMesh.material.color.getHex(),
        solderMaskColor
    )
    assert.deepEqual(trackBounds, fillBounds)
    assert.equal(trackMesh.renderOrder, fillMesh.renderOrder)
})

test('masked strokes crossing a pour on either side leave one uniform surface', () => {
    const onBoth = (item) => [1, 32].map((layerId) => ({ ...item, layerId }))
    const group = PcbScene3dCopperFactory.buildMaskCoveredGroup(
        THREE,
        {
            tracks: onBoth({ x1: -40, y1: 20, x2: 40, y2: 20, width: 10 }),
            arcs: onBoth({
                x: 30,
                y: 30,
                radius: 8,
                startAngle: 0,
                endAngle: 180,
                width: 5
            }),
            fills: onBoth({
                points: [
                    [0, 0],
                    [80, 0],
                    [80, 50],
                    [0, 50]
                ]
            }),
            copperTexts: onBoth({
                x: 50,
                y: 20,
                value: 'R',
                sizeX: 10,
                sizeY: 10,
                thickness: 2
            })
        },
        30.05,
        -30.05,
        (x, y) => ({ x, y }),
        { solderMaskColor: 0xa01820 }
    )
    group.updateMatrixWorld(true)
    assert.equal(group.children.length, 2)
    for (const [i, sign] of [1, -1].entries()) {
        const face = group.children[i]
        assert.equal(face.children.length, 4)
        const fill = face.getObjectByName('mask-covered-copper-fills')
        const z = resolveZBounds(fill.geometry.attributes.position.array).maxZ
        assert.equal(fill.material.polygonOffset, false)
        assertKeepsMaskHue(fill.material.color.getHex(), 0xa01820)
        for (const mesh of face.children) {
            assert.equal(mesh.material, fill.material)
            assert.equal(mesh.renderOrder, fill.renderOrder)
            assert.equal(
                resolveZBounds(mesh.geometry.attributes.position.array).maxZ,
                z
            )
        }
        // Sample plain track, the overlap, then uninterrupted pour.
        for (const x of [-10, 10, 76]) {
            const hits = new THREE.Raycaster(
                new THREE.Vector3(x, 21, sign * 60),
                new THREE.Vector3(0, 0, -sign)
            ).intersectObject(face, true)
            assert.equal(hits.length, x === 10 ? 2 : 1)
            for (const { point, normal } of hits) {
                assert.ok(Math.abs(point.z * sign - z) < 1e-6)
                assert.equal(Math.abs(normal.z), 1)
            }
        }
    }
})

test('PcbScene3dCopperFactory keeps blue mask-covered copper in the blue palette', () => {
    const solderMaskColor = 0x17396b
    const group = PcbScene3dCopperFactory.buildMaskCoveredGroup(
        THREE,
        {
            tracks: [
                {
                    x1: 10,
                    y1: 25,
                    x2: 70,
                    y2: 25,
                    width: 12,
                    layerId: 1
                }
            ],
            arcs: [],
            fills: [
                {
                    layerId: 1,
                    points: [
                        { x: 0, y: 0 },
                        { x: 80, y: 0 },
                        { x: 80, y: 50 },
                        { x: 0, y: 50 }
                    ]
                }
            ]
        },
        5,
        -5,
        (x, y) => ({ x, y }),
        { solderMaskColor }
    )

    const trackMesh = findObjectByName(group, 'mask-covered-copper-tracks')
    const fillMesh = findObjectByName(group, 'mask-covered-copper-fills')

    assertKeepsMaskHue(trackMesh.material.color.getHex(), solderMaskColor)
    assertKeepsMaskHue(fillMesh.material.color.getHex(), solderMaskColor)
    assertVisibleCoveredPourColor(
        fillMesh.material.color.getHex(),
        solderMaskColor
    )
})

test('PcbScene3dCopperFactory renders mask-covered pours with raised perimeter walls', () => {
    const group = PcbScene3dCopperFactory.buildMaskCoveredGroup(
        THREE,
        {
            tracks: [],
            arcs: [],
            fills: [
                {
                    layerId: 1,
                    points: [
                        { x: 0, y: 0 },
                        { x: 120, y: 0 },
                        { x: 120, y: 80 },
                        { x: 0, y: 80 }
                    ],
                    holes: [
                        [
                            { x: 40, y: 30 },
                            { x: 70, y: 30 },
                            { x: 70, y: 50 },
                            { x: 40, y: 50 }
                        ]
                    ]
                }
            ]
        },
        5,
        -5,
        (x, y) => ({ x, y }),
        { solderMaskColor: 0x2a5f27 }
    )

    const fillMesh = findObjectByName(group, 'mask-covered-copper-fills')
    const positions = fillMesh.geometry.attributes.position.array

    assert.ok(fillMesh)
    assert.equal(resolveZPlanes(positions).size, 2)
    assert.equal(hasMixedZTriangle(positions), true)
    const { minZ, maxZ } = resolveZBounds(positions)
    const normals = fillMesh.geometry.attributes.normal.array
    for (let i = 2; i < positions.length; i += 9) {
        const heights = [positions[i], positions[i + 3], positions[i + 6]]
        assert.ok(heights.includes(maxZ))
        for (const [corner, height] of heights.entries()) {
            const nz = normals[i + corner * 3]
            if (!heights.includes(minZ)) assert.equal(nz, 1)
            else if (height === minZ) assert.equal(Math.abs(nz), 0)
            else assert.equal(nz, Math.fround(0.8))
        }
    }
})

test('PcbScene3dCopperFactory renders mask-covered traces as raised relief', () => {
    const group = PcbScene3dCopperFactory.buildMaskCoveredGroup(
        THREE,
        {
            tracks: [
                {
                    x1: 0,
                    y1: 0,
                    x2: 120,
                    y2: 40,
                    width: 20,
                    layerId: 1
                }
            ],
            arcs: [],
            fills: []
        },
        5,
        -5,
        (x, y) => ({ x, y }),
        { solderMaskColor: 0x2a5f27 }
    )

    const trackMesh = findObjectByName(group, 'mask-covered-copper-tracks')
    const positions = trackMesh.geometry.attributes.position.array

    assert.ok(trackMesh)
    assert.equal(resolveZPlanes(positions).size, 2)
    assert.equal(hasMixedZTriangle(positions), true)
})
