import { PcbScene3dFinishNoise } from './PcbScene3dFinishNoise.mjs'

/**
 * Small variations in the roughness of moulded compounds and plated metal.
 * STEP has no UVs. Sample in local physical units so the grain follows the
 * component and has the same scale on models authored in mm and inches.
 */
export class PcbScene3dSurfaceGrain {
    /**
     * Only decorate plain opaque model surfaces. Keep texture maps, custom
     * shaders, overlays and translucent parts under the source's control.
     * @param {any} material Material after placement batching.
     */
    static apply(material) {
        if (
            !material?.isMeshStandardMaterial ||
            material.isMeshPhysicalMaterial ||
            material.transparent ||
            material.map ||
            material.normalMap ||
            material.roughnessMap ||
            material.metalnessMap ||
            Object.hasOwn(material, 'onBeforeCompile')
        )
            return
        material.onBeforeCompile = PcbScene3dSurfaceGrain.#compile
    }

    /**
     * Fade the texture before the grains become smaller than a pixel.
     * The modulation affects reflected light only, leaving emission and
     * selection colors independent of the surface.
     * @param {object} shader Three.js standard surface shader.
     */
    static #compile(shader) {
        const vertex = '#include <project_vertex>'
        const normal = '#include <normal_fragment_maps>'
        const light = '#include <lights_fragment_end>'
        if (
            !shader.vertexShader.includes(vertex) ||
            !shader.fragmentShader.includes(normal) ||
            !shader.fragmentShader.includes(light)
        )
            return
        const varying = 'varying vec3 vSurfaceMil;\n'
        shader.vertexShader =
            varying +
            shader.vertexShader.replace(
                vertex,
                `
            ${vertex}
            vSurfaceMil = transformed * vec3(
                length(modelMatrix[0].xyz),
                length(modelMatrix[1].xyz),
                length(modelMatrix[2].xyz)
            );
        `
            )
        shader.fragmentShader =
            varying +
            PcbScene3dFinishNoise.glsl +
            shader.fragmentShader
                .replace(
                    normal,
                    `
            ${normal}
            vec3 cell = vSurfaceMil * 1.52;
            float pixel = max(length(dFdx(cell)), length(dFdy(cell)));
            float fade = 1.0 - smoothstep(0.75, 1.8, pixel);
            float grain = finishNoise(cell) * fade;
            roughnessFactor = clamp(roughnessFactor + grain * 0.024, 0.0, 1.0);
        `
                )
                .replace(
                    light,
                    `
            ${light}
            float scatter = 1.0 + grain * mix(0.52, 0.04, smoothstep(0.0, 0.8, metalnessFactor));
            reflectedLight.directSpecular *= scatter;
            reflectedLight.indirectSpecular *= scatter;
        `
                )
    }
}
