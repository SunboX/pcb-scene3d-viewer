import { PcbScene3dGeometryTransfer } from './PcbScene3dGeometryTransfer.mjs'

/**
 * Draws the union of the selected copper into a mask using the board camera.
 * The outline is measured in screen pixels so even a narrow trace remains
 * visible at a distance. The depth-tested component silhouettes clip both
 * the copper and the outline.
 */
export class PcbScene3dNetHighlightPass {
    #mask
    #target
    #screen
    #veil
    #replace
    #redraw
    #theme = null
    #styleDirty = true

    /**
     * @param {any} THREE Three.js namespace.
     * @param {any} copper Owned group of selected copper.
     * @param {() => void} redraw Repaint when the host changes the theme.
     */
    constructor(THREE, copper, redraw) {
        this.#redraw = redraw
        this.#replace = THREE.ReplaceStencilOp
        this.#mask = new THREE.Scene()
        this.#mask.matrixAutoUpdate = false
        this.#mask.background = new THREE.Color(0)
        this.#mask.overrideMaterial = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            side: THREE.DoubleSide,
            depthTest: false,
            depthWrite: false,
            toneMapped: false
        })
        this.#mask.add(copper)
        this.#target = new THREE.WebGLRenderTarget(1, 1, {
            depthBuffer: false,
            samples: 4
        })
        this.#screen = new THREE.Mesh(
            new THREE.PlaneGeometry(2, 2),
            new THREE.ShaderMaterial({
                transparent: true,
                depthTest: false,
                depthWrite: false,
                toneMapped: false,
                stencilWrite: true,
                stencilWriteMask: 0,
                stencilFunc: THREE.EqualStencilFunc,
                stencilRef: 0,
                uniforms: {
                    mask: { value: this.#target.texture },
                    pixel: { value: new THREE.Vector2() },
                    core: { value: new THREE.Color() },
                    edge: { value: new THREE.Color() },
                    veil: { value: new THREE.Color() },
                    opacity: { value: 0.4 }
                },
                vertexShader: `
                    varying vec2 coord;
                    void main() {
                        coord = uv;
                        gl_Position = vec4(position.xy, 0.0, 1.0);
                    }`,
                fragmentShader: `
                    varying vec2 coord;
                    uniform sampler2D mask;
                    uniform vec2 pixel;
                    uniform vec3 core, edge;

                    // Probe eight directions, including the diagonals.
                    float ring(float radius) {
                        vec2 d = pixel * radius;
                        vec2 s = d * 0.707107;
                        float a = max(texture2D(mask, coord + vec2(d.x, 0.)).r,
                                      texture2D(mask, coord - vec2(d.x, 0.)).r);
                        float b = max(texture2D(mask, coord + vec2(0., d.y)).r,
                                      texture2D(mask, coord - vec2(0., d.y)).r);
                        float c = max(texture2D(mask, coord + s).r,
                                      texture2D(mask, coord - s).r);
                        float e = max(texture2D(mask, coord + vec2(s.x, -s.y)).r,
                                      texture2D(mask, coord - vec2(s.x, -s.y)).r);
                        return max(max(a, b), max(c, e));
                    }

                    void main() {
                        float center = texture2D(mask, coord).r;
                        float copper = max(center, smoothstep(0.08, 0.85, ring(0.75)));
                        float rim = max(ring(1.6), ring(2.8));
                        vec4 outline = vec4(edge, 0.92 * smoothstep(0., 0.8, rim));
                        gl_FragColor = mix(outline, vec4(core, 1.), copper);
                    }`
            })
        )
        this.#screen.frustumCulled = false
        this.#veil = new THREE.Mesh(
            this.#screen.geometry,
            new THREE.ShaderMaterial({
                uniforms: this.#screen.material.uniforms,
                vertexShader: this.#screen.material.vertexShader,
                fragmentShader: `
                    uniform vec3 veil;
                    uniform float opacity;
                    void main() {
                        gl_FragColor = vec4(veil, opacity);
                    }`,
                transparent: true,
                depthTest: false,
                depthWrite: false,
                toneMapped: false
            })
        )
        this.#veil.frustumCulled = false
    }

    /**
     * As the normal depth test picks the front surface, remember whether
     * it belongs to a part. A back-side part hidden by the substrate must
     * not cut a hole in a trace on the front. No second model draw is needed.
     * @param {any} renderer Host renderer.
     * @param {any} scene Live Three.js scene.
     * @param {any} camera Current board camera.
     * @param {Map<string, any>} groups Runtime groups.
     */
    drawScene(renderer, scene, camera, groups) {
        const previous = new Map()
        try {
            for (const [kind, group] of groups) {
                if (!group.visible) continue
                const component =
                    kind === 'fallback-bodies' ||
                    kind === 'static-bodies' ||
                    kind === 'external-models' ||
                    kind === 'selection-marker'
                for (const root of group.children) {
                    const front =
                        component &&
                        root.userData?.scene3dPlacementType !== 'board-assembly'
                    root.traverseVisible((mesh) => {
                        if (!mesh.material) return
                        for (const material of Array.isArray(mesh.material)
                            ? mesh.material
                            : [mesh.material]) {
                            if (!material || previous.has(material)) continue
                            previous.set(material, {
                                stencilWrite: material.stencilWrite,
                                stencilZPass: material.stencilZPass,
                                stencilRef: material.stencilRef
                            })
                            material.stencilWrite = true
                            material.stencilZPass = this.#replace
                            material.stencilRef = front ? 1 : 0
                        }
                    })
                }
            }
            renderer.render(scene, camera)
        } finally {
            for (const [material, state] of previous)
                Object.assign(material, state)
        }
    }

    /**
     * @param {any} renderer Host renderer.
     * @param {any} camera Current board camera.
     * @param {any} matrixWorld Board placement, including the view preset.
     */
    render(renderer, camera, matrixWorld) {
        const canvas = renderer.domElement
        if (!canvas.width || !canvas.height) return
        if (this.#styleDirty) this.#readStyle(canvas)
        this.#target.setSize(canvas.width, canvas.height)
        const ratio = renderer.getPixelRatio()
        this.#screen.material.uniforms.pixel.value.set(
            ratio / canvas.width,
            ratio / canvas.height
        )
        this.#mask.matrix.copy(matrixWorld)
        this.#mask.matrixWorldNeedsUpdate = true
        const target = renderer.getRenderTarget()
        const autoClear = renderer.autoClear
        try {
            renderer.setRenderTarget(this.#target)
            renderer.render(this.#mask, camera)
            renderer.setRenderTarget(target)
            renderer.autoClear = false
            renderer.render(this.#veil, camera)
            renderer.render(this.#screen, camera)
        } finally {
            renderer.autoClear = autoClear
            if (renderer.getRenderTarget() !== target)
                renderer.setRenderTarget(target)
        }
    }

    /** Frees the mask as well as all GPU objects owned by this selection. */
    dispose() {
        this.#theme?.disconnect()
        this.#target.dispose()
        this.#mask.overrideMaterial.dispose()
        this.#veil.material.dispose()
        PcbScene3dGeometryTransfer.dispose(this.#mask)
        PcbScene3dGeometryTransfer.dispose(this.#screen)
    }

    /**
     * The final pass blends directly into the display buffer, so CSS colors
     * are used in sRGB without any studio lighting or tone mapping.
     * @param {HTMLCanvasElement} canvas The viewer canvas.
     */
    #readStyle(canvas) {
        const document = canvas.ownerDocument
        const window = document?.defaultView
        const style = window?.getComputedStyle?.(canvas)
        const read = (key) =>
            style?.getPropertyValue('--scene-3d-net-' + key)?.trim()
        const uniforms = this.#screen.material.uniforms
        for (const [key, fallback] of [
            ['core', '#00dcff'],
            ['edge', '#0059ad'],
            ['veil', '#f5f7fa']
        ]) {
            uniforms[key].value
                .setStyle(read(key) || fallback)
                .convertLinearToSRGB()
        }
        const opacity = Number(read('opacity') || 0.4)
        uniforms.opacity.value = opacity >= 0 && opacity <= 1 ? opacity : 0.4
        this.#styleDirty = !canvas.isConnected
        if (!this.#theme && window?.MutationObserver) {
            this.#theme = new window.MutationObserver(() => {
                this.#styleDirty = true
                if (canvas.isConnected) this.#redraw()
            })
            this.#theme.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['class', 'data-theme', 'style']
            })
        }
    }
}
