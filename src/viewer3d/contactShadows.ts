// Contact shadows: a soft dark footprint where things touch the ground, rendered once from below (three's contact-shadow technique).
import { Mesh, MeshBasicMaterial, MeshDepthMaterial, OrthographicCamera, PlaneGeometry, ShaderMaterial, WebGLRenderTarget, type Object3D, type Scene, type WebGLRenderer, type Color, type Texture } from "three";
import { HorizontalBlurShader } from "three/examples/jsm/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/examples/jsm/shaders/VerticalBlurShader.js";

export interface ContactArea { minX: number; maxX: number; minZ: number; maxZ: number; y: number }

export class ContactShadows {
  readonly plane: Mesh;
  private rt: WebGLRenderTarget; private rtBlur: WebGLRenderTarget; private cam: OrthographicCamera;
  private depthMat: MeshDepthMaterial; private blurH: ShaderMaterial; private blurV: ShaderMaterial; private blurPlane: Mesh;
  constructor(area: ContactArea, res: number, height = 4) {
    const w = area.maxX - area.minX, d = area.maxZ - area.minZ, rx = res, rz = Math.round(res * d / w);
    this.rt = new WebGLRenderTarget(rx, rz); this.rt.texture.generateMipmaps = false;
    this.rtBlur = new WebGLRenderTarget(rx, rz); this.rtBlur.texture.generateMipmaps = false;
    const geo = new PlaneGeometry(w, d).rotateX(Math.PI / 2);
    this.plane = new Mesh(geo, new MeshBasicMaterial({ map: this.rt.texture, transparent: true, opacity: 0.85, depthWrite: false }));
    this.plane.scale.y = -1; this.plane.renderOrder = 1; this.plane.name = "ContactShadows";
    this.plane.position.set((area.minX + area.maxX) / 2, area.y, (area.minZ + area.maxZ) / 2);
    this.blurPlane = new Mesh(geo); this.blurPlane.visible = false;
    this.cam = new OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0, height);
    this.cam.rotation.x = Math.PI / 2; this.cam.position.copy(this.plane.position);
    this.depthMat = new MeshDepthMaterial(); this.depthMat.depthTest = false; this.depthMat.depthWrite = false;
    this.depthMat.onBeforeCompile = (shader) => {
      shader.uniforms.darkness = { value: 1.6 };
      shader.fragmentShader = "uniform float darkness;\n" + shader.fragmentShader.replace("gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );", "gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );");
    };
    this.blurH = new ShaderMaterial(HorizontalBlurShader); this.blurH.depthTest = false;
    this.blurV = new ShaderMaterial(VerticalBlurShader); this.blurV.depthTest = false;
  }
  /** Re-renders the footprint. `exclude` (ground meshes, overlays) are hidden while it renders. */
  update(renderer: WebGLRenderer, scene: Scene, exclude: Object3D[], blur = 1.4) {
    const prevBg = scene.background as Color | Texture | null, prevOverride = scene.overrideMaterial, prevFog = scene.fog, prevTarget = renderer.getRenderTarget(), prevClear = renderer.getClearAlpha();
    const vis = exclude.map((o) => o.visible); exclude.forEach((o) => { o.visible = false; }); this.plane.visible = false;
    scene.background = null; scene.fog = null; scene.overrideMaterial = this.depthMat;
    renderer.setClearAlpha(0); renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, this.cam);
    scene.overrideMaterial = prevOverride;
    for (let i = 0; i < 2; i++) this.blur(renderer, (blur * (i ? 0.4 : 1)));
    renderer.setRenderTarget(prevTarget); renderer.setClearAlpha(prevClear);
    scene.background = prevBg; scene.fog = prevFog; exclude.forEach((o, i) => { o.visible = vis[i]; }); this.plane.visible = true;
  }
  private blur(renderer: WebGLRenderer, amount: number) {
    this.blurPlane.visible = true;
    this.blurPlane.material = this.blurH; this.blurH.uniforms.tDiffuse.value = this.rt.texture; this.blurH.uniforms.h.value = amount / 256;
    renderer.setRenderTarget(this.rtBlur); renderer.render(this.blurPlane, this.cam);
    this.blurPlane.material = this.blurV; this.blurV.uniforms.tDiffuse.value = this.rtBlur.texture; this.blurV.uniforms.v.value = amount / 256;
    renderer.setRenderTarget(this.rt); renderer.render(this.blurPlane, this.cam);
    this.blurPlane.visible = false;
  }
  dispose() { this.rt.dispose(); this.rtBlur.dispose(); this.plane.geometry.dispose(); (this.plane.material as MeshBasicMaterial).dispose(); this.depthMat.dispose(); this.blurH.dispose(); this.blurV.dispose(); }
}
