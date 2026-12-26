import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dBoardMaterialPalette } from '../src/PcbScene3dBoardMaterialPalette.mjs'
import { PcbScene3dFacetedModelGroupBuilder } from '../src/PcbScene3dFacetedModelGroupBuilder.mjs'
import { PcbScene3dMaskCoveredCopperMaterial } from '../src/PcbScene3dMaskCoveredCopperMaterial.mjs'
import { PcbScene3dRuntime } from '../src/PcbScene3dRuntime.mjs'
import { PcbScene3dStudioLighting } from '../src/PcbScene3dStudioLighting.mjs'
import { createSceneDescription } from './support/PcbScene3dRuntimeDeferredModelsHarness.mjs'

/** Capture the runtime scene with real Three objects and no GPU. */
class RecordingRenderer {
    domElement = { style: {} }
    shadowMap = { enabled: false, needsUpdate: false }
    extensions = { has: (name) => name === 'EXT_color_buffer_float' }
    shadowUpdates = 0

    /** No drawing buffer is allocated. */
    setSize() {}

    /** Pixel size does not affect the lighting. */
    setPixelRatio() {}

    /** Record what the next frame would draw, consuming the shadow request. */
    render(scene) {
        this.scene = scene
        if (this.shadowMap.enabled && this.shadowMap.needsUpdate) {
            this.shadowUpdates++
            this.shadowMap.needsUpdate = false
        }
    }
}

test('the studio reflects neutral light on both sides without covering the background', () => {
    const scene = new THREE.Scene()
    const renderer = new RecordingRenderer()
    const lighting = new PcbScene3dStudioLighting(
        THREE,
        scene,
        renderer,
        createSceneDescription().board
    )
    assert.equal(scene.background, null)
    assert.equal(
        scene.environment.mapping,
        THREE.EquirectangularReflectionMapping
    )
    const { data, width } = scene.environment.image
    let peak = 0
    for (let i = 0; i < data.length; i += 4) {
        const mirror = i + (width - 1 - 2 * ((i / 4) % width)) * 4
        assert.equal(data[i], data[mirror])
        assert.equal(data[i], data[i + 1])
        assert.equal(data[i], data[i + 2])
        peak = Math.max(peak, THREE.DataUtils.fromHalfFloat(data[i]))
    }
    assert.ok(peak > 1)
    let disposed = false
    scene.environment.addEventListener('dispose', () => {
        disposed = true
    })
    lighting.dispose()
    assert.ok(disposed)
})

test('a transparent part, a board assembly and a marker never cast solid shadows', () => {
    const scene = new THREE.Scene()
    const renderer = new RecordingRenderer()
    renderer.extensions = { has: () => false }
    const lighting = new PcbScene3dStudioLighting(
        THREE,
        scene,
        renderer,
        createSceneDescription().board
    )
    const part = new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.4 })
    )
    const assembly = new THREE.Mesh()
    assembly.userData.scene3dPlacementType = 'board-assembly'
    const marker = new THREE.LineLoop()
    lighting.register(new THREE.Group().add(part, marker), true)
    lighting.register(assembly, true)
    lighting.prepare(new THREE.PerspectiveCamera())
    assert.equal(scene.environment, null)
    assert.ok(
        scene.children.some((node) => node.isAmbientLight && node.intensity > 0)
    )
    assert.equal(renderer.shadowMap.enabled, false)
    assert.equal(part.castShadow, false)
    assert.equal(part.material.opacity, 0.4)
    assert.equal(assembly.castShadow, false)
    assert.equal(marker.receiveShadow, false)
    lighting.dispose()
})

test('hidden groups need no shadow target until a solid part becomes visible', () => {
    const scene = new THREE.Scene()
    const renderer = new RecordingRenderer()
    const lighting = new PcbScene3dStudioLighting(
        THREE,
        scene,
        renderer,
        createSceneDescription().board
    )
    const group = new THREE.Group().add(new THREE.Mesh())
    group.visible = false
    const camera = new THREE.PerspectiveCamera()
    lighting.register(group, true)
    lighting.prepare(camera)
    assert.equal(renderer.shadowMap.enabled, false)
    group.visible = true
    lighting.invalidate()
    lighting.prepare(camera)
    assert.equal(renderer.shadowMap.enabled, true)
    assert.equal(renderer.shadowMap.needsUpdate, true)
    lighting.dispose()
})

test('model finishes preserve source RGB and explicit specular properties', () => {
    const face = {
        vertices: [
            [0, 0, 0],
            [1, 0, 0],
            [0, 1, 0]
        ],
        faces: [[0, 1, 2]],
        color: [0.11, 0.33, 0.78]
    }
    const [plain, authored] = PcbScene3dFacetedModelGroupBuilder.build(THREE, [
        face,
        { ...face, material: { specularColor: [0.2, 0.3, 0.4], shininess: 53 } }
    ]).children
    assert.deepEqual(plain.material.color.toArray(), face.color)
    assert.deepEqual(authored.material.color.toArray(), face.color)
    assert.equal(authored.material.shininess, 53)
    const mask = PcbScene3dMaskCoveredCopperMaterial.build(THREE, {
        solderMaskColor: 0x8c1f46
    })
    assert.equal(
        mask.color.getHex(),
        PcbScene3dMaskCoveredCopperMaterial.resolveColor(0x8c1f46)
    )
    assert.ok(plain.material.roughness > mask.roughness)
    assert.equal(plain.material.metalness, 0)
})

test('the runtime reuses shadows with the camera and refreshes them on a flip, move or hide', async (t) => {
    const { window, document } = globalThis
    globalThis.window = {}
    globalThis.document = {}
    let renderer
    const description = createSceneDescription()
    Object.assign(description.board, {
        surfaceColor: 0x8c1f46,
        edgeColor: 0x263e42
    })
    description.staticBodyPlacements = [
        {
            designator: 'A1',
            positionMil: { x: 0, y: 0, z: 58 },
            bodyColor: { raw: 0x974482 },
            geometry: { kind: 'cylinder', heightMil: 54, radiusMil: 35 }
        }
    ]
    description.detail.pads = [
        { x: 0, y: 0, sizeTopX: 64, sizeTopY: 45, shapeTop: 2, layerId: 1 }
    ]
    const runtime = new PcbScene3dRuntime(
        { /** No canvas is mounted in this test. */ replaceChildren() {} },
        description,
        {
            loadRuntimeModules: async () => ({
                THREE: {
                    ...THREE,
                    WebGLRenderer: class extends RecordingRenderer {
                        /** Capture this view. */
                        constructor() {
                            super()
                            renderer = this
                        }
                    }
                }
            }),
            geometryWorkerOptions: { workerFactory: null }
        }
    )
    t.after(() => {
        runtime.dispose()
        globalThis.window = window
        globalThis.document = document
    })
    await runtime.whenReady()
    const { scene } = renderer
    const light = scene.children.find((node) => node.castShadow)
    assert.ok(light.position.z > 0)
    assert.equal(renderer.shadowMap.autoUpdate, false)
    const meshes = []
    scene.traverse((node) => {
        if (node.isMesh) meshes.push(node)
    })
    const body = meshes.find((mesh) => mesh.castShadow)
    const board = meshes.find((mesh) => mesh.userData.scene3dBoardFaceMaterial)
    const pad = meshes.find((mesh) => mesh.material.metalness > 0.5)
    assert.ok(board.receiveShadow && pad.receiveShadow)
    assert.ok(!board.castShadow && !pad.castShadow)
    assert.equal(
        board.material[0].color.getHex(),
        PcbScene3dBoardMaterialPalette.resolveBoardSurfaceColor(
            description.board
        )
    )
    assert.equal(board.material[1].color.getHex(), description.board.edgeColor)
    const source = THREE.ShaderLib.standard
    const shader = {
        uniforms: {},
        vertexShader: source.vertexShader,
        fragmentShader: source.fragmentShader
    }
    const [mask, edge, plated] = board.material
    edge.onBeforeCompile(shader)
    assert.equal(shader.uniforms.laminateMask.value, mask.color)
    assert.ok(
        Math.abs(
            shader.uniforms.laminateHalf.value -
                description.board.thicknessMil / 2
        ) < 0.001
    )
    assert.notEqual(shader.fragmentShader, source.fragmentShader)
    assert.equal(edge.map, null)
    for (const other of [mask, plated])
        assert.equal(
            other.onBeforeCompile,
            THREE.Material.prototype.onBeforeCompile
        )
    assert.ok(pad.material.roughness < board.material[0].roughness)
    assert.equal(pad.material.color.getHex(), 0xd9a61d)
    const before = renderer.shadowUpdates
    runtime.setPreset('top')
    assert.equal(renderer.shadowUpdates, before)
    runtime.setPreset('bottom')
    assert.ok(light.position.z < 0)
    assert.equal(renderer.shadowUpdates, before + 1)
    runtime.setComponentAdjustment('A1', { offsetMil: { x: 70 } })
    assert.equal(renderer.shadowUpdates, before + 2)
    runtime.setComponentHidden('A1', true)
    assert.equal(renderer.shadowUpdates, before + 3)
    const visible = []
    scene.traverseVisible((node) => visible.push(node))
    assert.ok(!visible.includes(body))
    runtime.setComponentHidden('A1', false)
    runtime.setSelectedDesignator('A1')
    assert.equal(body.material.emissive.getHex(), 0x14c5e6)
    runtime.setSelectedDesignator('')
    assert.equal(body.material.color.getHex(), 0x974482)
    let released = false
    light.shadow.map = {
        /** Track the lifetime of the depth target. */
        dispose() {
            released = true
        }
    }
    runtime.dispose()
    assert.ok(released)
})

test('only plain package surfaces get close-up grain, with no UV or extra texture', () => {
    const scene = new THREE.Scene()
    const renderer = new RecordingRenderer()
    const lighting = new PcbScene3dStudioLighting(THREE, scene, renderer, {
        widthMil: 30000,
        heightMil: 10000
    })
    const plain = new THREE.MeshStandardMaterial({ color: 0x191921 })
    const mapped = new THREE.MeshStandardMaterial({
        normalMap: new THREE.Texture()
    })
    const glass = new THREE.MeshStandardMaterial({ transparent: true })
    const custom = new THREE.MeshStandardMaterial()
    const hook = () => {}
    custom.onBeforeCompile = hook
    const group = new THREE.Group()
    for (const material of [plain, mapped, glass, custom]) {
        group.add(new THREE.Mesh(new THREE.BufferGeometry(), material))
    }
    lighting.register(group, true)
    assert.equal(custom.onBeforeCompile, hook)
    assert.equal(
        mapped.onBeforeCompile,
        THREE.Material.prototype.onBeforeCompile
    )
    assert.equal(
        glass.onBeforeCompile,
        THREE.Material.prototype.onBeforeCompile
    )
    const source = THREE.ShaderLib.standard
    const shader = {
        vertexShader: source.vertexShader,
        fragmentShader: source.fragmentShader
    }
    plain.onBeforeCompile(shader)
    assert.notEqual(shader.vertexShader, source.vertexShader)
    assert.notEqual(shader.fragmentShader, source.fragmentShader)
    assert.equal(plain.map, null)
    assert.equal(plain.color.getHex(), 0x191921)
    const unknown = { vertexShader: 'a', fragmentShader: 'b' }
    plain.onBeforeCompile(unknown)
    assert.deepEqual(unknown, { vertexShader: 'a', fragmentShader: 'b' })
    lighting.prepare(new THREE.PerspectiveCamera())
    const { shadow } = scene.children.find((object) => object.castShadow)
    assert.ok(
        shadow.normalBias +
            Math.abs(shadow.bias) * (shadow.camera.far - shadow.camera.near) <=
            4
    )
    lighting.dispose()
})
