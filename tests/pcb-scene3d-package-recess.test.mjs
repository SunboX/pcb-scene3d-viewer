import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { PcbScene3dPackageRecess } from '../src/PcbScene3dPackageRecess.mjs'

/**
 * Draw a moulded body and an electrically separate lead in one indexed mesh.
 * The top, wall sectors and floor use independent vertices at their seams.
 * @param {'pocket'|'bore'|'print'|'countersink'} kind Feature on the top surface.
 * @returns {THREE.Mesh} A synthetic grouped component.
 */
function component(kind) {
    const geometry = new THREE.BufferGeometry()
    const positions = []
    const indices = []
    const outline = [
        new THREE.Vector2(-5, -3.5),
        new THREE.Vector2(5, -3.5),
        new THREE.Vector2(5, 3.5),
        new THREE.Vector2(-5, 3.5)
    ]
    const rim = Array.from({ length: 24 }, (_, i) => {
        const angle = (2 * Math.PI * i) / 24
        return new THREE.Vector2(
            -3.6 + 0.55 * Math.cos(angle),
            2.2 + 0.55 * Math.sin(angle)
        )
    })

    /** Append one independently indexed surface in the given material slot. */
    function surface(points, triangles, slot) {
        const base = positions.length / 3
        const start = indices.length
        for (const point of points) positions.push(...point)
        for (const triangle of triangles) {
            for (const index of triangle) indices.push(base + index)
        }
        geometry.addGroup(start, indices.length - start, slot)
    }

    /** Triangulate a horizontal face with its outward winding. */
    function cap(z, hole) {
        const triangles = THREE.ShapeUtils.triangulateShape(
            outline,
            hole ? [rim] : []
        )
        if (!z) triangles.forEach((face) => face.reverse())
        const points = hole ? [...outline, ...rim] : outline
        surface(
            points.map(({ x, y }) => [x, y, z]),
            triangles,
            0
        )
    }

    /** Join a sequence of edges vertically, facing inward for the opening. */
    function wall(points, base, slot) {
        const vertices = []
        const triangles = []
        for (const { x, y } of points) {
            const i = vertices.length
            const narrow = slot && kind === 'countersink'
            const u = narrow ? -3.6 + (x + 3.6) * 0.25 : x
            const v = narrow ? 2.2 + (y - 2.2) * 0.25 : y
            vertices.push([u, v, base], [x, y, 2])
            if (i) triangles.push([i - 2, i, i + 1], [i - 2, i + 1, i - 1])
        }
        if (slot) triangles.forEach((face) => face.reverse())
        surface(vertices, triangles, slot)
    }

    cap(2, true)
    cap(0, kind === 'bore')
    wall([...outline, outline[0]], 0, 0)
    const base = kind === 'bore' ? 0 : kind === 'print' ? 2 : 2 - 0.24
    if (kind !== 'print') {
        wall(rim.slice(0, 13), base, 2)
        wall([...rim.slice(12), rim[0]], base, 1)
    }
    if (kind !== 'bore' && kind !== 'countersink') {
        const points = rim.map(({ x, y }) => [x, y, base])
        const floor = THREE.ShapeUtils.triangulateShape(rim, [])
        surface(points, floor, 1)
    }

    // No material change separates the real contact from the silver marking.
    const lead = new THREE.BoxGeometry(1, 0.5, 0.35).translate(5.8, 0, 0.175)
    const start = indices.length
    const offset = positions.length / 3
    positions.push(...lead.attributes.position.array)
    for (const i of lead.index.array) indices.push(offset + i)
    const last = geometry.groups.at(-1)
    last.count += indices.length - start

    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(positions, 3)
    )
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const body = new THREE.MeshStandardMaterial({
        color: 0x24262a,
        metalness: 0,
        roughness: 0.84
    })
    const silver = new THREE.MeshStandardMaterial({
        color: 0xcacccd,
        metalness: 0.83,
        roughness: 0.4
    })
    const plating = silver.clone()
    plating.color.setHex(0xbcbfc0)
    return new THREE.Mesh(geometry, [body, silver, plating])
}

/**
 * Match displayed triangles by their coordinates even if regrouped.
 * @param {THREE.Mesh} mesh Grouped model.
 * @returns {Map<string,object>} Assigned material and location per triangle.
 */
function faces(mesh) {
    const result = new Map()
    const { groups, attributes, index } = mesh.geometry
    for (const { start, count, materialIndex } of groups) {
        for (let i = start; i < start + count; i += 3) {
            const points = [i, i + 1, i + 2].map((k) =>
                new THREE.Vector3().fromBufferAttribute(
                    attributes.position,
                    index?.getX(k) ?? k
                )
            )
            const key = points
                .map((p) => p.toArray().join(','))
                .sort()
                .join('|')
            assert.ok(!result.has(key), 'each triangle is drawn once')
            result.set(key, {
                material: mesh.material[materialIndex],
                lead: points.every((p) => p.x > 5)
            })
        }
    }
    return result
}

/**
 * Check every displayed face while retaining the original shared buffers.
 * @param {'pocket'|'bore'|'print'|'countersink'} kind Top feature.
 * @param {boolean} bottom Whether the case faces down.
 */
function verify(kind, bottom) {
    const mesh = component(kind)
    const source = mesh.geometry
    const groups = source.groups.map((group) => ({ ...group }))
    const indices = source.index.array.slice()
    const positions = source.attributes.position.array.slice()
    const normals = source.attributes.normal.array.slice()
    const materials = [...mesh.material]
    const rgb = materials.map((m) => m.color.toArray())
    const original = faces(mesh)
    const sign = bottom ? -1 : 1
    const scale = 1000 / 25.4
    const matrix = new THREE.Matrix4()
        .makeTranslation(135, -72, sign * 31)
        .multiply(
            new THREE.Matrix4().makeRotationZ(THREE.MathUtils.degToRad(28))
        )
        .multiply(
            new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(0.7))
        )
        .scale(new THREE.Vector3(scale, sign * scale, sign * scale))

    PcbScene3dPackageRecess.apply(THREE, mesh, matrix, bottom)
    assert.deepEqual(source.groups, groups)
    assert.deepEqual(source.index.array, indices)
    assert.deepEqual(source.attributes.position.array, positions)
    assert.deepEqual(source.attributes.normal.array, normals)
    assert.deepEqual(
        materials.map((m) => m.color.toArray()),
        rgb
    )

    const displayed = faces(mesh)
    assert.equal(displayed.size, original.size)
    for (const [key, { material, lead }] of original) {
        const finish = displayed.get(key)?.material
        assert.ok(
            finish?.isMeshStandardMaterial,
            'the source surface is present'
        )
        if (kind === 'pocket' && !lead && material !== materials[0]) {
            assert.equal(finish.metalness, 0, 'matte wall and floor')
            assert.ok(finish.roughness >= 0.8)
            assert.ok(finish.color.toArray().every((v, i) => v <= rgb[0][i]))
        } else {
            assert.deepEqual(
                finish.color.toArray(),
                rgb[materials.indexOf(material)]
            )
            if (material !== materials[0]) assert.ok(finish.metalness > 0.7)
            else assert.equal(finish.metalness, 0)
        }
    }
}

test('a blind recess shares the matte package finish while its lead stays metallic', () => {
    verify('pocket', false)
    verify('pocket', true)
})

test('a through bore and a flat printed disc retain their own finishes', () => {
    verify('bore', false)
    verify('print', false)
    verify('countersink', true)
})
