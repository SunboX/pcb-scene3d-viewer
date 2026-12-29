/** Assign a finish to part of a draw group without editing shared model geometry. */
export class PcbScene3dMaterialRanges {
    /** Share GPU buffers and preserve all original draw and selection indices. */
    static replace(THREE, geometry, selected, slot) {
        const view = new THREE.BufferGeometry()
        view.setIndex(geometry.index)
        for (const [name, attr] of Object.entries(geometry.attributes))
            view.setAttribute(name, attr)
        view.setDrawRange(geometry.drawRange.start, geometry.drawRange.count)
        view.userData = { ...geometry.userData }
        for (const { start, count, materialIndex } of geometry.groups) {
            let from = start
            let current = selected.has(start) ? slot : materialIndex
            for (let i = start + 3; i < start + count; i += 3) {
                const next = selected.has(i) ? slot : materialIndex
                if (current === next) continue
                view.addGroup(from, i - from, current)
                from = i
                current = next
            }
            view.addGroup(from, start + count - from, current)
        }
        return view
    }
}
