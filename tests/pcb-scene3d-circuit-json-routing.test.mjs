import assert from 'node:assert/strict'
import test from 'node:test'

import { PcbScene3dCircuitJsonAdapter } from '../src/PcbScene3dCircuitJsonAdapter.mjs'

/**
 * Builds a minimal board for adapter route tests.
 * @returns {object}
 */
function createBoard() {
    return {
        type: 'pcb_board',
        pcb_board_id: 'board_1',
        center: { x: 0, y: 0 },
        width: 10,
        height: 10,
        thickness: 1.6
    }
}

test('PcbScene3dCircuitJsonAdapter maps route vias and adjacent surface traces', () => {
    const renderModel = PcbScene3dCircuitJsonAdapter.build([
        createBoard(),
        {
            type: 'pcb_trace',
            pcb_trace_id: 'trace_with_via',
            route: [
                {
                    route_type: 'wire',
                    x: 1,
                    y: 1,
                    width: 0.2,
                    layer: 'top'
                },
                {
                    route_type: 'via',
                    x: 2,
                    y: 1,
                    from_layer: 'top',
                    to_layer: 'bottom',
                    via_diameter: 0.4
                },
                {
                    route_type: 'wire',
                    x: 2,
                    y: 3,
                    width: 0.2,
                    layer: '32'
                }
            ]
        }
    ])
    const [topTrack, bottomTrack] = renderModel.detail.tracks
    const [via] = renderModel.detail.vias

    assert.equal(renderModel.detail.vias.length, 1)
    assert.equal(Math.round(via.x), 79)
    assert.equal(Math.round(via.y), 39)
    assert.equal(Math.round(via.diameter), 16)
    assert.equal(Math.round(via.holeDiameter), 8)
    assert.equal(renderModel.detail.tracks.length, 2)
    assert.equal(topTrack.layerId, 1)
    assert.equal(Math.round(topTrack.x1), 39)
    assert.equal(Math.round(topTrack.x2), 79)
    assert.equal(bottomTrack.layerId, 32)
    assert.equal(Math.round(bottomTrack.y1), 39)
    assert.equal(Math.round(bottomTrack.y2), 118)
})

test('PcbScene3dCircuitJsonAdapter skips inner-only route vias and tracks', () => {
    const renderModel = PcbScene3dCircuitJsonAdapter.build([
        createBoard(),
        {
            type: 'pcb_trace',
            pcb_trace_id: 'inner_route',
            route: [
                {
                    route_type: 'wire',
                    x: 0,
                    y: 0,
                    width: 0.15,
                    layer: 'top'
                },
                {
                    route_type: 'via',
                    x: 1,
                    y: 0,
                    from_layer: 'top',
                    to_layer: 'inner2',
                    via_diameter: 0.3
                },
                {
                    route_type: 'wire',
                    x: 2,
                    y: 0,
                    width: 0.15,
                    layer: 'inner2'
                },
                {
                    route_type: 'via',
                    x: 3,
                    y: 0,
                    from_layer: 'inner2',
                    to_layer: 'inner3',
                    via_diameter: 0.3
                },
                {
                    route_type: 'wire',
                    x: 4,
                    y: 0,
                    width: 0.15,
                    layer: 'inner3'
                }
            ]
        }
    ])

    assert.equal(renderModel.detail.vias.length, 1)
    assert.equal(Math.round(renderModel.detail.vias[0].x), 39)
    assert.equal(renderModel.detail.tracks.length, 1)
    assert.equal(renderModel.detail.tracks[0].layerId, 1)
    assert.equal(Math.round(renderModel.detail.tracks[0].x2), 39)
})

test('PcbScene3dCircuitJsonAdapter maps through-pad route tracks', () => {
    const renderModel = PcbScene3dCircuitJsonAdapter.build([
        createBoard(),
        {
            type: 'pcb_trace',
            pcb_trace_id: 'through_pad_trace',
            route: [
                {
                    route_type: 'through_pad',
                    start: { x: 1, y: 1 },
                    end: { x: 3, y: 1 },
                    width: 0.25,
                    start_layer: 'top',
                    end_layer: 'bottom',
                    pcb_plated_hole_id: 'hole_1'
                }
            ]
        }
    ])
    const [track] = renderModel.detail.tracks

    assert.equal(renderModel.detail.tracks.length, 1)
    assert.equal(track.layerId, 1)
    assert.equal(Math.round(track.x1), 39)
    assert.equal(Math.round(track.x2), 118)
    assert.equal(Math.round(track.width), 10)
})

/** Verifies that only copper on the outer faces has a place in the scene. */
test('PcbScene3dCircuitJsonAdapter leaves copper pours on inner layers out', () => {
    const { detail } = PcbScene3dCircuitJsonAdapter.build([
        createBoard(),
        ...['top', 'inner1', 'inner2', 'bottom'].map((layer) => ({
            type: 'pcb_copper_pour',
            pcb_copper_pour_id: 'pour_' + layer,
            shape: 'polygon',
            layer,
            points: [
                { x: 0, y: 0 },
                { x: 2, y: 0 },
                { x: 2, y: 2 }
            ]
        }))
    ])

    assert.deepEqual(
        detail.polygons.map(({ sourceId, layer }) => [sourceId, layer]),
        [
            ['pour_top', 'top'],
            ['pour_bottom', 'bottom']
        ]
    )
})

/** Verifies that a pad on an inner layer does not show up on the top. */
test('PcbScene3dCircuitJsonAdapter leaves pads on inner layers out', () => {
    const { detail } = PcbScene3dCircuitJsonAdapter.build([
        createBoard(),
        ...['top', 'inner1', 'inner2', 'bottom'].map((layer, index) => ({
            type: 'pcb_smtpad',
            pcb_smtpad_id: 'pad_' + layer,
            shape: 'rect',
            layer,
            x: index,
            y: 0,
            width: 0.5,
            height: 0.5
        }))
    ])

    assert.deepEqual(
        detail.pads.map((pad) => [
            Math.round(pad.x),
            pad.sizeTopX > 0,
            pad.sizeBottomX > 0
        ]),
        [
            [0, true, false],
            [118, false, true]
        ]
    )
})

/** Verifies that spokes lie on the face of their plane, not of their hole. */
test('PcbScene3dCircuitJsonAdapter leaves thermal spokes of inner planes out', () => {
    const layerIds = (layers) =>
        PcbScene3dCircuitJsonAdapter.build([
            createBoard(),
            {
                type: 'pcb_plated_hole',
                pcb_plated_hole_id: 'hole',
                shape: 'circle',
                x: 1,
                y: 1,
                hole_diameter: 0.5,
                outer_diameter: 1,
                layers: ['top', 'inner1', 'inner2', 'bottom']
            },
            {
                type: 'pcb_ground_plane',
                pcb_ground_plane_id: 'plane',
                source_pcb_ground_plane_id: 'source_plane',
                source_net_id: 'net'
            },
            ...layers.map((layer, index) => ({
                type: 'pcb_ground_plane_region',
                pcb_ground_plane_region_id: 'region_' + index,
                pcb_ground_plane_id: 'plane',
                layer,
                points: [
                    { x: 0, y: 0 },
                    { x: 2, y: 0 },
                    { x: 2, y: 2 }
                ]
            })),
            {
                type: 'pcb_thermal_spoke',
                pcb_thermal_spoke_id: 'spoke',
                pcb_ground_plane_id: 'plane',
                pcb_plated_hole_id: 'hole',
                shape: 'radial',
                spoke_count: 1,
                spoke_thickness: 0.2,
                spoke_inner_diameter: 1,
                spoke_outer_diameter: 2
            }
        ]).detail.tracks.map((track) => track.layerId)

    assert.deepEqual(layerIds(['inner1']), [])
    assert.deepEqual(layerIds(['inner2', 'inner1']), [])
    assert.deepEqual(layerIds(['top']), [1])
    assert.deepEqual(layerIds(['bottom']), [32])
    assert.deepEqual(layerIds(['inner1', 'bottom']), [32])
    assert.deepEqual(layerIds([]), [1])
})

/**
 * Builds a trace that changes its side in a via.
 * @param {string} id Trace ID.
 * @param {object} [via] More fields of the via on the route.
 * @returns {object}
 */
function createTraceWithVia(id, via = {}) {
    return {
        type: 'pcb_trace',
        pcb_trace_id: id,
        route: [
            { route_type: 'wire', x: 1, y: 1, width: 0.2, layer: 'top' },
            {
                route_type: 'via',
                x: 2,
                y: 1,
                from_layer: 'top',
                to_layer: 'bottom',
                outer_diameter: 0.6,
                hole_diameter: 0.3,
                ...via
            },
            { route_type: 'wire', x: 2, y: 3, width: 0.2, layer: 'bottom' }
        ]
    }
}

test('a via on the routes of several traces is built once as its own row states it', () => {
    const own = {
        type: 'pcb_via',
        pcb_via_id: 'via',
        x: 2,
        y: 1,
        outer_diameter: 0.6,
        hole_diameter: 0.3,
        layers: ['top', 'bottom'],
        is_tented: false
    }
    const other = createTraceWithVia('b', {
        from_layer: 'bottom',
        to_layer: 'top'
    })
    const { vias, tracks } = PcbScene3dCircuitJsonAdapter.build([
        createBoard(),
        createTraceWithVia('a'),
        other,
        own
    ]).detail
    assert.equal(vias.length, 1)
    // Points on a route do not state that the via is bare.
    assert.equal(vias[0].isTentingTop, false)
    assert.equal(vias[0].isTentingBottom, false)
    assert.equal(tracks.length, 4)

    // Without a row of its own the first trace tells what the via is like.
    const { vias: routed } = PcbScene3dCircuitJsonAdapter.build([
        createBoard(),
        createTraceWithVia('a'),
        other,
        createTraceWithVia('c', { x: 4 })
    ]).detail
    assert.deepEqual(
        routed.map(({ x }) => Math.round(x)),
        [79, 157]
    )
})

test('vias between other layers at the same place stay', () => {
    const blind = {
        type: 'pcb_via',
        pcb_via_id: 'blind',
        x: 2,
        y: 1,
        outer_diameter: 0.4,
        hole_diameter: 0.2,
        layers: ['top', 'inner1']
    }
    const build = (via) =>
        PcbScene3dCircuitJsonAdapter.build([
            createBoard(),
            blind,
            createTraceWithVia('a', via)
        ]).detail.vias

    assert.equal(build({ to_layer: 'inner1' }).length, 1)
    assert.equal(build({ from_layer: 'inner2' }).length, 2)
    // A row without a size describes nothing.
    delete blind.outer_diameter
    assert.equal(build({ to_layer: 'inner1' }).length, 2)
})
