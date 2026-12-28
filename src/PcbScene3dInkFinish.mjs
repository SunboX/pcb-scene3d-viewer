/** Fine ink relief applied after batching, at the same physical scale on both faces. */
export class PcbScene3dInkFinish {
    /** Use the coverage sheet of raster glyphs for the roll-off of their edges. */
    static apply(mesh) {
        const material = mesh.material
        if (!mesh.isMesh || !material?.isMeshStandardMaterial) return
        mesh.receiveShadow = true
        if (material.alphaMap) {
            material.bumpMap = material.alphaMap
            material.bumpScale = 0.28
        }
        material.onBeforeCompile = PcbScene3dInkFinish.#compile
    }

    /**
     * Vary the normal on two small length scales, leaving the shape of the
     * lettering, pigment RGB and coverage unchanged. Suppress both scales as
     * they become smaller than a pixel. Derivatives follow the actual slope
     * on each side so the pattern stays fixed while orbiting.
     */
    static #compile(shader) {
        const vertex = '#include <project_vertex>'
        const surface = '#include <normal_fragment_maps>'
        if (
            !shader.vertexShader.includes(vertex) ||
            !shader.fragmentShader.includes(surface)
        )
            return
        const varying = 'varying vec3 vInk;\n'
        shader.vertexShader =
            varying +
            shader.vertexShader.replace(
                vertex,
                `
            ${vertex}
            // A batch can contain both faces, but every ink triangle belongs
            // to one side of the board's XY plane. Clip the far side before
            // its raised relief can project past the laminate at a cut.
            float inkZ = (modelMatrix * vec4(transformed, 1.)).z;
            float eyeZ = isOrthographic ? viewMatrix[2].z : cameraPosition.z;
            if (inkZ * eyeZ <= 0.) gl_Position = vec4(0., 0., 2., 1.);
            vInk = vec3(transformed.xy, abs(normal.z));
        `
            )
        shader.fragmentShader =
            varying +
            `
            float inkGrain(vec2 p) {
                vec2 cell = floor(p);
                vec2 f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                vec4 keys = mod(cell.x + vec4(0.,1.,0.,1.), 251.)
                          + 251. * mod(cell.y + vec4(0.,0.,1.,1.), 239.);
                vec4 h = fract(keys * 0.1031);
                h = fract((h * 61.0 + 29.0) * h);
                return mix(mix(h.x,h.y,f.x), mix(h.z,h.w,f.x), f.y) - 0.5;
            }
        ` +
            shader.fragmentShader.replace(
                surface,
                `
            ${surface}
            vec3 inkU = dFdx(-vViewPosition);
            vec3 inkV = dFdy(-vViewPosition);
            float inkPixel = max(length(inkU), length(inkV));
            float inkFade = 1.0 - smoothstep(0.35, 1.15, inkPixel);
            float inkFine = 1.0 - smoothstep(0.09, 0.36, inkPixel);
            float inkCoarse = inkGrain(vInk.xy * 1.15) * inkFade;
            float inkDust = inkGrain(vInk.xy * 3.8) * inkFine;
            float inkHeight = inkCoarse * 0.085 + inkDust * 0.028;
            vec3 inkX = cross(inkV, normal);
            vec3 inkY = cross(normal, inkU);
            float inkArea = dot(inkU, inkX);
            vec3 inkSlope = inkX * dFdx(inkHeight) + inkY * dFdy(inkHeight);
            normal = normalize(normal - sign(inkArea) * inkSlope / max(abs(inkArea), 1e-7));
            float inkRim = 1.0 - smoothstep(0.60, 1.0, vInk.z);
            diffuseColor.rgb *= 1.0 - 0.20 * inkRim * inkFade + 0.10 * inkDust;
            roughnessFactor = clamp(roughnessFactor + 0.10 * inkCoarse, 0.0, 1.0);
        `
            )
    }
}
