import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dDrillVoidFactory } from '../src/PcbScene3dDrillVoidFactory.mjs'
import * as THREE from 'three'

/**
 * Filters direct group children by geometry type.
 * @param {any} group Source group.
 * @param {string} type Geometry type.
 * @returns {any[]}
 */
function childrenByGeometryType(group, type) {
    return group.children.filter((child) => child.geometry?.type === type)
}

/**
 * Filters direct group children by object name.
 * @param {any} group Source group.
 * @param {string} name Object name.
 * @returns {any[]}
 */
function childrenByName(group, name) {
    return group.children.filter((child) => child.name === name)
}

test('PcbScene3dDrillVoidFactory builds open circular drill interiors without aperture caps', () => {
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        {
            pads: [{ x: 30, y: 20, holeDiameter: 10 }],
            vias: [{ x: 70, y: 55, holeDiameter: 8 }]
        },
        31,
        -31,
        (x, y) => ({ x: x - 50, y: y - 25 }),
        { enabled: true }
    )

    assert.equal(group.name, 'drill-voids')
    const interiors = childrenByGeometryType(group, 'CylinderGeometry')
    const topShadows = childrenByName(group, 'drill-void-shadow-top')
    const bottomShadows = childrenByName(group, 'drill-void-shadow-bottom')

    assert.equal(interiors.length, 2)
    assert.equal(topShadows.length, 0)
    assert.equal(bottomShadows.length, 0)
    assert.equal(interiors[0].geometry.parameters.openEnded, true)
    assert.equal(interiors[0].rotation.x, Math.PI / 2)
    assert.equal(interiors[0].position.x, 20)
    assert.equal(interiors[0].position.y, 30)
    assert.equal(interiors[0].position.z, 0)
})

test('PcbScene3dDrillVoidFactory colors drill interiors with board solder mask', () => {
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        {
            pads: [],
            vias: [{ x: 70, y: 55, holeDiameter: 8 }]
        },
        31,
        -31,
        (x, y) => ({ x: x - 50, y: y - 25 }),
        {
            enabled: true,
            board: { widthMil: 100, heightMil: 80, surfaceColor: 0x17396b },
            hasBoardAssemblyModel: true,
            sourceFormat: 'altium'
        }
    )

    const interiors = childrenByGeometryType(group, 'CylinderGeometry')

    assert.equal(interiors.length, 1)
    assert.equal(interiors[0].material.color.getHex(), 0x14325e)
})

test('drill walls darken symmetrically with depth without tinting the specified color', () => {
    const tint = 0x346d92
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        {
            vias: [
                { x: 0, y: 0, holeDiameter: 8 },
                { x: 90, y: 0, holeDiameter: 40 }
            ]
        },
        38,
        -26,
        (x, y) => ({ x, y }),
        { enabled: true, color: tint }
    )
    group.updateMatrixWorld(true)
    const centers = new Map()
    for (const mesh of group.children) {
        assert.equal(mesh.material.vertexColors, true)
        assert.equal(mesh.material.color.getHex(), tint)
        const { position, color } = mesh.geometry.attributes
        const drillRadius = mesh.position.x ? 20 : 4
        const inner = mesh.geometry.parameters.radiusTop
        assert.ok(inner >= drillRadius * 0.96 && inner < drillRadius)
        const rings = new Map()
        for (let i = 0; i < position.count; i++) {
            const point = new THREE.Vector3()
                .fromBufferAttribute(position, i)
                .applyMatrix4(mesh.matrixWorld)
            const z = Math.round((point.z - 6) * 1000) / 1000
            const light = color.getX(i)
            assert.ok(light > 0 && light <= 1)
            assert.equal(light, color.getY(i))
            assert.equal(light, color.getZ(i))
            if (rings.has(z)) assert.equal(light, rings.get(z))
            rings.set(z, light)
        }
        const depths = [...rings.keys()]
            .filter((z) => z >= 0)
            .sort((a, b) => a - b)
        assert.ok(depths.length >= 3)
        assert.equal(depths[0], 0)
        assert.equal(depths.at(-1), 32)
        for (const [i, z] of depths.entries()) {
            assert.equal(rings.get(z), rings.get(-z))
            if (i > 0) assert.ok(rings.get(z) > rings.get(depths[i - 1]))
        }
        centers.set(mesh.position.x, rings.get(0))
    }
    assert.ok(
        centers.get(0) < centers.get(90),
        'The narrow bore admits less light'
    )
})

test('PcbScene3dDrillVoidFactory skips non-circular interiors without capping them', () => {
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        {
            pads: [
                {
                    x: 30,
                    y: 20,
                    holeDiameter: 10,
                    holeShape: 2,
                    holeSlotLength: 24,
                    holeRotation: 90
                },
                {
                    x: 45,
                    y: 20,
                    holeDiameter: 10,
                    holeWidth: 10,
                    holeHeight: 10,
                    holeShape: 1,
                    holeRotation: 30
                }
            ],
            vias: []
        },
        31,
        -31,
        (x, y) => ({ x: x - 50, y: y - 25 }),
        { enabled: true }
    )

    assert.equal(group.children.length, 0)
})

test('PcbScene3dDrillVoidFactory keeps plated drill holes open like through holes', () => {
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        {
            pads: [
                {
                    x: 30,
                    y: 20,
                    holeDiameter: 10,
                    sizeTopX: 28,
                    sizeTopY: 28,
                    sizeBottomX: 28,
                    sizeBottomY: 28
                },
                { x: 44, y: 20, holeDiameter: 8 }
            ],
            vias: [
                { x: 70, y: 55, diameter: 18, holeDiameter: 8 },
                { x: 76, y: 55, holeDiameter: 6 }
            ]
        },
        31,
        -31,
        (x, y) => ({ x: x - 50, y: y - 25 }),
        { enabled: true }
    )

    const interiors = childrenByGeometryType(group, 'CylinderGeometry')
    const topShadows = childrenByName(group, 'drill-void-shadow-top')
    const bottomShadows = childrenByName(group, 'drill-void-shadow-bottom')

    assert.equal(interiors.length, 4)
    assert.equal(topShadows.length, 0)
    assert.equal(bottomShadows.length, 0)
    assert.deepEqual(
        interiors
            .map((child) => [child.position.x, child.position.y])
            .sort((left, right) => left[0] - right[0]),
        [
            [-20, -5],
            [-6, -5],
            [20, 30],
            [26, 30]
        ]
    )
})

test('PcbScene3dDrillVoidFactory skips edge-cutout drill interiors', () => {
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        {
            pads: [
                { x: 0, y: 0, holeDiameter: 12 },
                { x: 50, y: 0, holeDiameter: 20 }
            ],
            vias: []
        },
        31,
        -31,
        (x, y) => ({ x, y }),
        {
            enabled: true,
            board: { widthMil: 100, heightMil: 60 }
        }
    )

    const interiors = childrenByGeometryType(group, 'CylinderGeometry')
    const shadows = childrenByName(group, 'drill-void-shadow-top')

    assert.equal(interiors.length, 1)
    assert.equal(shadows.length, 0)
    assert.equal(interiors[0].position.x, 0)
    assert.equal(interiors[0].position.y, 0)
})

test('PcbScene3dDrillVoidFactory stays empty when disabled', () => {
    const group = PcbScene3dDrillVoidFactory.buildGroup(
        THREE,
        {
            pads: [{ x: 30, y: 20, holeDiameter: 10 }],
            vias: [{ x: 70, y: 55, holeDiameter: 8 }]
        },
        31,
        -31,
        (x, y) => ({ x: x - 50, y: y - 25 }),
        { enabled: false }
    )

    assert.equal(group.name, 'drill-voids')
    assert.equal(group.children.length, 0)
})
