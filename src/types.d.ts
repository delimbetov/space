declare module 'three/examples/jsm/capabilities/WebGPU.js' {
  const WebGPU: {
    isAvailable: () => boolean;
    getErrorMessage: () => HTMLElement;
  };

  export default WebGPU;
}

declare module 'three/webgpu' {
  import type { Camera, RenderTarget, Scene, TypedArray, WebGLRenderer, WebGLRendererParameters } from 'three';

  export class WebGPURenderer extends WebGLRenderer {
    constructor(parameters?: WebGLRendererParameters);
    init(): Promise<void>;
    renderAsync(scene: Scene, camera: Camera): Promise<void>;
    setRenderTarget(renderTarget: RenderTarget | null, activeCubeFace?: number, activeMipmapLevel?: number): void;
    readRenderTargetPixelsAsync(
      renderTarget: RenderTarget,
      x: number,
      y: number,
      width: number,
      height: number,
      textureIndex?: number,
      faceIndex?: number
    ): Promise<TypedArray>;
  }
}
