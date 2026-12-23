import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js'
import { PcbScene3dComponentPicker } from '../src/PcbScene3dComponentPicker.mjs'
import { PcbScene3dExternalModels } from '../src/PcbScene3dExternalModels.mjs'
import { PcbScene3dModelMeshJoiner } from '../src/PcbScene3dModelMeshJoiner.mjs'
import { PcbScene3dSelectionStyler } from '../src/PcbScene3dSelectionStyler.mjs'
import { MeshFixtures } from './helpers/MeshFixtures.mjs'

const { material, meshes, seenFromAbove } = MeshFixtures
const COLORS = ['0.05 0.05 0.05', '0.8 0.8 0.8', '0.7 0.5 0.1']

/**
 * Writes a made-up model with a body and two rows of pins as model text.
 * @param {number} pinCount Number of pins.
 * @returns {string}
 */
function modelText(pinCount) {
    const boxes = Array.from({ length: pinCount }, (_, index) => ({
        color: COLORS[1 + (index % 2)],
        size: '0.4 0.6 0.4',
        place: [Math.floor(index / 2) - pinCount / 4, index % 2 ? 2 : -2, 0.2]
    }))
    boxes.push({
        color: COLORS[0],
        size: [pinCount / 2 + 1, 3.4, 1].join(' '),
        place: [0, 0, 0.6]
    })
    return (
        '#VRML V2.0 utf8\n' +
        boxes
            .map(
                ({ color, size, place }) =>
                    `Transform { translation ${place.join(' ')} children ` +
                    'Shape { appearance Appearance { material Material { ' +
                    `diffuseColor ${color} } } geometry Box { size ${size} } } }`
            )
            .join('\n')
    )
}

/**
 * Loads a made-up model for several components in the same way as the view.
 * @param {string[]} designators Designators of the components.
 * @returns {Promise<any[]>} Placed models.
 */
async function loadPlacedModels(designators) {
    const externalModel = {
        format: 'wrl',
        name: 'part.wrl',
        origin: 'embedded',
        payloadText: modelText(20)
    }
    const group = new THREE.Group()
    const diagnostics = await PcbScene3dExternalModels.loadIntoScene({
        three: THREE,
        sceneDescription: {
            board: { widthMil: 4000, heightMil: 4000, thicknessMil: 62 },
            externalPlacements: designators.map((designator, index) => ({
                designator,
                mountSide: 'top',
                rotationDeg: 0,
                positionMil: { x: index * 800, y: 0, z: 31 },
                externalModel
            }))
        },
        externalModelsGroup: group,
        modelLoaderOptions: { createVrmlLoader: () => new VRMLLoader() }
    })
    assert.deepEqual(diagnostics, [])
    assert.equal(group.children.length, designators.length)
    group.updateMatrixWorld(true)
    return [...group.children]
}

/**
 * Lists places above a placed model.
 * @param {any} placed Placed model.
 * @returns {{ x: number, y: number }[]}
 */
function placesAbove(placed) {
    const box = new THREE.Box3().setFromObject(placed)
    const size = box.getSize(new THREE.Vector3())
    return Array.from({ length: 900 }, (_, index) => ({
        x: box.min.x + (((index % 30) + 0.37) / 30) * size.x,
        y: box.min.y + ((Math.floor(index / 30) + 0.41) / 30) * size.y
    }))
}

test('the bodies of a placed model become one mesh that looks the same', async () => {
    const [placed] = await loadPlacedModels(['U1'])
    const places = placesAbove(placed)
    const before = seenFromAbove(placed, places)
    assert.equal(meshes(placed).length, 21)
    assert.equal(new Set(before).size, 4)

    new PcbScene3dModelMeshJoiner().join(THREE, placed)
    assert.equal(meshes(placed).length, 1)
    assert.deepEqual(seenFromAbove(placed, places), before)
})

test('components with the same model share the joined geometry', async () => {
    const placed = await loadPlacedModels(['U1', 'U2', 'U3'])
    const joiner = new PcbScene3dModelMeshJoiner()
    for (const model of placed) joiner.join(THREE, model)
    const joined = placed.map((model) => meshes(model)[0])
    assert.equal(new Set(joined.map(({ geometry }) => geometry)).size, 1)
    // Each one is highlighted on its own.
    assert.equal(new Set(joined.map((mesh) => mesh.material)).size, 3)
})

test('only the bodies of a loaded model are joined', () => {
    const createBodies = () =>
        Array.from({ length: 4 }, (_, index) => {
            const body = new THREE.Mesh(
                new THREE.BoxGeometry(5, 5, 5),
                material(0x222222)
            )
            body.position.x = index * 10
            return body
        })
    const model = new THREE.Group().add(...createBodies())
    model.userData.scene3dModel = true
    const others = createBodies()
    const placed = new THREE.Group().add(...others, model)
    new PcbScene3dModelMeshJoiner().join(THREE, placed)
    assert.deepEqual(placed.children, [...others, model])
    assert.equal(model.children.length, 1)
})

test('a joined model is picked and highlighted as before', async () => {
    const placed = await loadPlacedModels(['U1', 'U2'])
    const joiner = new PcbScene3dModelMeshJoiner()
    for (const model of placed) joiner.join(THREE, model)
    const components = new THREE.Group().add(...placed)
    const box = new THREE.Box3().setFromObject(placed[1])
    const center = box.getCenter(new THREE.Vector3())
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 5000)
    camera.position.set(center.x, center.y, 2000)
    camera.lookAt(center)
    camera.updateMatrixWorld()
    const selection = new PcbScene3dComponentPicker(THREE).pick(
        { x: 50, y: 50 },
        {
            domElement: {
                getBoundingClientRect: () => ({
                    left: 0,
                    top: 0,
                    width: 100,
                    height: 100
                })
            },
            camera,
            boardGroup: new THREE.Group(),
            componentGroups: [components]
        }
    )
    assert.equal(selection.designator, 'U2')

    const [first, second] = placed.map((model) => meshes(model)[0].material)
    const roots = new Map([['U2', new Set([placed[1]])]])
    PcbScene3dSelectionStyler.applySelection(roots, '', 'U2', 0xffcc00)
    assert.equal(second.color.getHex(), 0x000000)
    assert.equal(second.emissive.getHex(), 0xffcc00)
    assert.equal(first.emissive.getHex(), 0x000000)
    PcbScene3dSelectionStyler.applySelection(roots, 'U2', '', 0xffcc00)
    assert.equal(second.color.getHex(), 0xffffff)
    assert.equal(second.emissive.getHex(), 0x000000)
    assert.equal(second.vertexColors, true)
})

test('the highlight of an unlit material hides the colors of its vertices', () => {
    const surface = new THREE.MeshBasicMaterial({ vertexColors: true })
    const root = new THREE.Mesh(new THREE.BufferGeometry(), surface)
    const roots = new Map([['U1', new Set([root])]])
    PcbScene3dSelectionStyler.applySelection(roots, '', 'U1', 0xffcc00)
    assert.equal(surface.color.getHex(), 0xffcc00)
    assert.equal(surface.vertexColors, false)
    PcbScene3dSelectionStyler.applySelection(roots, 'U1', '', 0xffcc00)
    assert.equal(surface.color.getHex(), 0xffffff)
    assert.equal(surface.vertexColors, true)
})
