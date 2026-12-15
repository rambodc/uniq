declare module "n8ao" {
  import type { Camera, Scene } from "three";
  export class N8AOPostPass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: Record<string, unknown>;
    setSize(width: number, height: number): void;
  }
}
