import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dMaterialFinish } from '../src/PcbScene3dMaterialFinish.mjs'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'
import { PcbScene3dModelMeshJoiner } from '../src/PcbScene3dModelMeshJoiner.mjs'
import { PcbScene3dStudioLighting } from '../src/PcbScene3dStudioLighting.mjs'

const GOLD = PcbScene3dMaterialFinish.exposedCopperProperties()
const TIN = PcbScene3dMaterialFinish.terminalProperties([0.77, 0.77, 0.77])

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

test('silver contacts are as smooth as gold but reflect less light', () => {
    const { lighting } = studio()
    const group = pins(GOLD, { ...TIN, color: 0xc4c4c4 })
    lighting.register(group, true)
    const [gold, tin] = group.children.map((mesh) => mesh.material)
    assert.equal(tin.metalness, 1)
    assert.equal(tin.roughness, gold.roughness)
    assert.equal(tin.color.getHex(), 0xc4c4c4)
    assert.equal(tin.envMap, gold.envMap)
    assert.ok(tin.envMapIntensity < gold.envMapIntensity)
})

test('a pin shines while the black housing on its pad stays dull', () => {
    const { lighting } = studio()
    const model = new THREE.Group()
    model.userData.scene3dModel = true
    const placement = new THREE.Group().add(model)
    new THREE.Group().add(placement)
    for (const [color, width, height, z] of [
        [0xc4c4c4, 25, 480, 130],
        [0x1c1c1c, 100, 100, 80]
    ]) {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(width, width, height),
            new THREE.MeshStandardMaterial({ color })
        )
        mesh.position.z = z
        model.add(mesh)
    }
    const contacts = new PcbScene3dModelContacts(THREE, {
        board: { thicknessMil: 60 },
        detail: {
            pads: [
                {
                    x: 0,
                    y: 0,
                    sizeTopX: 66,
                    sizeTopY: 66,
                    sizeBottomX: 66,
                    sizeBottomY: 66,
                    shapeTop: 1,
                    shapeBottom: 1,
                    holeDiameter: 40,
                    isPlated: true
                }
            ]
        }
    })
    contacts.apply({ mountSide: 'top' }, placement)
    new PcbScene3dModelMeshJoiner().join(THREE, placement)
    lighting.register(placement, true)
    const polished = []
    const dull = []
    placement.traverse(({ isMesh, material }) => {
        if (isMesh) (material.envMap ? polished : dull).push(material)
    })
    assert.deepEqual(
        polished.map((material) => material.color.getHex()),
        [0xc4c4c4]
    )
    assert.ok(!polished[0].vertexColors)
    assert.deepEqual(
        dull.map((material) => material.color.getHex()),
        [0x1c1c1c]
    )
    assert.ok(dull[0].roughness > 0.5)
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

test('pads, whole board models, dark parts and authored reflections keep their finish', () => {
    const { lighting } = studio()
    const own = new THREE.Texture()
    const dark = PcbScene3dMaterialFinish.terminalProperties([0.1, 0.1, 0.1])
    const parts = pins(
        dark,
        PcbScene3dMaterialFinish.bodyProperties(),
        { ...GOLD, envMap: own },
        { ...GOLD, metalnessMap: own }
    )
    const pads = pins(GOLD, TIN)
    const assembly = pins(GOLD, TIN)
    assembly.userData.scene3dPlacementType = 'board-assembly'
    lighting.register(parts, true)
    lighting.register(pads)
    lighting.register(assembly, true)
    assert.equal(parts.children[0].material.roughness, dark.roughness)
    assert.equal(parts.children[0].material.envMap, null)
    assert.equal(parts.children[1].material.metalness, 0)
    assert.equal(parts.children[2].material.envMap, own)
    assert.equal(parts.children[3].material.metalness, GOLD.metalness)
    assert.equal(parts.children[3].material.envMap, null)
    for (const { children } of [pads, assembly]) {
        for (const [i, finish] of [GOLD, TIN].entries()) {
            assert.equal(children[i].material.metalness, finish.metalness)
            assert.equal(children[i].material.envMap, null)
        }
    }
})

test('without reflections contacts keep the diffuse share that ambient light needs', () => {
    const { lighting } = studio(false)
    const group = pins(GOLD, TIN)
    lighting.register(group, true)
    for (const [i, finish] of [GOLD, TIN].entries()) {
        const { material } = group.children[i]
        assert.equal(material.metalness, finish.metalness)
        assert.equal(material.roughness, finish.roughness)
        assert.equal(material.envMap, null)
    }
})
