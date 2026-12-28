import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dGeneratedGeometryBuilder } from '../src/PcbScene3dGeneratedGeometryBuilder.mjs'
import { PcbScene3dStudioLighting } from '../src/PcbScene3dStudioLighting.mjs'

/** Prepare worker-equivalent board meshes and the lighting hook without a GPU. */
function setup({ assembly = false, custom = true } = {}) {
    const scene = {
        board: {
            widthMil: 200,
            heightMil: 140,
            thicknessMil: 30,
            viewColors: custom ? { coveredFillColor: 0xff0000 } : {}
        },
        boardAssemblyModel: assembly ? {} : null,
        detail: { pads: [], vias: [] }
    }
    const root = PcbScene3dGeneratedGeometryBuilder.build(THREE, 'board', scene)
    const copper = new THREE.Group()
    const groups = new Map([
        ['board', root],
        ['copper', copper]
    ])
    const lighting = new PcbScene3dStudioLighting(
        THREE,
        new THREE.Scene(),
        { shadowMap: {} },
        scene.board
    )
    lighting.register(root)
    const mesh = root.getObjectByProperty('isMesh', true)
    const [mask, edge] = mesh.material
    return { lighting, groups, root, copper, mask, edge }
}

/** Run the same material callback as WebGLRenderer on a fresh program. */
function compile(edge) {
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} }
    edge.onBeforeCompile(shader)
    return shader.uniforms
}

/** A rectangular patch above one corner, optionally mirrored with its side. */
function patch(color, underside = false) {
    const group = new THREE.Group()
    const surface = new THREE.Mesh(
        new THREE.PlaneGeometry(48, 36),
        new THREE.MeshStandardMaterial({ color })
    )
    surface.name = 'mask-covered-copper-fills'
    surface.position.set(70, 44, 16)
    group.add(surface)
    if (underside) group.rotation.x = Math.PI
    return group
}

test('cut edges follow both independent assembly films as their colors change', () => {
    const { root, mask, edge } = setup({ assembly: true })
    const uniforms = compile(edge)
    const top = root.getObjectByName('board-solder-mask-top')
    const bottom = root.getObjectByName('board-solder-mask-bottom')
    top.material.color.setHex(0xde0404)
    bottom.material.color.setHex(0x0404de)
    assert.equal(uniforms.laminateMask.value.getHex(), 0xde0404)
    assert.equal(uniforms.laminateBack.value.getHex(), 0x0404de)
    assert.notEqual(uniforms.laminateMask.value, mask.color)
    assert.equal(uniforms.laminatePours, undefined)
})

test('covered pours contribute only on their own side and keep live colors and visibility', () => {
    const { lighting, groups, copper, edge, mask } = setup()
    const top = patch(0xff0000)
    const bottom = patch(0x0000ff, true)
    copper.add(top, bottom)
    const previous = edge.version
    lighting.attachPours(groups, copper)
    assert.ok(edge.version > previous)
    const uniforms = compile(edge)
    const texture = uniforms.laminatePours.value
    const { data, width, height } = texture.image
    const uv = uniforms.laminateTransform.value
    /** Look up the texel for one point on a board face. */
    const read = (x, y, side) =>
        data[
            Math.floor((uv.x * x + uv.z) * width) +
                width * Math.floor((uv.y * y + uv.w + side * 0.5) * height)
        ]
    assert.equal(read(70, 44, 0), 255)
    assert.equal(read(70, 44, 1), 0)
    assert.equal(read(70, -44, 0), 0)
    assert.equal(read(70, -44, 1), 255)
    assert.equal(read(-70, 44, 0), 0)
    assert.equal(uniforms.laminateMask.value, mask.color)
    assert.equal(uniforms.laminateBack.value, mask.color)
    top.children[0].material.color.setHex(0x21ee20)
    assert.equal(uniforms.laminateTopPour.value.getHex(), 0x21ee20)
    assert.equal(uniforms.laminateBottomPour.value.getHex(), 0x0000ff)
    assert.equal(uniforms.laminateCopperVisible.value, true)
    copper.visible = false
    assert.equal(uniforms.laminateCopperVisible.value, false)
    let releases = 0
    texture.addEventListener('dispose', () => releases++)
    edge.dispose()
    edge.dispose()
    assert.equal(releases, 1)
})

test('plain boards and missing pours keep the texture-free laminate finish', () => {
    for (const custom of [true, false]) {
        const { lighting, groups, copper, edge } = setup({ custom })
        if (!custom) copper.add(patch(0xfefefe))
        lighting.attachPours(groups, copper)
        assert.equal(compile(edge).laminatePours, undefined)
        assert.equal(edge.defines.LAMINATE_POURS, undefined)
    }
})
