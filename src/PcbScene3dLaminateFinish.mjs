import { PcbScene3dFinishNoise } from './PcbScene3dFinishNoise.mjs'

/** The sawn resin and fabric on the edges of a generated PCB. */
export class PcbScene3dLaminateFinish {
    /**
     * Install after worker transfer. Only material slot one belongs to the
     * cut laminate. The cap, plated bores and mask recesses are independent.
     * @param {any} mesh A board extrusion in centered board coordinates.
     */
    static apply(mesh) {
        if (!Array.isArray(mesh.material)) return
        const [mask, edge] = mesh.material
        if (
            !edge?.isMeshStandardMaterial ||
            !mask?.color ||
            edge.map ||
            Object.hasOwn(edge, 'onBeforeCompile')
        )
            return
        const geometry = mesh.geometry
        const wall = geometry.groups.find(
            ({ materialIndex }) => materialIndex === 1
        )
        if (!wall) return
        const half = Math.abs(geometry.attributes.position.getZ(wall.start))
        if (!(half > 0)) return
        if (geometry.attributes.laminateCoverage)
            edge.defines = { ...edge.defines, LAMINATE_COVERAGE: 1 }

        // Use the live, linear mask color. Uniform values must stay per
        // material even when several contours share a shader program.
        const color = mesh.userData.scene3dAssemblyMaskColor
        const lacquer = Number.isInteger(color)
            ? mask.color.clone().setHex(color)
            : mask.color
        edge.onBeforeCompile = (shader) => {
            this.#compile(shader, lacquer, half)
        }
    }

    /**
     * Soft layers follow the local XY plane. Shorter strands, resin pockets
     * and tool chatter change the reflection without moving the cut contour.
     * @param {object} shader Standard material shader.
     * @param {any} color Mask in linear RGB.
     * @param {number} half Distance to a face in mil.
     */
    static #compile(shader, color, half) {
        const vertex = '#include <project_vertex>'
        const surface = '#include <normal_fragment_maps>'
        if (
            !shader.vertexShader.includes(vertex) ||
            !shader.fragmentShader.includes(surface)
        )
            return
        shader.uniforms.laminateMask = { value: color }
        shader.uniforms.laminateHalf = { value: half }
        const varying = `
            varying vec3 vLaminate;
            varying vec2 vCoating;
        `
        shader.vertexShader =
            varying +
            `
            #ifdef LAMINATE_COVERAGE
                attribute vec2 laminateCoverage;
            #endif
        ` +
            shader.vertexShader.replace(
                vertex,
                `
            ${vertex}
            vLaminate = transformed;
            #ifdef LAMINATE_COVERAGE
                vCoating = laminateCoverage;
            #else
                vCoating = vec2(1.);
            #endif
        `
            )
        shader.fragmentShader =
            varying +
            PcbScene3dFinishNoise.glsl +
            `
            uniform vec3 laminateMask;
            uniform float laminateHalf;
        ` +
            shader.fragmentShader.replace(
                surface,
                `
            ${surface}
            vec3 p = vLaminate;
            vec3 dx = dFdx(-vViewPosition);
            vec3 dy = dFdy(-vViewPosition);
            float pixel = max(length(dFdx(p)),length(dFdy(p)));
            float zPixel = fwidth(p.z);
            float fine = 1. - smoothstep(0.35,1.35,pixel);
            float medium = 1. - smoothstep(1.0,3.8,pixel);
            float broad = 1. - smoothstep(2.5,9.,zPixel);
            float warp = finishNoise(p * vec3(0.021,0.021,0.07));
            float height = p.z + 1.1 * warp;
            float layers = finishNoise(vec3(p.xy * 0.009,height * 0.245)) * broad;
            float fibre = finishNoise(vec3(p.xy * 0.115,height * 0.91)) * medium;
            float ply = finishNoise(vec3(p.xy * 0.002, height * 0.52)) * (1. - smoothstep(0.65,2.4,zPixel));
            float tooth = finishNoise(p * vec3(0.68,0.68,0.14)) * medium;
            float resin = finishNoise(p * 1.75) * fine;
            float relief = 0.49 * layers + 0.26 * ply + 0.23 * fibre + 0.10 * tooth + 0.12 * resin;
            vec3 u = cross(dy,normal);
            vec3 v = cross(normal,dx);
            float area = dot(dx,u);
            vec3 slope = u * dFdx(relief) + v * dFdy(relief);
            normal = normalize(normal - slope * sign(area) / max(abs(area),1e-7));

            // Light transmitted through either coating scatters locally in
            // the resin. No influence from a face with an open mask window.
            float penetration = min(9.,laminateHalf * 0.38);
            vec2 depth = max(vec2(0.),laminateHalf + vec2(-height,height));
            float tint = dot(vCoating,exp(-depth / penetration));
            vec3 filterColor = laminateMask / max(0.16,max(max(laminateMask.r,
                laminateMask.g),laminateMask.b));
            vec3 transmission = mix(vec3(1.),filterColor,0.58 * tint);
            diffuseColor.rgb *= transmission * (0.71 + layers * 0.42 + ply * 0.28
                + fibre * 0.35 + tooth * 0.09 + resin * 0.42);
            roughnessFactor = clamp(0.8 - fibre * 0.14 + resin * 0.16,0.,1.);
        `
            )
    }
}
