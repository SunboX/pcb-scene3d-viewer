import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dComponentPicker } from '../src/PcbScene3dComponentPicker.mjs'

const CENTER = { x: 150, y: 120 }

/**
 * Builds one box component above or below the board.
 * @param {string} designator Component designator.
 * @param {number} z Height of the box center.
 * @returns {THREE.Group}
 */
function createComponent(designator, z) {
    const root = new THREE.Group()
    root.userData.scene3dSelection = { designator, sourceType: 'fake' }
    root.position.z = z
    root.add(
        new THREE.Mesh(
            new THREE.BoxGeometry(20, 20, 20),
            new THREE.MeshBasicMaterial()
        )
    )
    return root
}

/**
 * Builds a view that looks straight down on a board with given components.
 * @param {...THREE.Object3D} components Component roots.
 * @returns {{ pick: (position?: { x: number, y: number }) => any, board: THREE.Mesh, components: THREE.Group }}
 */
function createView(...components) {
    const scene = new THREE.Scene()
    const board = new THREE.Mesh(new THREE.BoxGeometry(200, 200, 10), [
        ...Array.from({ length: 6 }, () => new THREE.MeshBasicMaterial())
    ])
    const boardGroup = new THREE.Group().add(board)
    const componentGroup = new THREE.Group()
    components.forEach((component) => componentGroup.add(component))
    scene.add(boardGroup, componentGroup)

    const camera = new THREE.PerspectiveCamera(40, 1, 1, 5000)
    camera.position.set(0, 0, 500)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()

    const picker = new PcbScene3dComponentPicker(THREE)
    const domElement = {
        getBoundingClientRect: () => ({
            left: 50,
            top: 20,
            width: 200,
            height: 200
        })
    }
    return {
        board,
        components: componentGroup,
        pick: (position = CENTER) =>
            picker.pick(position, {
                domElement,
                camera,
                boardGroup,
                componentGroups: [componentGroup, undefined]
            })
    }
}

test('PcbScene3dComponentPicker picks the component under the pointer only', () => {
    const view = createView(createComponent('U1', 20))

    assert.equal(view.pick()?.designator, 'U1')
    assert.equal(view.pick({ x: 60, y: 30 }), null)
})

test('PcbScene3dComponentPicker picks the nearest of stacked components', () => {
    const view = createView(
        createComponent('U1', 20),
        createComponent('U2', 60)
    )

    assert.equal(view.pick()?.designator, 'U2')
})

test('PcbScene3dComponentPicker does not pick components behind the board', () => {
    const view = createView(createComponent('U1', -20))

    assert.equal(view.pick(), null)

    // A board that is not drawn, as below an assembly model, hides nothing.
    view.board.material.forEach((material) => (material.visible = false))
    assert.equal(view.pick()?.designator, 'U1')
})

test('PcbScene3dComponentPicker passes components that are not drawn', () => {
    const hidden = createComponent('U2', 60)
    const view = createView(createComponent('U1', 20), hidden)
    hidden.visible = false

    assert.equal(view.pick()?.designator, 'U1')

    view.components.visible = false
    assert.equal(view.pick(), null)
})

test('PcbScene3dComponentPicker passes models without a selection', () => {
    const model = createComponent('', 60)
    delete model.userData.scene3dSelection
    const view = createView(createComponent('U1', 20), model)

    assert.equal(view.pick()?.designator, 'U1')
})
