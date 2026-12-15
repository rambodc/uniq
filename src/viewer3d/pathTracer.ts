// "Ray-traced" mode: three-gpu-pathtracer refines a path-traced image while the camera is still. Loaded only when turned on.
import { Color, type Camera, type Object3D, type Scene, type Texture, type WebGLRenderer } from "three";
import { GradientEquirectTexture, WebGLPathTracer } from "three-gpu-pathtracer";

export interface PathTracer {
  /** Builds the BVH from what is visible now. Hide anything the path tracer cannot draw (custom shaders) before calling. */
  prepare(scene: Scene, camera: Camera, sky: [string, string]): Promise<void>;
  updateCamera(): void;
  renderSample(): void;
  readonly samples: number;
  background: Texture;
  dispose(): void;
}

export function createPathTracer(renderer: WebGLRenderer, mobile: boolean): PathTracer {
  const tracer = new WebGLPathTracer(renderer);
  tracer.bounces = mobile ? 3 : 5;
  tracer.filterGlossyFactor = 0.5;
  tracer.renderScale = mobile ? 0.5 : 0.75;
  tracer.tiles.set(mobile ? 2 : 3, mobile ? 2 : 3);
  tracer.minSamples = 1; tracer.renderDelay = 0; tracer.fadeDuration = 250;
  tracer.dynamicLowRes = false; tracer.rasterizeScene = false;
  const background = new GradientEquirectTexture(256);
  return {
    async prepare(scene, camera, sky) {
      background.topColor = new Color(sky[0]); background.bottomColor = new Color(sky[1]); background.exponent = 2; background.update();
      // Let the "Preparing" badge paint, then build the BVH on the main thread (a few hundred ms for the rig).
      await new Promise((r) => setTimeout(r, 60));
      tracer.setScene(scene, camera);
    },
    updateCamera() { tracer.updateCamera(); },
    renderSample() { tracer.renderSample(); },
    get samples() { return tracer.samples; },
    background,
    dispose() { tracer.dispose(); background.dispose(); },
  };
}

export type { Object3D };
