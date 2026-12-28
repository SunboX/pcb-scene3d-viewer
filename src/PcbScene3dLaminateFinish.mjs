import { PcbScene3dLaminatePours } from './PcbScene3dLaminatePours.mjs'
import { PcbScene3dFinishNoise } from './PcbScene3dFinishNoise.mjs'

/** The sawn resin and fabric on the edges of a generated PCB. */
export class PcbScene3dLaminateFinish {
    static #coatings = new WeakMap()

    /** All contours use the same local coordinates and share one coverage texture. */
    static attachPours(THREE, groups, metal) {
        const boards = []
        groups.get('board')?.traverse?.((mesh) => {
            if (this.#coatings.has(mesh)) boards.push(mesh)
        })
        if (!boards.length) return
        const pours = PcbScene3dLaminatePours.create(THREE, boards, metal)
        if (!pours) return
        const layer = groups.get('copper')
        pours.visible = {
            /** Layer visibility can change without rebuilding the board. */
            get value() {
                return layer?.visible !== false
            }
        }
        let remaining = boards.length
        for (const mesh of boards) {
            const edge = mesh.material[1]
            this.#coatings.get(mesh).pours = pours
            edge.defines = { ...edge.defines, LAMINATE_POURS: 1 }
            edge.needsUpdate = true
            /** Release the map with the last contour, even on an early board change. */
            const release = () => {
                edge.removeEventListener('dispose', release)
                if (--remaining === 0) pours.texture.dispose()
            }
            edge.addEventListener('dispose', release)
        }
    }

    /**
     * Install after worker transfer. Only material slot one belongs to the
     * cut laminate. The cap, plated bores and mask recesses are independent.
     * @param {any} mesh A board extrusion in centered board coordinates.
     * @param {any} [root] Generated board group containing any separate assembly films.
     */
    static apply(mesh, root) {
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
        const coating = { top: mask.color, bottom: mask.color }
        if (Number.isInteger(color)) {
            const fallback = mask.color.clone().setHex(color)
            const suffix = mesh.name.replace(/^board-contour/, '')
            for (const side of ['top', 'bottom']) {
                const film = root?.getObjectByName?.(
                    'board-solder-mask-' + side + suffix
                )
                coating[side] = film?.material.color ?? fallback
            }
        }
        this.#coatings.set(mesh, coating)
        edge.onBeforeCompile = (shader) => {
            this.#compile(shader, coating, half)
        }
    }

    /**
     * Soft layers follow the local XY plane. Shorter strands, resin pockets
     * and tool chatter change the reflection without moving the cut contour.
     * @param {object} shader Standard material shader.
     * @param {object} coating Live face materials and optional pour coverage.
     * @param {number} half Distance to a face in mil.
     */
    static #compile(shader, coating, half) {
        const vertex = '#include <project_vertex>'
        const surface = '#include <normal_fragment_maps>'
        if (
            !shader.vertexShader.includes(vertex) ||
            !shader.fragmentShader.includes(surface)
        )
            return
        shader.uniforms.laminateMask = { value: coating.top }
        shader.uniforms.laminateBack = { value: coating.bottom }
        const { pours } = coating
        if (pours) {
            shader.uniforms.laminatePours = { value: pours.texture }
            shader.uniforms.laminateTransform = { value: pours.transform }
            shader.uniforms.laminateCopperVisible = pours.visible
            shader.uniforms.laminateTopPour = {
                value: pours.colors[0] ?? coating.top
            }
            shader.uniforms.laminateBottomPour = {
                value: pours.colors[1] ?? coating.bottom
            }
        }
        shader.uniforms.laminateHalf = { value: half }
        const varying = `
            varying vec3 vLaminate;
            varying vec2 vCoating;
            #ifdef LAMINATE_POURS
                varying vec2 vInward;
            #endif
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
            #ifdef LAMINATE_POURS
                vInward = -normal.xy;
            #endif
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
            uniform vec3 laminateBack;
            uniform float laminateHalf;
            #ifdef LAMINATE_POURS
                uniform sampler2D laminatePours;
                uniform vec4 laminateTransform;
                uniform bool laminateCopperVisible;
                uniform vec3 laminateTopPour;
                uniform vec3 laminateBottomPour;
                vec2 pourAt(vec2 xy) {
                    vec2 uv = xy * laminateTransform.xy + laminateTransform.zw;
                    if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 0.5) return vec2(0.);
                    return vec2(texture2D(laminatePours,uv).r,
                        texture2D(laminatePours,uv+vec2(0.,0.5)).r);
                }
            #endif
            vec3 laminateFilter(vec3 film) {
                return film / max(0.16,max(max(film.r,film.g),film.b));
            }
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
            vec3 topFilm = laminateMask;
            vec3 bottomFilm = laminateBack;
            #ifdef LAMINATE_POURS
                if (laminateCopperVisible) {
                    // Sample the coating inward up to half a board thickness.
                    // A narrow setback between a pour and the saw cut is common.
                    vec2 stepIn = vInward * min(9.,laminateHalf * 0.25);
                    vec2 nearby = 0.25 * (pourAt(p.xy + stepIn) + pourAt(p.xy + stepIn * 2.)
                        + pourAt(p.xy + stepIn * 3.) + pourAt(p.xy + stepIn * 4.));
                    topFilm = mix(topFilm,laminateTopPour,0.6 * nearby.x);
                    bottomFilm = mix(bottomFilm,laminateBottomPour,0.6 * nearby.y);
                }
            #endif
            vec2 weight = vCoating * exp(-depth / penetration) *
                (1. - smoothstep(vec2(0.45),vec2(1.),depth / laminateHalf));
            vec3 transmitted = weight.x * laminateFilter(topFilm) +
                weight.y * laminateFilter(bottomFilm);
            vec3 scattered = weight.x * topFilm + weight.y * bottomFilm;
            vec3 transmission = vec3(1. - 0.58 * (weight.x + weight.y)) + 0.58 * transmitted;
            diffuseColor.rgb = (diffuseColor.rgb * transmission + 0.20 * scattered) *
                (0.71 + layers * 0.42 + ply * 0.28 + fibre * 0.35 + tooth * 0.09 + resin * 0.42);
            roughnessFactor = clamp(0.8 - fibre * 0.14 + resin * 0.16,0.,1.);
        `
            )
    }
}
