import type { Adjust } from './types';

/**
 * Colour adjustment on the GPU. CSS canvas filters are not dependable in iPhone web views,
 * so the same shader runs everywhere and the preview matches the export.
 */
const VERT = `attribute vec2 p; varying vec2 uv;
void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`;
const FRAG = `precision mediump float; varying vec2 uv; uniform sampler2D tex;
uniform float brightness, contrast, saturation, warmth, fade;
void main(){
  vec4 px = texture2D(tex, uv); vec3 c = px.rgb;
  c += brightness * .35;
  c = (c - .5) * (1. + contrast * (contrast > 0. ? 1. : .6)) + .5;
  c = mix(vec3(dot(c, vec3(.2126,.7152,.0722))), c, 1. + saturation);
  c += vec3(warmth, warmth * .15, -warmth) * .18;
  c = c * (1. - fade * .25) + fade * .12;
  gl_FragColor = vec4(clamp(c, 0., 1.) * px.a, px.a);
}`;
const KEYS = ['brightness', 'contrast', 'saturation', 'warmth', 'fade'] as const;

export const isNeutral = (a: Adjust) => KEYS.every((k) => Math.abs(a[k]) < 0.005);

export class ColorPass {
  readonly canvas = document.createElement('canvas');
  private gl: WebGLRenderingContext | null = null;
  private loc: Partial<Record<(typeof KEYS)[number], WebGLUniformLocation | null>> = {};

  constructor() {
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.gl = null;
    });
    this.canvas.addEventListener('webglcontextrestored', () => this.setup());
    this.setup();
  }

  private setup() {
    const gl = this.canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    if (!gl) return;
    const program = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of KEYS) this.loc[k] = gl.getUniformLocation(program, k);
    this.gl = gl;
  }

  /** Returns the adjusted picture, or the original if the GPU is unavailable right now. */
  apply(source: CanvasImageSource, width: number, height: number, a: Adjust): CanvasImageSource {
    const gl = this.gl;
    if (!gl || gl.isContextLost() || isNeutral(a)) return source;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    for (const k of KEYS) gl.uniform1f(this.loc[k] ?? null, a[k]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }

  dispose() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.gl = null;
  }
}
