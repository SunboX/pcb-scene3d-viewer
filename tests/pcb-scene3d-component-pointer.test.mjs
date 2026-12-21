import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PcbScene3dComponentPointer } from '../src/PcbScene3dComponentPointer.mjs'

/**
 * Canvas double with real event dispatch and a class list.
 */
class FakeCanvas extends EventTarget {
    /** @type {Set<string>} */
    classes = new Set()

    /** @type {{ toggle: (name: string, enabled: boolean) => void }} */
    classList = {
        toggle: (name, enabled) =>
            enabled ? this.classes.add(name) : this.classes.delete(name)
    }

    /** @returns {boolean} */
    get isPointing() {
        return this.classes.has(PcbScene3dComponentPointer.HOVER_CLASS)
    }

    /**
     * @param {string} type Event type.
     * @param {object} [init] Pointer event fields.
     * @returns {void}
     */
    send(type, init = {}) {
        this.dispatchEvent(
            Object.assign(new Event(type), {
                pointerType: 'mouse',
                button: 0,
                buttons: 0,
                clientX: 0,
                clientY: 0,
                ...init
            })
        )
    }
}

/**
 * Mounts a pointer on a canvas whose left 100 pixels show one component.
 * @param {import('node:test').TestContext} t Test context.
 * @returns {{ canvas: FakeCanvas, pointer: PcbScene3dComponentPointer, scene: { width: number }, picks: object[], selections: any[], nextFrame: () => void }}
 */
function mountPointer(t) {
    const originalWindow = globalThis.window
    const frames = new Map()
    let frameId = 0
    globalThis.window = {
        requestAnimationFrame(callback) {
            frames.set(++frameId, callback)
            return frameId
        },
        cancelAnimationFrame: (id) => frames.delete(id)
    }
    t.after(() => {
        globalThis.window = originalWindow
    })

    const canvas = new FakeCanvas()
    const scene = { width: 100 }
    const picks = []
    const selections = []
    const pointer = new PcbScene3dComponentPointer(canvas, {
        pick: (position) => {
            picks.push(position)
            return position.x < scene.width ? { designator: 'U1' } : null
        },
        select: (selection) => selections.push(selection)
    })
    return {
        canvas,
        pointer,
        scene,
        picks,
        selections,
        nextFrame: () => {
            const callbacks = [...frames.values()]
            frames.clear()
            callbacks.forEach((callback) => callback())
        }
    }
}

test('PcbScene3dComponentPointer points while the mouse is over a component', (t) => {
    const { canvas, nextFrame } = mountPointer(t)

    canvas.send('pointermove', { clientX: 50 })
    nextFrame()
    assert.equal(canvas.isPointing, true)

    canvas.send('pointermove', { clientX: 150 })
    nextFrame()
    assert.equal(canvas.isPointing, false)

    canvas.send('pointermove', { clientX: 50 })
    nextFrame()
    canvas.send('pointerleave')
    assert.equal(canvas.isPointing, false)
})

test('PcbScene3dComponentPointer looks for a component once per frame', (t) => {
    const { canvas, picks, nextFrame } = mountPointer(t)

    for (const clientX of [10, 20, 30]) {
        canvas.send('pointermove', { clientX })
    }
    assert.equal(picks.length, 0)

    nextFrame()
    assert.deepEqual(picks, [{ x: 30, y: 0 }])
})

test('PcbScene3dComponentPointer stops pointing while the view is dragged', (t) => {
    const { canvas, picks, selections, nextFrame } = mountPointer(t)
    canvas.send('pointermove', { clientX: 50 })
    nextFrame()
    picks.length = 0

    for (const [button, buttons] of [
        [0, 1],
        [2, 2]
    ]) {
        canvas.send('pointerdown', { button, buttons, clientX: 50 })
        assert.equal(canvas.isPointing, false)
        canvas.send('pointermove', { button: -1, buttons, clientX: 80 })
        nextFrame()
        assert.equal(canvas.isPointing, false)
        assert.equal(picks.length, 0)

        canvas.send('pointerup', { button, clientX: 80 })
        nextFrame()
        assert.equal(canvas.isPointing, true)
        picks.length = 0
    }
    assert.deepEqual(selections, [])
})

test('PcbScene3dComponentPointer looks again when the view changes', (t) => {
    const { canvas, pointer, scene, picks, nextFrame } = mountPointer(t)
    pointer.refresh()
    nextFrame()
    assert.equal(picks.length, 0)

    canvas.send('pointermove', { clientX: 50 })
    nextFrame()
    scene.width = 10
    pointer.refresh()
    nextFrame()
    assert.equal(canvas.isPointing, false)
})

test('PcbScene3dComponentPointer does not point for a finger', (t) => {
    const { canvas, selections, nextFrame } = mountPointer(t)
    const touch = { pointerType: 'touch', clientX: 50 }

    canvas.send('pointerdown', { ...touch, buttons: 1 })
    canvas.send('pointerup', touch)
    nextFrame()

    assert.equal(canvas.isPointing, false)
    assert.deepEqual(selections, [{ designator: 'U1' }])
})

test('PcbScene3dComponentPointer selects by primary click and clears beside components', (t) => {
    const { canvas, selections } = mountPointer(t)

    canvas.send('pointerdown', { clientX: 50, buttons: 1 })
    canvas.send('pointerup', { clientX: 52 })
    canvas.send('pointerdown', { clientX: 150, buttons: 1 })
    canvas.send('pointerup', { clientX: 150 })
    canvas.send('pointerdown', { button: 2, buttons: 2, clientX: 50 })
    canvas.send('pointerup', { button: 2, clientX: 50 })

    assert.deepEqual(selections, [{ designator: 'U1' }, null])
})

test('PcbScene3dComponentPointer lets go of the canvas when disposed', (t) => {
    const { canvas, pointer, picks, nextFrame } = mountPointer(t)
    canvas.send('pointermove', { clientX: 50 })
    pointer.dispose()
    canvas.send('pointermove', { clientX: 50 })
    nextFrame()

    assert.equal(canvas.isPointing, false)
    assert.equal(picks.length, 0)
})

test('3D styles show the pointing hand over components and the closed hand while dragging', async () => {
    const css = await readFile(
        new URL('../src/styles/scene3d.css', import.meta.url),
        'utf8'
    )
    const hover = css.indexOf(
        '.scene-3d__canvas.' + PcbScene3dComponentPointer.HOVER_CLASS + ' {'
    )
    const active = css.indexOf('.scene-3d__canvas:active {')

    assert.match(css.slice(hover, active), /\{\s*cursor: pointer;\s*\}/)
    assert.match(css.slice(active), /^[^{]+\{\s*cursor: grabbing;\s*\}/)
    // Both rules weigh the same, so the later one wins while a button is held.
    assert.ok(hover > 0 && active > hover)
})
