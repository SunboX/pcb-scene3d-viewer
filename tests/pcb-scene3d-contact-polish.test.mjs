import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dMaterialFinish } from '../src/PcbScene3dMaterialFinish.mjs'
import { PcbScene3dStudioLighting } from '../src/PcbScene3dStudioLighting.mjs'

const GOLD = PcbScene3dMaterialFinish.exposedCopperProperties()

/**
 * Lighting of a small board, as the runtime creates it.
 * @param {boolean} [reflections] Whether the device offers float buffers.
 * @returns {{ scene: any, lighting: PcbScene3dStudioLighting }}
 */
function studio(reflections = true) {
    const scene = new THREE.Scene()
    const lighting = new PcbScene3dStudioLighting(
        THREE,
        scene,
        { extensions: { has: () => reflections } },
        { widthMil: 1000, heightMil: 800, thicknessMil: 62 }
    )
    return { scene, lighting }
}

/**
 * One upright pin per finish in a group.
 * @param {object[]} finishes Material options.
 * @returns {any}
 */
function pins(...finishes) {
    const group = new THREE.Group()
    for (const finish of finishes) {
        group.add(
            new THREE.Mesh(
                new THREE.BoxGeometry(25, 25, 330),
                new THREE.MeshStandardMaterial({ color: 0xd9a61d, ...finish })
            )
        )
    }
    return group
}

/**
 * Range of light that flat upright sides mirror from usual viewpoints.
 * @param {any} map Equirectangular reflection.
 * @returns {{ darkest: number, gradient: number, edge: number }} Lowest level,
 * the mean ratio between the brightest and the darkest point along one side,
 * and the mean ratio between two sides that meet at an edge.
 */
function sides(map) {
    const { data, width, height } = map.image
    let darkest = Infinity
    let gradient = 0
    const levelsByTurn = new Map()
    for (let turn = 0; turn < 360; turn += 10) {
        const levels = []
        // The view of a pin near the camera changes by about 14 degrees.
        for (let tilt = 28; tilt <= 42; tilt += 2) {
            const around = (turn * Math.PI) / 180
            const down = (tilt * Math.PI) / 180
            const x = Math.cos(down) * Math.cos(around)
            const y = Math.cos(down) * Math.sin(around)
            const z = -Math.sin(down)
            const u = Math.atan2(z, x) / (2 * Math.PI) + 0.5
            const v = Math.asin(y) / Math.PI + 0.5
            const texel =
                Math.min(height - 1, Math.floor(v * height)) * width +
                Math.min(width - 1, Math.floor(u * width))
            levels.push(THREE.DataUtils.fromHalfFloat(data[texel * 4]))
        }
        darkest = Math.min(darkest, ...levels)
        gradient += Math.max(...levels) / Math.min(...levels)
        levelsByTurn.set(turn, levels)
    }
    // Sides at a right angle mirror opposite directions.
    let edge = 0
    for (const [turn, levels] of levelsByTurn) {
        const other = levelsByTurn.get((turn + 180) % 360)
        for (const [i, level] of levels.entries())
            edge +=
                Math.max(level, other[i]) /
                Math.min(level, other[i]) /
                levels.length
    }
    const count = levelsByTurn.size
    return { darkest, gradient: gradient / count, edge: edge / count }
}

test('gold contacts of components get a smooth finish with one shared reflection', () => {
    const { scene, lighting } = studio()
    const group = pins(GOLD, GOLD)
    lighting.register(group, true)
    const [first, second] = group.children.map((mesh) => mesh.material)
    assert.equal(first.metalness, 1)
    assert.ok(first.roughness < GOLD.roughness)
    assert.equal(first.color.getHex(), 0xd9a61d)
    assert.ok(first.envMap)
    assert.notEqual(first.envMap, scene.environment)
    assert.equal(first.envMap, second.envMap)

    let disposed = false
    first.envMap.addEventListener('dispose', () => {
        disposed = true
    })
    lighting.dispose()
    assert.ok(disposed)
})

test('a flat pin is lit from every side and shows a gradient along its length', () => {
    const { scene, lighting } = studio()
    const group = pins(GOLD)
    lighting.register(group, true)
    const contact = sides(group.children[0].material.envMap)
    const surface = sides(scene.environment)
    assert.ok(contact.darkest > 4 * surface.darkest)
    assert.ok(contact.darkest > 0.19)
    assert.ok(contact.gradient > 2)
    assert.ok(contact.edge > 2)
})

test('pads, whole board models, tin and authored reflections keep their finish', () => {
    const { lighting } = studio()
    const own = new THREE.Texture()
    const tin = PcbScene3dMaterialFinish.terminalProperties()
    const parts = pins(
        tin,
        PcbScene3dMaterialFinish.bodyProperties(),
        { ...GOLD, envMap: own },
        { ...GOLD, metalnessMap: own }
    )
    const pads = pins(GOLD)
    const assembly = pins(GOLD)
    assembly.userData.scene3dPlacementType = 'board-assembly'
    lighting.register(parts, true)
    lighting.register(pads)
    lighting.register(assembly, true)
    assert.equal(parts.children[0].material.roughness, tin.roughness)
    assert.equal(parts.children[0].material.envMap, null)
    assert.equal(parts.children[1].material.metalness, 0)
    assert.equal(parts.children[2].material.envMap, own)
    for (const mesh of [
        parts.children[3],
        ...pads.children,
        ...assembly.children
    ]) {
        assert.equal(mesh.material.metalness, GOLD.metalness)
        assert.equal(mesh.material.envMap, null)
    }
})

test('without reflections gold keeps the diffuse share that ambient light needs', () => {
    const { lighting } = studio(false)
    const group = pins(GOLD)
    lighting.register(group, true)
    assert.equal(group.children[0].material.metalness, GOLD.metalness)
    assert.equal(group.children[0].material.envMap, null)
})
