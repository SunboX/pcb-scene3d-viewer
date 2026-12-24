import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync } from 'fflate'
import * as THREE from 'three'
import { PcbModelArchiveExporter } from '../src/PcbModelArchiveExporter.mjs'
import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'
import { PcbScene3dComponentKey } from '../src/PcbScene3dComponentKey.mjs'
import { PcbScene3dExternalCompanionFallback } from '../src/PcbScene3dExternalCompanionFallback.mjs'
import { PcbScene3dFallbackBodyFactory } from '../src/PcbScene3dFallbackBodyFactory.mjs'
import { PcbScene3dSelectionIndexBuilder } from '../src/PcbScene3dSelectionIndexBuilder.mjs'
import { PcbScene3dSelectionInspectorRenderer } from '../src/PcbScene3dSelectionInspectorRenderer.mjs'
import { PcbScene3dSelectionMarkerFactory } from '../src/PcbScene3dSelectionMarkerFactory.mjs'
import { PcbScene3dStaticBodyFactory } from '../src/PcbScene3dStaticBodyFactory.mjs'

/**
 * Builds a board with one body and one model per part.
 * @param {[string, string][]} parts Component id and reference of every part.
 * @returns {object[]}
 */
function createBoard(parts) {
    return [
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 0, y: 0 },
            width: 100,
            height: 20,
            thickness: 1.6
        },
        ...parts.flatMap(([id, name], index) => [
            {
                type: 'source_component',
                source_component_id: 'source_' + id,
                name,
                ftype: 'simple_chip'
            },
            {
                type: 'pcb_component',
                pcb_component_id: id,
                source_component_id: 'source_' + id,
                center: { x: index * 10 - 40, y: 0 },
                layer: 'top',
                rotation: 0,
                width: 4,
                height: 4
            },
            {
                type: 'cad_component',
                cad_component_id: 'cad_' + id,
                pcb_component_id: id,
                source_component_id: 'source_' + id,
                position: { x: index * 10 - 40, y: 0, z: 0.8 },
                model_step_url: 'https://models.invalid/' + id + '.step'
            }
        ])
    ]
}

const LOGOS = [
    ['logo_a', 'LOGO'],
    ['r_1', 'R1'],
    ['logo_b', 'LOGO']
]

test('scenes write a component key only where the designator is not enough', () => {
    const scene = PcbScene3dCircuitJsonAdapter.build(createBoard(LOGOS))
    const names = ({ designator, componentKey }) => [designator, componentKey]
    const expected = [
        ['LOGO', 'logo_a'],
        ['R1', undefined],
        ['LOGO', 'logo_b']
    ]

    assert.deepEqual(scene.components.map(names), expected)
    assert.deepEqual(scene.externalPlacements.map(names), expected)
    assert.equal('componentKey' in scene.components[1], false)
    assert.deepEqual(scene.components.map(PcbScene3dComponentKey.of), [
        'logo_a',
        'R1',
        'logo_b'
    ])
})

test('selections find the body, the model and the marker of one component', () => {
    const scene = PcbScene3dCircuitJsonAdapter.build(createBoard(LOGOS))
    const index = PcbScene3dSelectionIndexBuilder.build(scene)

    assert.deepEqual([...index.keys()], ['logo_a', 'R1', 'logo_b'])
    assert.equal(index.get('logo_b').component, scene.components[2])
    assert.equal(
        index.get('logo_b').externalPlacement,
        scene.externalPlacements[2]
    )

    const centers = ['logo_a', 'logo_b'].map((key) => {
        const marker = PcbScene3dSelectionMarkerFactory.build(
            THREE,
            scene,
            key,
            (x, y) => ({ x, y })
        )
        const position = marker.children[0].geometry.getAttribute('position')
        return (position.getX(0) + position.getX(1)) / 2
    })
    centers.forEach((center, position) => {
        const { boardPositionMil } = scene.components[position * 2]
        assert.ok(Math.abs(center - boardPositionMil.x) < 0.01)
    })
})

test('picked bodies carry the key of their component', () => {
    const scene = PcbScene3dCircuitJsonAdapter.build(createBoard(LOGOS))
    const picked = scene.components.map(
        (component) =>
            PcbScene3dFallbackBodyFactory.build(THREE, component).rootGroup
                .userData.scene3dSelection.designator
    )

    assert.deepEqual(picked, ['logo_a', 'R1', 'logo_b'])
    assert.equal(
        PcbScene3dStaticBodyFactory.resolveSelectionKey({
            designator: 'LOGO',
            componentKey: 'logo_b'
        }),
        'logo_b'
    )
})

test('the inspector shows the designator of a component selected by key', () => {
    const scene = PcbScene3dCircuitJsonAdapter.build(createBoard(LOGOS))
    const selectionEntry =
        PcbScene3dSelectionIndexBuilder.build(scene).get('logo_b')
    const html = PcbScene3dSelectionInspectorRenderer.renderSelected({
        designator: 'logo_b',
        selectionEntry,
        adjustment: {
            scale: { x: 1, y: 1, z: 1 },
            rotationDeg: { x: 0, y: 0, z: 0 },
            offsetMil: { x: 0, y: 0, z: 0 }
        },
        translate: (key) => key
    })

    assert.match(html, /<dd>LOGO<\/dd>/)
    assert.doesNotMatch(html, /<dd>logo_b<\/dd>/)
    assert.match(html, /data-scene-3d-component-visibility="logo_b"/)
})

test('a partial model keeps the body of its own component only', () => {
    const base = { designator: 'LOGO', positionMil: { x: 0, y: 0, z: 0 } }
    const scene = {
        externalPlacements: [
            {
                ...base,
                componentKey: 'logo_a',
                externalModel: { origin: 'embedded' },
                projection: { source: 'model-anchor-fallback', boundsMil: {} }
            }
        ]
    }
    const kept = PcbScene3dExternalCompanionFallback.findKept({
        ...scene,
        components: ['logo_a', 'logo_b'].map((componentKey) => ({
            ...base,
            componentKey
        }))
    })

    assert.deepEqual(
        [...kept].map((component) => component.componentKey),
        ['logo_a']
    )
})

test('companion bodies of a large board are found without comparing everything', () => {
    const at = (index) => ({
        designator: 'U' + index,
        mountSide: 'top',
        positionMil: { x: index * 1000, y: 0 }
    })
    const numbers = Array.from({ length: 400 }, (_value, index) => index)
    let reads = 0
    const scene = {
        components: numbers.map(at),
        externalPlacements: numbers.map((index) => ({
            ...at(index),
            externalModel: { origin: 'embedded' },
            projection:
                index % 100 === 0
                    ? { source: 'model-anchor-fallback', boundsMil: {} }
                    : { boundsMil: { width: 9, depth: 9, height: 9 } }
        })),
        staticBodyPlacements: numbers.map((index) => ({
            ...at(index),
            get geometry() {
                reads += 1
                return {
                    kind: index === 100 ? 'extruded-polygon' : 'cylinder',
                    verticesMil: [
                        { x: 0, y: 0 },
                        { x: 9, y: 0 },
                        { x: 9, y: 9 }
                    ]
                }
            }
        }))
    }

    const kept = PcbScene3dExternalCompanionFallback.findKept(scene)

    assert.deepEqual(
        [...kept].map(({ designator }) => designator),
        ['U0', 'U200', 'U300']
    )
    assert.equal(reads, numbers.length)
})

test('stitched exports build components with one designator on their own', async () => {
    const bodies = ['stack_a', 'stack_b'].map((componentKey, index) => ({
        designator: 'STACK',
        componentKey,
        mountSide: 'top',
        positionMil: { x: index * 100, y: 0, z: 20 },
        coLocatedVariantGroupKey: componentKey
    }))
    const build = async (stitchedDesignators) =>
        Object.keys(
            unzipSync(
                (
                    await PcbModelArchiveExporter.buildArchive({
                        archiveBaseName: 'stacks',
                        includeRawModels: false,
                        stitchedDesignators,
                        modelMeshLoader: (placement) => ({
                            name: placement.externalModel.name,
                            vertices: [
                                [0, 0, 0],
                                [10, 0, 0],
                                [0, 10, 0],
                                [0, 0, 10]
                            ],
                            faces: [
                                [0, 2, 1],
                                [0, 1, 3],
                                [1, 2, 3],
                                [2, 0, 3]
                            ]
                        }),
                        sceneDescription: {
                            staticBodyPlacements: bodies.map((body) => ({
                                ...body,
                                geometry: {
                                    kind: 'cylinder',
                                    radiusMil: 10,
                                    heightMil: 40
                                }
                            })),
                            externalPlacements: bodies.map((body) => ({
                                ...body,
                                externalModel: {
                                    name: body.componentKey + '.step',
                                    format: 'step',
                                    payloadText: 'ISO-10303-21;'
                                }
                            }))
                        }
                    })
                ).archiveBytes
            )
        )

    assert.deepEqual(await build(['stack_b']), [
        'stitched-components/STACK.step'
    ])
    assert.deepEqual(await build(['STACK']), [
        'stitched-components/STACK.step',
        'stitched-components/STACK--2.step'
    ])
})
