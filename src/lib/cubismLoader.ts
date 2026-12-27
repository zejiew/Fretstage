import type { Live2DParamMapping, Live2DTelemetry } from '../types/guitar';

interface CubismCoreModelLike {
  setParameterValueById?: (id: string, value: number, weight?: number) => void;
  getParameterIndex?: (id: string) => number;
  setParameterValueByIndex?: (index: number, value: number, weight?: number) => void;
}

interface Live2DModelLike {
  width: number;
  height: number;
  scale: { set: (x: number, y?: number) => void };
  anchor: { set: (x: number, y?: number) => void };
  position: { set: (x: number, y: number) => void };
  internalModel?: {
    coreModel?: CubismCoreModelLike;
  };
  motion?: (group: string) => void;
  destroy?: () => void;
}

interface PixiAppLike {
  stage: {
    addChild: (child: unknown) => void;
    removeChild: (child: unknown) => void;
  };
  renderer: {
    width: number;
    height: number;
    resize: (w: number, h: number) => void;
  };
  destroy: (removeView?: boolean, stageOptions?: unknown) => void;
}

declare global {
  interface Window {
    Live2DCubismCore?: unknown;
    PIXI?: {
      Application: new (options: Record<string, unknown>) => PixiAppLike;
      live2d?: {
        Live2DModel: {
          from: (
            url: string,
            options?: Record<string, unknown>,
          ) => Promise<Live2DModelLike>;
        };
      };
    };
  }
}

const CUBISM_CORE_CDN =
  'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js';
const PIXI_CDN = 'https://cdn.jsdelivr.net/npm/pixi.js@6.5.10/dist/browser/pixi.min.js';
const PIXI_LIVE2D_CDN =
  'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0/dist/cubism4.min.js';

const loadedScripts = new Map<string, Promise<void>>();

function loadScriptOnce(src: string): Promise<void> {
  const existing = loadedScripts.get(src);
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve();
    script.onerror = () => {
      loadedScripts.delete(src);
      reject(new Error(`加载脚本失败: ${src}`));
    };
    document.head.appendChild(script);
  });

  loadedScripts.set(src, promise);
  return promise;
}

export async function ensureCubismRuntime(): Promise<void> {
  if (!window.Live2DCubismCore) {
    await loadScriptOnce(CUBISM_CORE_CDN);
  }
  if (!window.PIXI) {
    await loadScriptOnce(PIXI_CDN);
  }
  if (!window.PIXI?.live2d?.Live2DModel) {
    await loadScriptOnce(PIXI_LIVE2D_CDN);
  }
  if (!window.PIXI?.live2d?.Live2DModel) {
    throw new Error('Live2D Cubism 4 运行时初始化失败，请检查网络或模型地址');
  }
}

export interface CubismStageHandle {
  updateTelemetry: (
    telemetry: Live2DTelemetry,
    mapping: Live2DParamMapping,
    swayIntensity: number,
    pointerX: number,
    pointerY: number,
  ) => void;
  updateTransform: (scale: number, offsetX: number, offsetY: number) => void;
  resize: (width: number, height: number) => void;
  destroy: () => void;
}

export async function mountCubismModel(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  width: number,
  height: number,
  initialScale: number,
  offsetX: number,
  offsetY: number,
): Promise<CubismStageHandle> {
  await ensureCubismRuntime();

  const PIXI = window.PIXI!;
  const app = new PIXI.Application({
    view: canvas,
    width: Math.max(200, width),
    height: Math.max(260, height),
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
  });

  const model = await PIXI.live2d!.Live2DModel.from(modelUrl, {
    autoInteract: false,
  });

  app.stage.addChild(model);
  model.anchor.set(0.5, 0.5);

  const baseWidth = Math.max(1, model.width);
  const baseHeight = Math.max(1, model.height);

  let currentScale = initialScale;
  let currentOffsetX = offsetX;
  let currentOffsetY = offsetY;
  let stageW = Math.max(200, width);
  let stageH = Math.max(260, height);

  const applyLayout = () => {
    const fitScale = Math.min((stageW * 0.92) / baseWidth, (stageH * 0.92) / baseHeight);
    model.scale.set(fitScale * currentScale);
    model.position.set(stageW * 0.5 + currentOffsetX, stageH * 0.55 + currentOffsetY);
  };

  applyLayout();

  // Smooth spring values for fluid motion
  let smoothAngleX = 0;
  let smoothAngleY = 0;
  let smoothAngleZ = 0;
  let smoothFret = 0;
  let smoothStrum = 0;
  let lastTriggerId = -1;

  const setParam = (id: string, value: number) => {
    if (!id) return;
    const core = model.internalModel?.coreModel;
    if (!core) return;
    if (typeof core.setParameterValueById === 'function') {
      core.setParameterValueById(id, value, 1);
    } else if (
      typeof core.getParameterIndex === 'function' &&
      typeof core.setParameterValueByIndex === 'function'
    ) {
      const idx = core.getParameterIndex(id);
      if (idx >= 0) core.setParameterValueByIndex(idx, value, 1);
    }
  };

  return {
    updateTelemetry(telemetry, mapping, swayIntensity, pointerX, pointerY) {
      const now = performance.now() / 1000;
      const grooveFreq = (telemetry.bpm / 60) * Math.PI;
      const playGain = telemetry.isPlaying ? swayIntensity : 0.22;

      if (telemetry.strumTriggerId !== lastTriggerId) {
        lastTriggerId = telemetry.strumTriggerId;
        const dirSign = telemetry.strumDirection === 'up' ? -1 : 1;
        smoothStrum = dirSign * (0.65 + telemetry.intensity * 0.35);
      }
      smoothStrum *= 0.84;

      const targetAngleX =
        (telemetry.fretNorm - 0.35) * 26 * playGain +
        Math.sin(now * grooveFreq * 0.5) * 7 * playGain +
        pointerX * 14;
      const targetAngleY =
        Math.sin(now * grooveFreq) * 10 * playGain -
        (telemetry.hasBend ? 8 : 0) +
        pointerY * -10;
      const targetAngleZ =
        Math.cos(now * grooveFreq * 0.5) * 9 * playGain +
        smoothStrum * 5;

      smoothAngleX += (targetAngleX - smoothAngleX) * 0.14;
      smoothAngleY += (targetAngleY - smoothAngleY) * 0.16;
      smoothAngleZ += (targetAngleZ - smoothAngleZ) * 0.14;
      smoothFret += (telemetry.fretNorm - smoothFret) * 0.18;

      setParam(mapping.headAngleX, smoothAngleX);
      setParam(mapping.headAngleY, smoothAngleY);
      setParam(mapping.headAngleZ, smoothAngleZ);
      setParam(mapping.bodyAngleX, smoothAngleX * 0.38);
      setParam(mapping.bodyAngleZ, smoothAngleZ * 0.45);
      setParam(mapping.eyeBallX, (smoothFret - 0.4) * 0.75 + pointerX * 0.35);
      setParam(
        mapping.mouthOpenY,
        telemetry.isPlaying
          ? Math.max(0, Math.min(1, telemetry.intensity * 0.45 + (telemetry.hasBend ? 0.25 : 0)))
          : 0.05,
      );
      setParam(mapping.leftHandFret, smoothFret * 2 - 1);
      setParam(mapping.rightHandStrum, smoothStrum);
    },
    updateTransform(scale, ox, oy) {
      currentScale = scale;
      currentOffsetX = ox;
      currentOffsetY = oy;
      applyLayout();
    },
    resize(w, h) {
      stageW = Math.max(200, w);
      stageH = Math.max(260, h);
      app.renderer.resize(stageW, stageH);
      applyLayout();
    },
    destroy() {
      try {
        model.destroy?.();
      } catch {
        // ignore cleanup race
      }
      try {
        app.destroy(false, { children: true });
      } catch {
        // ignore cleanup race
      }
    },
  };
}
