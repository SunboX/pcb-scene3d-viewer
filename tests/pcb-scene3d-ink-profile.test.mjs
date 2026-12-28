import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dRuntimeSurfaceArtworkLoader } from '../src/PcbScene3dRuntimeSurfaceArtworkLoader.mjs'

const pigment = 0x4ab7ce
const line = { x1: -90, y1: 16, x2: 90, y2: 16, width: 8 }

/** Print the same pattern as ink and stencil artwork on both board faces. */
async function print(extra = []) {
    const artwork = {
        tracks: [...extra, line],
        arcs: [
            { x: 0, y: -16, radius: 12, startAngle: 0, endAngle: 360, width: 8 }
        ],
        strokeColor: pigment,
        drillCutouts: [
            [
                { x: -3, y: 9 },
                { x: 3, y: 9 },
                { x: 3, y: 23 },
                { x: -3, y: 23 }
            ]
        ]
    }
    const sides = { top: artwork, bottom: artwork }
    const groups = new Map([
        ['silkscreen', new THREE.Group()],
        ['paste', new THREE.Group()]
    ])
    const loaded = await PcbScene3dRuntimeSurfaceArtworkLoader.loadAll({
        three: THREE,
        groups,
        sceneDescription: {
            board: { thicknessMil: 60 },
            detail: { silkscreen: sides, paste: sides }
        },
        normalizePoint: (x, y) => ({ x, y }),
        shouldContinue: () => true
    })
    assert.equal(loaded, true)
    for (const group of groups.values()) group.updateMatrixWorld(true)
    return { ink: groups.get('silkscreen'), paste: groups.get('paste') }
}

/** Trace from the outside so the opposite face cannot hide missing ink. */
function sample(group, sign, x, y) {
    const ray = new THREE.Raycaster(
        new THREE.Vector3(x, y, sign * 100),
        new THREE.Vector3(0, 0, -sign),
        0,
        100
    )
    return ray.intersectObject(group)[0]
}

/** Return distance from the midplane on the requested side. */
function height(group, sign, x, y) {
    const hit = sample(group, sign, x, y)
    assert.ok(hit, `Expected artwork at ${x},${y} on side ${sign}`)
    return sign * hit.point.z
}

test('printed lines, round ends and arcs rise in the middle on either side while paste stays flat', async () => {
    const { ink, paste } = await print()
    for (const sign of [-1, 1]) {
        for (const [x, y, dx, dy] of [
            [37, 16, 0, 1],
            [37, 16, 0, -1],
            [90, 16, 1, 0],
            [12, -16, 1, 0],
            [12, -16, -1, 0]
        ]) {
            const section = (group) =>
                [0, 2, 3.55].map((d) =>
                    height(group, sign, x + d * dx, y + d * dy)
                )
            const [middle, shoulder, rim] = section(ink)
            assert.ok(middle > shoulder && shoulder > rim)
            const stencil = section(paste)
            assert.ok(Math.max(...stencil) - Math.min(...stencil) < 1e-5)
        }
        assert.equal(sample(ink, sign, 0, 16), undefined)
        assert.equal(sample(ink, sign, 0, -16), undefined)
        assert.equal(sample(ink, sign, 45, 20.01), undefined)
    }
})

test('the authored pigment remains a matte dielectric after batching both sides', async () => {
    const { ink } = await print()
    for (const sign of [-1, 1]) {
        const { object, normal } = sample(ink, sign, 37, 16)
        const { material } = object
        assert.ok(material.isMeshStandardMaterial)
        assert.equal(material.color.getHex(), pigment)
        assert.equal(material.metalness, 0)
        assert.ok(material.roughness > 0.5)
        assert.ok(normal.transformDirection(object.matrixWorld).z * sign > 0.9)
    }
})

test('only ink clips the far face in perspective and orthographic views', async () => {
    const { ink, paste } = await print()
    for (const sign of [-1, 1]) {
        const { object, point } = sample(ink, sign, 37, 16)
        assert.ok(sign * point.z > 30)
        const shader = { ...THREE.ShaderLib.standard }
        object.material.onBeforeCompile(shader)
        assert.match(shader.vertexShader, /modelMatrix \* vec4\(transformed,/)
        assert.match(
            shader.vertexShader,
            /isOrthographic \? viewMatrix\[2\].z : cameraPosition.z/
        )
        assert.match(
            shader.vertexShader,
            /if \(inkZ \* eyeZ <= 0\.\) gl_Position/
        )
        const stencil = sample(paste, sign, 37, 16).object.material
        assert.equal(
            stencil.onBeforeCompile,
            THREE.Material.prototype.onBeforeCompile
        )
    }
})

/** Measure the printed edge by intersecting the finished surface. */
function edge(group, x) {
    let a = 0,
        b = line.width / 2
    for (let i = 0; i < 12; i++) {
        const d = (a + b) / 2
        if (sample(group, 1, x, line.y1 + d)) a = d
        else b = d
    }
    return a
}

test('ink height and edge irregularities repeat even if other artwork changes batching', async () => {
    const { ink } = await print()
    const other = await print(
        Array.from({ length: 52 }, (_, i) => ({
            ...line,
            y1: 60 + 12 * i,
            y2: 60 + 12 * i
        }))
    )
    const xs = [8, 17, 27, 42, 50, 65, 78]
    const profile = (group) =>
        xs.map((x) => [edge(group, x), height(group, 1, x, line.y1)])
    const original = profile(ink)
    assert.deepEqual(profile(other.ink), original)
    for (const column of [0, 1]) {
        const samples = original.map((row) => row[column])
        assert.ok(Math.max(...samples) - Math.min(...samples) > 0.001)
    }
})
