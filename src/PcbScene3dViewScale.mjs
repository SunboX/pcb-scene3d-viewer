import { PcbAssemblySceneFrame } from './PcbAssemblySceneFrame.mjs'

/**
 * Resolves per-view scene scale transforms for PCB 3D presets.
 */
export class PcbScene3dViewScale {
    /**
     * Resolves the scene-scale transform for one named preset. A scene that
     * counts `y` down is mirrored, so that the board shows the right way
     * round. A scene that counts `y` up is shown as it is.
     * @param {string} preset Preset name.
     * @param {{ yAxis?: string, coordinateSystem?: string } | null} [sceneDescription] Scene coordinate metadata.
     * @returns {{ x: number, y: number, z: number }}
     */
    static resolve(preset, sceneDescription = null) {
        const normalizedPreset = String(preset || 'isometric').toLowerCase()

        if (PcbAssemblySceneFrame.resolve(sceneDescription).ySign > 0) {
            return { x: 1, y: 1, z: 1 }
        }

        return normalizedPreset === 'top'
            ? { x: 1, y: -1, z: 1 }
            : normalizedPreset === 'bottom'
              ? { x: -1, y: 1, z: 1 }
              : { x: 1, y: -1, z: 1 }
    }
}
