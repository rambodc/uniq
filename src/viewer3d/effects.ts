// Post effects for the 3D viewer (pmndrs postprocessing + N8AO). Loaded only when an effect is turned on.
import { HalfFloatType, type Camera, type Scene, type Vector3, type WebGLRenderer } from "three";
import { BloomEffect, DepthOfFieldEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect, type Pass } from "postprocessing";
import { N8AOPostPass } from "n8ao";

export interface EffectFlags { ao: boolean; bloom: boolean; dof: boolean; dofStrength?: number; vignette: boolean; smaa: boolean; aoHalfRes: boolean }

export interface Effects {
  render(dt: number): void;
  setSize(width: number, height: number): void;
  setFocus(target: Vector3): void;
  setDofStrength(strength: number): void;
  dispose(): void;
}

export function createEffects(renderer: WebGLRenderer, scene: Scene, camera: Camera, flags: EffectFlags, width: number, height: number): Effects {
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));
  if (flags.ao) {
    const pass = new N8AOPostPass(scene, camera, width, height);
    Object.assign(pass.configuration, { aoRadius: 2.2, distanceFalloff: 1.2, intensity: 2.6, aoSamples: flags.aoHalfRes ? 12 : 16, denoiseSamples: 8, denoiseRadius: 10, halfRes: flags.aoHalfRes, gammaCorrection: false, screenSpaceRadius: false });
    composer.addPass(pass as unknown as Pass);
  }
  if (flags.smaa) composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));
  let dof: DepthOfFieldEffect | null = null;
  if (flags.dof) { dof = new DepthOfFieldEffect(camera, { focusDistance: 60, focusRange: 160, bokehScale: 1.0, resolutionScale: 1 }); composer.addPass(new EffectPass(camera, dof)); }
  let dofStrength = Math.max(0, Math.min(100, flags.dofStrength ?? 50));
  const finals = [];
  if (flags.bloom) finals.push(new BloomEffect({ luminanceThreshold: 1.25, luminanceSmoothing: 0.25, intensity: 0.85, mipmapBlur: true, radius: 0.7 }));
  if (flags.vignette) finals.push(new VignetteEffect({ offset: 0.32, darkness: 0.5 }));
  finals.push(new ToneMappingEffect({ mode: ToneMappingMode.AGX }));
  composer.addPass(new EffectPass(camera, ...finals));
  composer.setSize(width, height, false);
  return {
    render(dt) { composer.render(dt); },
    // composer.setSize already resizes every pass, N8AO included, to the drawing-buffer size (CSS size x pixel ratio).
    // Calling ao.setSize(w, h) again with CSS pixels shrank the AO buffers on screens with pixel ratio > 1,
    // which drew a scaled, offset ghost of the scene until the composer was rebuilt.
    setSize(w, h) { composer.setSize(w, h, false); },
    setFocus(target) {
      if (!dof) return;
      dof.target = target;
      const d = camera.position.distanceTo(target);
      // Strength 0: wide in-focus band, only far background softens. Strength 100: narrow band, strong shallow focus.
      const t = dofStrength / 100;
      const wide = Math.max(40, d * 2.2);
      const narrow = Math.max(1.5, d * 0.18);
      dof.cocMaterial.focusRange = wide + (narrow - wide) * t;
      dof.bokehScale = 0.5 + 4.5 * t;
    },
    setDofStrength(strength) { dofStrength = Math.max(0, Math.min(100, strength)); },
    dispose() { composer.dispose(); },
  };
}
