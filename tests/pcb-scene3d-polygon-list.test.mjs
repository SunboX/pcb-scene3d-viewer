import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbScene3dPolygonList } from '../src/PcbScene3dPolygonList.mjs'

/**
 * Lists the polygons as arrays of their own.
 * @param {PcbScene3dPolygonList} list Polygons.
 * @returns {number[][]}
 */
function toArrays(list) {
    return Array.from({ length: list.count }, (_, index) => [
        ...list.values.subarray(
            index ? list.endOf(index - 1) : 0,
            list.endOf(index)
        )
    ])
}

test('polygon list keeps copies of polygons in their order', () => {
    const list = new PcbScene3dPolygonList()
    const source = [9, 1, 2, 3, 4, 5, 6, 9]

    list.add(source, 1, 7)
    list.add(new Float32Array([7, 8, 0.5]), 0, 3)
    source.fill(0)

    assert.deepEqual(toArrays(list), [
        [1, 2, 3, 4, 5, 6],
        [7, 8, 0.5]
    ])
})

test('polygon list counts a polygon as soon as it is closed', () => {
    const list = new PcbScene3dPolygonList()
    list.add([1, 2, 3], 0, 3)

    // Somebody writes a polygon and drops it.
    const dropped = list.open(6)
    list.values.set([4, 4, 4, 4, 4, 4], dropped)
    assert.equal(list.count, 1)

    const start = list.open(6)
    assert.equal(start, dropped)
    list.values.set([5, 6, 7], start)
    list.close(start + 3)
    assert.deepEqual(toArrays(list), [
        [1, 2, 3],
        [5, 6, 7]
    ])
})

test('polygon list grows with its polygons and keeps them', () => {
    const list = new PcbScene3dPolygonList()
    const polygons = Array.from({ length: 700 }, (_, index) => [
        index,
        index + 0.25,
        -index
    ])
    for (const polygon of polygons) list.add(polygon, 0, 3)

    assert.deepEqual(toArrays(list), polygons)
})

test('polygon list forgets its last polygons and uses their place again', () => {
    const list = new PcbScene3dPolygonList()
    for (const value of [1, 2, 3]) list.add([value, value, value], 0, 3)

    list.truncate(1)
    assert.deepEqual(toArrays(list), [[1, 1, 1]])
    list.add([4, 4, 4], 0, 3)
    assert.deepEqual(toArrays(list), [
        [1, 1, 1],
        [4, 4, 4]
    ])
    list.truncate()
    assert.equal(list.count, 0)
    assert.equal(list.open(3), 0)
})
