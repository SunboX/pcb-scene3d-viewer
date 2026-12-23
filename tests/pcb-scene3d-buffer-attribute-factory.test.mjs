import assert from 'node:assert/strict'
import test from 'node:test'

import * as THREE from 'three'

import { PcbScene3dBufferAttributeFactory } from '../src/PcbScene3dBufferAttributeFactory.mjs'

test('positions with 64-bit numbers become 32-bit attributes', () => {
    const values = new Float64Array([0.1, -2.5, 1e-3])
    const attribute = PcbScene3dBufferAttributeFactory.createFloat32(
        THREE,
        values,
        3
    )

    assert.ok(attribute.array instanceof Float32Array)
    assert.deepEqual([...attribute.array], [...values].map(Math.fround))
    assert.equal(attribute.count, 1)
})

test('arrays the GPU can read are used without a copy', () => {
    const positions = new Float32Array([1, 2, 3])
    const indices = new Uint32Array([0, 1, 2])

    assert.equal(
        PcbScene3dBufferAttributeFactory.createFloat32(THREE, positions, 3)
            .array,
        positions
    )
    assert.equal(
        PcbScene3dBufferAttributeFactory.createUint32(THREE, indices, 1).array,
        indices
    )
})
