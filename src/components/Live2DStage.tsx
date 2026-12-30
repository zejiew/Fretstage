import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { AnimeGuitaristRig } from './AnimeGuitaristRig';
import { KudryavkaGuitaristRig } from './KudryavkaGuitaristRig';
import { mountCubismModel, type CubismStageHandle } from '../lib/cubismLoader';
import type {
  Live2DEngineMode,
  Live2DTelemetry,
  StageConfig,
} from '../types/guitar';

interface Live2DStageProps {
  config: StageConfig;
  isAdminRoute: boolean;
  telemetryRef: React.MutableRefObject<Live2DTelemetry>;
  hudSnapshot: {
    isPlaying: boolean;
    bpm: number;
    targetFret: number;
    strumLabel: string;
    chordName: string | null;
    hasBend: boolean;
    hasVibrato: boolean;
  };
  onLocalConfigChange: (patch: Partial<StageConfig>) => void;
  onOpenAdminLive2D: () => void;
}

export function Live2DStage({
  config,
  isAdminRoute,
  telemetryRef,
  hudSnapshot,
  onLocalConfigChange,
  onOpenAdminLive2D,
}: Live2DStageProps) {
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const cubismCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cubismHandleRef = useRef<CubismStageHandle | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });

  const [eyeTracking, setEyeTracking] = useState(true);
  const [winkTrigger, setWinkTrigger] = useState(0);
  const [showQuickControls, setShowQuickControls] = useState(false);
  const [cubismLoading, setCubismLoading] = useState(false);
  const [cubismError, setCubismError] = useState<string | null>(null);

  const isCubismMode = config.live2dMode === 'cubism' && Boolean(config.cubismModelUrl.trim());

  // Mount & drive real Live2D Cubism 4 (.model3.json) model when configured
  useEffect(() => {
    if (!isCubismMode) {
      cubismHandleRef.current?.destroy();
      cubismHandleRef.current = null;
      setCubismError(null);
      setCubismLoading(false);
      return;
    }

    const canvas = cubismCanvasRef.current;
    const box = stageBoxRef.current;
    if (!canvas || !box) return;

    let cancelled = false;
    let rafId = 0;

    setCubismLoading(true);
    setCubismError(null);

    const rect = box.getBoundingClientRect();
    mountCubismModel(
      canvas,
      config.cubismModelUrl.trim(),
      rect.width,
      rect.height,
      config.cubismScale,
      config.cubismOffsetX,
      config.cubismOffsetY,
    )
      .then((handle) => {
        if (cancelled) {
          handle.destroy();
          return;
        }
        cubismHandleRef.current = handle;
        setCubismLoading(false);

        const tick = () => {
          if (cancelled) return;
          handle.updateTelemetry(
            telemetryRef.current,
            config.paramMapping,
            config.swayIntensity,
            eyeTracking ? pointerRef.current.x : 0,
            eyeTracking ? pointerRef.current.y : 0,
          );
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      })
      .catch((err) => {
        if (cancelled) return;
        setCubismLoading(false);
        setCubismError(
          err instanceof Error
            ? err.message
            : '无法加载 Live2D 模型，请确认 .model3.json URL 允许跨域访问',
        );
      });

    const ro = new ResizeObserver(() => {
      const r = box.getBoundingClientRect();
      cubismHandleRef.current?.resize(r.width, r.height);
    });
    ro.observe(box);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      cubismHandleRef.current?.destroy();
      cubismHandleRef.current = null;
    };
  }, [
    isCubismMode,
    config.cubismModelUrl,
    config.paramMapping,
    config.swayIntensity,
    eyeTracking,
    telemetryRef,
  ]);

  // Update Cubism transform live without reloading the model
  useEffect(() => {
    cubismHandleRef.current?.updateTransform(
      config.cubismScale,
      config.cubismOffsetX,
      config.cubismOffsetY,
    );
  }, [config.cubismScale, config.cubismOffsetX, config.cubismOffsetY]);

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    pointerRef.current = {
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    };
  };

  const handlePointerLeave = () => {
    pointerRef.current = { x: 0, y: 0 };
  };

  const switchMode = (mode: Live2DEngineMode) => {
    if (mode === 'cubism' && !config.cubismModelUrl.trim()) {
      onOpenAdminLive2D();
      return;
    }
    onLocalConfigChange({ live2dMode: mode });
  };

  return (
    <aside className="relative flex h-full min-h-[460px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-[#121725] via-[#0E121C] to-[#090C12] shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
      {/* Top Stage Header Badge */}
      <div className="flex items-center justify-between border-b border-white/8 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                hudSnapshot.isPlaying
                  ? 'animate-pulse bg-emerald-400 shadow-[0_0_8px_#34D399]'
                  : 'bg-amber-400/70'
              }`}
            />
            <h2 className="truncate text-sm font-semibold tracking-wide text-slate-100">
              {config.characterName || '弦音 · Xianyin'}
            </h2>
          </div>
          <p className="mt-0.5 truncate text-[10px] font-medium tracking-[0.16em] text-slate-400 uppercase">
            {isCubismMode ? 'Live2D Cubism 4 驱动中' : config.stageSubtitle || 'LIVE2D GUITAR STAGE'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEyeTracking((v) => !v)}
            title={eyeTracking ? '关闭视线跟随' : '开启视线跟随'}
            className={`rounded-lg border p-1.5 transition ${
              eyeTracking
                ? 'border-sky-400/40 bg-sky-500/15 text-sky-300'
                : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
            }`}
          >
            {eyeTracking ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setShowQuickControls((v) => !v)}
            title="Live2D 动作调节"
            className={`rounded-lg border p-1.5 transition ${
              showQuickControls
                ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Live2D Character Stage Viewport */}
      <div
        ref={stageBoxRef}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        onClick={() => setWinkTrigger((n) => n + 1)}
        className="relative flex-1 cursor-pointer overflow-hidden"
      >
        {/* Subtle studio stage grid / floor vignette */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28"
          style={{
            background:
              'radial-gradient(ellipse at bottom, rgba(56, 189, 248, 0.14) 0%, rgba(11, 13, 18, 0) 72%)',
          }}
        />

        {/* Built-in Interactive 2.5D Anime Guitarist Rig OR Custom Cubism 4 Canvas */}
        {isCubismMode ? (
          <div className="relative h-full w-full">
            <canvas ref={cubismCanvasRef} className="block h-full w-full" />
            {cubismLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0E16]/75 backdrop-blur-sm">
                <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                <span className="text-xs text-slate-300">正在加载 Live2D Cubism 模型...</span>
              </div>
            )}
            {cubismError && (
              <div className="absolute inset-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-rose-500/30 bg-rose-950/50 p-4 text-center backdrop-blur-md">
                <AlertCircle className="h-6 w-6 text-rose-400" />
                <p className="text-xs leading-relaxed text-rose-200">{cubismError}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLocalConfigChange({ live2dMode: 'kudryavka' });
                    }}
                    className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                  >
                    切回库特公吉他手
                  </button>
                  {isAdminRoute && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAdminLive2D();
                      }}
                      className="rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/30"
                    >
                      修改模型 URL
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : config.live2dMode === 'builtin' ? (
          <AnimeGuitaristRig
            telemetryRef={telemetryRef}
            swayIntensity={config.swayIntensity}
            eyeTracking={eyeTracking}
            pointerRef={pointerRef}
            winkTrigger={winkTrigger}
          />
        ) : (
          <KudryavkaGuitaristRig
            telemetryRef={telemetryRef}
            swayIntensity={config.swayIntensity}
            eyeTracking={eyeTracking}
            pointerRef={pointerRef}
            winkTrigger={winkTrigger}
          />
        )}

        {/* Live Telemetry Floating Pills (Bottom-Left / Top-Right inside stage) */}
        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
          {hudSnapshot.chordName && (
            <span className="rounded-full border border-amber-400/40 bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-200 backdrop-blur-md">
              {hudSnapshot.chordName}
            </span>
          )}
          <span className="rounded-full border border-white/12 bg-black/50 px-2.5 py-0.5 text-[11px] font-medium text-slate-200 backdrop-blur-md">
            把位 {hudSnapshot.targetFret > 0 ? `${hudSnapshot.targetFret}品` : '空弦'}
          </span>
        </div>

        <div className="pointer-events-none absolute right-3 bottom-3 flex items-center gap-1.5">
          {hudSnapshot.hasBend && (
            <span className="rounded-md border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
              推弦 ↑
            </span>
          )}
          {hudSnapshot.hasVibrato && (
            <span className="rounded-md border border-purple-400/40 bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-200">
              揉弦 ~
            </span>
          )}
          <span className="rounded-md border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-200 backdrop-blur-md">
            {hudSnapshot.strumLabel}
          </span>
        </div>

        {/* Collapsible Live2D Motion Controls Popover */}
        {showQuickControls && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-3 bottom-3 z-20 rounded-xl border border-white/15 bg-[#0D121E]/95 p-3 shadow-2xl backdrop-blur-xl"
          >
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-200">
              <span>舞台动作参数</span>
              {isAdminRoute && (
                <button
                  type="button"
                  onClick={onOpenAdminLive2D}
                  className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200"
                >
                  <Wand2 className="h-3 w-3" />
                  配置 .model3.json
                </button>
              )}
            </div>
            <label className="flex items-center justify-between text-[11px] text-slate-300">
              <span>律动摇摆幅度</span>
              <span className="font-mono text-amber-300">
                {Math.round(config.swayIntensity * 100)}%
              </span>
            </label>
            <input
              type="range"
              min={0.1}
              max={1.5}
              step={0.05}
              value={config.swayIntensity}
              onChange={(e) =>
                onLocalConfigChange({ swayIntensity: Number(e.target.value) })
              }
              className="mt-1.5 h-1.5 w-full cursor-pointer accent-amber-400"
            />
          </div>
        )}
      </div>

      {/* Bottom Mode Switcher (Admin only, or if a custom Cubism model is already configured) */}
      {(isAdminRoute || Boolean(config.cubismModelUrl.trim())) && (
        <div className="border-t border-white/8 bg-black/25 p-2.5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/5 p-1">
            <button
              type="button"
              onClick={() => switchMode('kudryavka')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                !isCubismMode
                  ? 'bg-gradient-to-r from-amber-500/25 to-sky-500/25 text-white shadow-inner ring-1 ring-white/15'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              库特公 2.5D
            </button>
            <button
              type="button"
              onClick={() => switchMode('cubism')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                isCubismMode
                  ? 'bg-gradient-to-r from-sky-500/30 to-indigo-500/30 text-white shadow-inner ring-1 ring-sky-400/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5 text-sky-300" />
              自定义 Live2D
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
