import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'
import { PcbScene3dMaterialFinish } from '../src/PcbScene3dMaterialFinish.mjs'
import { PcbScene3dModelContacts } from '../src/PcbScene3dModelContacts.mjs'
import { PcbScene3dFacetedModelGroupBuilder } from '../src/PcbScene3dFacetedModelGroupBuilder.mjs'

/** One triangular color swatch in a normalized assembly mesh. */
function swatch(rgb) {
    const color = rgb === undefined ? undefined : new THREE.Color(rgb).toArray()
    return {
        vertices: [
            [0, 0, 0],
            [1, 0, 0],
            [0, 1, 0]
        ],
        faces: [[0, 1, 2]],
        color
    }
}

test('moulded bodies, white ink and unknown gray do not acquire a metallic finish', () => {
    const colors = [
        0x000000,
        0x383a40,
        0x565657,
        0xe94c00,
        0x0052bd,
        0xfff001,
        0xffffff,
        undefined,
        0x818482,
        0xc3bdb9,
        0xffcf1a
    ]
    const group = PcbScene3dFacetedModelGroupBuilder.build(
        THREE,
        colors.map(swatch)
    )
    const materials = group.children.map((mesh) => mesh.material)
    for (const [i, material] of materials.entries()) {
        if (colors[i] !== undefined)
            assert.equal(material.color.getHex(), colors[i])
        if (i < 8) {
            assert.equal(material.metalness, 0)
            assert.ok(material.roughness > 0.7)
        } else {
            assert.ok(material.metalness > 0.7)
        }
    }
    assert.ok(materials[1].roughness > materials[4].roughness)
    assert.ok(materials[9].roughness > materials[10].roughness)
})

/** A pair of model feet and an elevated body with the very same source RGB. */
function leadRow(color) {
    const positions = []
    const indices = []
    for (const x of [-35, 35, 0]) {
        const halfWidth = x ? 4 : 30
        const height = x ? 0 : 6
        const start = positions.length / 3
        for (const [dx, dy] of [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1]
        ]) {
            positions.push(
                (x + halfWidth * dx) / 1000,
                dy * 0.005,
                height / 1000
            )
        }
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
    return {
        positions,
        indices,
        color,
        normals: [],
        faceColors: [{ first: 0, last: 3, color }]
    }
}

test('a STEP row lands on both faces independently of case color and view mirror', async () => {
    const color = new THREE.Color(0x28272a).toArray()
    const externalModel = {
        origin: 'embedded',
        format: 'step',
        name: 'part.step',
        preserveSourceOrigin: true,
        preparedMeshPayloads: [leadRow(color)]
    }
    const placements = ['top', 'bottom', 'top'].map((mountSide, i) => ({
        designator: 'A' + i,
        positionMil: { x: 100 * i, y: 40, z: mountSide === 'top' ? 30 : -30 },
        mountSide,
        rotationDeg: 90,
        externalModel
    }))
    const root = new THREE.Group()
    root.scale.set(-1, -1, 1)
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        externalModelsGroup: root,
        sceneDescription: {
            board: { thicknessMil: 60 },
            externalPlacements: placements,
            detail: {
                pads: [0, 100].flatMap((x) =>
                    [5, 75].map((y) => ({
                        x,
                        y,
                        sizeMidX: 16,
                        sizeMidY: 16,
                        shapeMid: 2
                    }))
                )
            }
        }
    })
    assert.deepEqual(diagnostics, [])
    const meshes = []
    root.traverse((node) => {
        if (node.isMesh) meshes.push(node)
    })
    assert.equal(meshes.length, 3)
    assert.equal(meshes[0].geometry, meshes[1].geometry)
    let rows = 0
    for (const mesh of meshes) {
        const [body, feet] = mesh.material
        assert.equal(body.metalness, 0)
        assert.deepEqual(body.color.toArray(), color)
        assert.deepEqual(feet.color.toArray(), color)
        if (feet.metalness > 0.7) rows++
    }
    assert.equal(rows, 2)
})

test('tin scatters reflections more than gold and keeps the original alpha and color', () => {
    const scene = {
        board: { thicknessMil: 60 },
        detail: {
            pads: [-20, 20].map((x) => ({
                x,
                y: 0,
                sizeTopX: 16,
                sizeTopY: 16
            }))
        }
    }
    const contacts = new PcbScene3dModelContacts(THREE, scene)
    const root = new THREE.Group()
    new THREE.Group().add(root)
    const colors = [0xbfc4c6, 0xffcb25, 0xed0020]
    const [tin, gold, raised] = colors.map((color, i) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(10, 10, 8).toNonIndexed(),
            new THREE.MeshPhongMaterial({
                color,
                opacity: 0.65,
                transparent: true,
                side: THREE.DoubleSide,
                vertexColors: true
            })
        )
        mesh.position.set(i === 0 ? -20 : 20, 0, i === 2 ? 55 : 35)
        root.add(mesh)
        return mesh
    })
    contacts.apply({ mountSide: 'top' }, root)
    for (const [i, mesh] of [tin, gold].entries()) {
        assert.ok(mesh.material.metalness > 0.7)
        assert.equal(mesh.material.color.getHex(), colors[i])
        assert.equal(mesh.material.opacity, 0.65)
        assert.equal(mesh.material.transparent, true)
        assert.equal(mesh.material.side, THREE.DoubleSide)
        assert.equal(mesh.material.vertexColors, true)
    }
    assert.ok(tin.material.roughness >= 0.5)
    assert.ok(tin.material.roughness > gold.material.roughness)
    assert.ok(raised.material.isMeshPhongMaterial)
})

test('a contact in pale gold is gold, while a beige body beside it stays plastic', () => {
    const contacts = new PcbScene3dModelContacts(THREE, {
        board: { thicknessMil: 60 }
    })
    const build = (color) =>
        new THREE.MeshStandardMaterial({
            color,
            ...PcbScene3dMaterialFinish.bodyProperties(color)
        })
    const group = new THREE.Group()
    new THREE.Group().add(group)
    const [pin, tin, body] = [
        [8, 0xdbbc7e],
        [8, 0xd2d1c7],
        [100, 0xdbbc7e]
    ].map(([width, color], i) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(width, width, 110),
            build(color)
        )
        mesh.position.x = i * 200
        group.add(mesh)
        return mesh
    })
    contacts.apply({ mountSide: 'top' }, group)
    assert.ok(PcbScene3dMaterialFinish.isGilded(pin.material))
    assert.equal(pin.material.color.getHex(), 0xdbbc7e)
    assert.ok(tin.material.metalness > 0.7)
    assert.ok(!PcbScene3dMaterialFinish.isGilded(tin.material))
    assert.ok(PcbScene3dMaterialFinish.isTinned(tin.material))
    assert.equal(body.material.metalness, 0)
})

test('pins that share one part are metal in plated holes, locating pegs are not', () => {
    const at = [-150, -50, 50, 150]
    const build = (isPlated) => {
        const contacts = new PcbScene3dModelContacts(THREE, {
            board: { thicknessMil: 60 },
            detail: {
                pads: at.map((x) => ({
                    x,
                    y: 0,
                    sizeTopX: 66,
                    sizeTopY: 66,
                    sizeBottomX: 66,
                    sizeBottomY: 66,
                    shapeTop: 1,
                    shapeBottom: 1,
                    holeDiameter: 40,
                    isPlated
                }))
            }
        })
        const positions = at.flatMap((x) => [
            ...new THREE.BoxGeometry(25, 25, 440)
                .translate(x, 0, 90)
                .toNonIndexed()
                .getAttribute('position').array
        ])
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(positions, 3)
        )
        const group = new THREE.Group()
        new THREE.Group().add(group)
        const mesh = (shape, color) => {
            const part = new THREE.Mesh(
                shape,
                new THREE.MeshStandardMaterial({
                    color,
                    ...PcbScene3dMaterialFinish.bodyProperties(color)
                })
            )
            group.add(part)
            return part
        }
        const row = mesh(geometry, 0xdbbc7e)
        const body = mesh(
            new THREE.BoxGeometry(400, 100, 100).translate(0, 0, 81),
            0x262525
        )
        contacts.apply({ mountSide: 'top' }, group)
        return { row, body }
    }
    const { row, body } = build(true)
    assert.ok(PcbScene3dMaterialFinish.isGilded(row.material))
    assert.equal(body.material.metalness, 0)
    assert.equal(build(false).row.material.metalness, 0)
})

test('a through pin without pad data is metal while its broad dark carrier stays matte', () => {
    const contacts = new PcbScene3dModelContacts(THREE, {
        board: { thicknessMil: 60 }
    })
    const group = new THREE.Group()
    new THREE.Group().add(group)
    const [pin, body] = [8, 100].map((width) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(width, width, 110),
            new THREE.MeshStandardMaterial({ color: 0x151515 })
        )
        group.add(mesh)
        return mesh
    })
    contacts.apply({ mountSide: 'bottom' }, group)
    assert.ok(pin.material.metalness > 0.7)
    assert.ok(!PcbScene3dMaterialFinish.isTinned(pin.material))
    assert.equal(body.material.metalness, 0)
})

test('the feet of a one-piece dark model do not plate its entire housing', () => {
    const contacts = new PcbScene3dModelContacts(THREE, {
        board: { thicknessMil: 60 },
        detail: {
            pads: [-35, 35].map((x) => ({
                x,
                y: 0,
                sizeTopX: 16,
                sizeTopY: 16
            }))
        }
    })
    const payload = leadRow([0, 0, 0])
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(payload.positions, 3)
    )
    geometry.setIndex(payload.indices)
    const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ color: 0x141414 })
    )
    mesh.scale.setScalar(1000)
    mesh.position.z = 30
    const root = new THREE.Group().add(mesh)
    new THREE.Group().add(root)
    contacts.apply({ mountSide: 'top' }, root)
    assert.equal(mesh.material.metalness, 0)
})
