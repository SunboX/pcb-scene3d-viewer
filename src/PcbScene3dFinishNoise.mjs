/** Smooth, board-local value noise in three dimensions. No UV seams at bends. */
export class PcbScene3dFinishNoise {
    // Hash four corners of a slice together. Keep the lattice coordinates
    // small so highp floats retain fine detail on large assembly panels.
    static glsl = `
        vec4 finishSlice(vec3 cell) {
            vec4 h = fract(mod(cell.x + vec4(0.,1.,0.,1.),251.) * 0.1031
                         + mod(cell.y + vec4(0.,0.,1.,1.),241.) * 0.3973
                         + mod(cell.z,239.) * 0.2137);
            h = fract((h * 61.0 + 29.0) * h);
            return fract((h * 37.0 + 23.0) * h);
        }
        float finishNoise(vec3 p) {
            vec3 cell = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            vec4 n = mix(finishSlice(cell),finishSlice(cell + vec3(0.,0.,1.)),f.z);
            return mix(mix(n.x,n.y,f.x), mix(n.z,n.w,f.x), f.y) - 0.5;
        }
    `
}
