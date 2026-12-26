import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PcbScene3dComponentAdjustment } from '../src/PcbScene3dComponentAdjustment.mjs'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'
import { PcbScene3dPadFactory } from '../src/PcbScene3dPadFactory.mjs'

const board = { centerX: 500, centerY: 210, thicknessMil: 60 }
const plane = board.thicknessMil / 2
const face = PcbScene3dPadFactory.surfaceZ(board, 0)
const owner = 7
const rotation = 35
const origin = { x: 25, y: -8 }

/** Convert synthetic mil geometry to the inch payload supplied by STEP. */
function solid(geometry) {
    geometry.scale(0.001, 0.001, 0.001)
    return {
        positions: geometry.attributes.position.array,
        normals: geometry.attributes.normal.array,
        indices: geometry.index.array,
        color: [0.55, 0.55, 0.55]
    }
}

/**
 * Load one model at the substrate face above a matching copper pad.
 * @param {object} [options] Model and placement overrides.
 * @returns {Promise<object>} Loaded placement, its measurement and solder.
 */
async function load({
    side = 'top',
    offset = 0,
    pad = {},
    pads,
    tiltDeg,
    models = [new THREE.BoxGeometry(12, 8, 14).translate(0, 0, 7)]
} = {}) {
    const sign = side === 'top' ? 1 : -1
    const placement = {
        designator: 'A1',
        componentIndex: owner,
        mountSide: side,
        rotationDeg: rotation,
        tiltDeg,
        positionMil: { ...origin, z: sign * plane },
        modelTransform: { dzMil: offset },
        externalModel: {
            format: 'step',
            name: 'part.step',
            preserveSourceOrigin: true,
            preparedMeshPayloads: models.map(solid)
        }
    }
    const sceneDescription = {
        board,
        sourceFormat: 'altium',
        components: [
            { designator: 'A1', componentIndex: owner, mountSide: side }
        ],
        externalPlacements: [placement],
        detail: {
            pads: pads ?? [
                {
                    componentIndex: owner,
                    x: board.centerX + origin.x,
                    y: board.centerY + origin.y,
                    sizeMidX: 30,
                    sizeMidY: 26,
                    shapeMid: 2,
                    rotation,
                    ...pad
                }
            ]
        }
    }
    const parent = new THREE.Group()
    parent.scale.y = -1
    const payloads = placement.externalModel.preparedMeshPayloads
    const sourcePositions = payloads.map(({ positions }) => positions.slice())
    let solder
    const failures = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription,
        externalModelsGroup: parent,
        /** Capture joints before they are attached to a separate scene layer. */
        onPlacementGroup(row, root, joints) {
            solder = joints
        }
    })
    assert.deepEqual(failures, [])
    for (const [i, payload] of payloads.entries()) {
        assert.deepEqual(
            payload.positions,
            sourcePositions[i],
            'unchanged STEP vertices'
        )
    }
    const root = parent.children[0]
    const bounds = new THREE.Box3().setFromObject(root, true)
    const low = sign > 0 ? bounds.min.z : -bounds.max.z
    const high = sign > 0 ? bounds.max.z : -bounds.min.z
    return { low, high, root, solder }
}

for (const side of ['top', 'bottom']) {
    test(`external feet on the ${side} face meet the copper before solder is generated`, async () => {
        for (const offset of [-0.5, 0, face - plane, 2]) {
            const { low, high, solder } = await load({ side, offset })
            assert.ok(Math.abs(low - face) < 0.001)
            assert.ok(Math.abs(high - low - 14) < 0.001)
            assert.ok(solder?.isMesh)
            const box = new THREE.Box3().setFromObject(solder)
            const outward = side === 'top' ? box.max.z : -box.min.z
            assert.ok(outward > low && outward < high)
        }
    })

    test(`a ${side} connector stands on its shoulder and retains its through pin`, async () => {
        const housing = new THREE.BoxGeometry(40, 35, 18).translate(0, 0, 9)
        const pin = new THREE.BoxGeometry(6, 6, 90).translate(0, 0, -40)
        const { low, high, solder } = await load({
            side,
            pad: { holeDiameter: 14, isPlated: true },
            models: [mergeGeometries([housing, pin])]
        })
        assert.ok(Math.abs(high - 18 - face) < 0.001)
        assert.ok(Math.abs(low + 85 - face) < 0.001)
        assert.ok(solder?.isMesh)
        const box = new THREE.Box3().setFromObject(solder)
        assert.ok(box.min.z < -face && box.max.z > face)
    })
}

test('raised models and placements away from copper keep their authored height', async () => {
    const lifted = await load({ offset: 12 })
    assert.ok(Math.abs(lifted.low - plane - 12) < 0.001)
    assert.equal(lifted.solder, null)
    const displaced = await load({ pad: { x: board.centerX - 200 } })
    assert.ok(Math.abs(displaced.low - plane) < 0.001)
    assert.equal(displaced.solder, null)
})

test('a live adjustment changes the seated position without resetting the support', async () => {
    const { root } = await load()
    const [target] = PcbScene3dComponentAdjustment.findTargets(root)
    for (const dzMil of [6, 0]) {
        PcbScene3dComponentAdjustment.applyToTarget(THREE, target, { dzMil })
        const box = new THREE.Box3().setFromObject(root, true)
        assert.ok(Math.abs(box.min.z - face - dzMil) < 0.001)
    }
})

/**
 * Place a raised case and two opposing rows whose bottom planes differ.
 * The underside rig reflects model Y before the rotation around board Z.
 * @param {'top'|'bottom'} side Mounted face.
 * @param {object} [tiltDeg] Optional explicit tilt supplied by the board.
 * @returns {Promise<object>} Measured leads and solder in board coordinates.
 */
async function opposingRows(side, tiltDeg) {
    const sign = side === 'top' ? 1 : -1
    const angle = THREE.MathUtils.degToRad(rotation)
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const models = [new THREE.BoxGeometry(130, 100, 24).translate(0, 0, 26)]
    const pads = []
    for (const x of [-100, 100]) {
        for (const y of [-40, 0, 40]) {
            const base = x < 0 ? 0 : 3.6
            models.push(
                new THREE.BoxGeometry(18, 14, 6.5).translate(x, y, base + 3.25)
            )
            pads.push({
                name: String(pads.length + 1),
                componentIndex: owner,
                x: board.centerX + origin.x + c * x - s * y * sign,
                y: board.centerY + origin.y + s * x + c * y * sign,
                sizeMidX: 45,
                sizeMidY: 22,
                shapeMid: 2,
                hasTopSolderMaskOpening: sign > 0,
                hasBottomSolderMaskOpening: sign < 0,
                rotation
            })
        }
    }

    const { root, solder } = await load({ side, models, pads, tiltDeg })
    // At an oblique angle neighboring pad bounds can overlap. Measure the
    // rendered copper under each foot, including its individual stacking lift.
    const copper = PcbScene3dPadFactory.buildGroup(
        THREE,
        pads,
        PcbScene3dPadFactory.copperCenterZ(board),
        (x, y) => ({ x: x - board.centerX, y: y - board.centerY }),
        { side, mirrorY: sign < 0 }
    )
    if (sign < 0) copper.rotation.x = Math.PI
    copper.updateMatrixWorld(true)
    const inverse = root.parent.matrixWorld.clone().invert()
    const vertices = []
    root.traverse((mesh) => {
        if (!mesh.isMesh) return
        const transform = inverse.clone().multiply(mesh.matrixWorld)
        const position = mesh.geometry.attributes.position
        for (let i = 0; i < position.count; i++) {
            vertices.push(
                new THREE.Vector3()
                    .fromBufferAttribute(position, i)
                    .applyMatrix4(transform)
            )
        }
    })
    const leads = pads.map((pad) => {
        const x = pad.x - board.centerX
        const y = pad.y - board.centerY
        const points = vertices.filter((p) => {
            const dx = p.x - x
            const dy = p.y - y
            return (
                Math.abs(dx * c + dy * s) < 22.5 &&
                Math.abs(dy * c - dx * s) < 11
            )
        })
        assert.ok(points.length, `missing lead over pad ${pad.name}`)
        const probe = new THREE.Raycaster(
            new THREE.Vector3(x, y, sign * (face + 12)),
            new THREE.Vector3(0, 0, -sign)
        )
        const land = probe.intersectObject(copper, true)[0]
        assert.ok(land, `missing copper under lead ${pad.name}`)
        return {
            surface: sign * land.point.z,
            low: Math.min(...points.map((p) => sign * p.z)),
            center: new THREE.Box3()
                .setFromPoints(points)
                .getCenter(new THREE.Vector3())
        }
    })
    return { leads, solder, sign, c, s }
}

for (const side of ['top', 'bottom']) {
    test(`opposite lead rows meet the ${side} copper as one rigid model with a fillet at every toe`, async () => {
        const { leads, solder, sign, c, s } = await opposingRows(side)
        assert.ok(solder?.isMesh)
        for (const [i, { low, surface, center }] of leads.entries()) {
            assert.ok(
                Math.abs(low - surface) < 0.02,
                `lead ${i + 1} has gap ${low - surface}`
            )
            const outward = i < 3 ? -1 : 1
            const ray = new THREE.Raycaster(
                new THREE.Vector3(center.x, center.y, sign * (face + 12)),
                new THREE.Vector3(0, 0, -sign)
            )
            // A standalone solder deposit spans the center of the pad.
            assert.equal(ray.intersectObject(solder).length, 0)
            ray.ray.origin.x += outward * 9.5 * c
            ray.ray.origin.y += outward * 9.5 * s
            const toe = ray.intersectObject(solder)[0]
            assert.ok(
                toe && sign * toe.point.z > surface + 0.5,
                'wet lead side'
            )
        }
        // Independently moving the two rows would change this distance.
        const span = leads[1].center.distanceTo(leads[4].center)
        assert.ok(Math.abs(span - Math.hypot(200, 3.6)) < 0.001)
    })
}

test('a stated tilt takes precedence over automatic lead alignment', async () => {
    const tiltDeg = { x: 0, y: 0.6, z: 0 }
    const { leads } = await opposingRows('top', tiltDeg)
    const angle = THREE.MathUtils.degToRad(tiltDeg.y)
    const expected = 3.6 * Math.cos(angle) - 200 * Math.sin(angle)
    const actual = leads[4].center.z - leads[1].center.z
    assert.ok(Math.abs(actual - expected) < 0.001)
})
