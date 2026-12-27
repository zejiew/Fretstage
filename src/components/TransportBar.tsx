import { forwardRef, memo, useImperativeHandle, useRef } from 'react';
import {
  Gauge,
  Pause,
  Play,
  Repeat,
  Square,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatTime } from '../lib/musicTheory';

export interface TransportBarHandle {
  updatePosition: (currentMs: number, endMs: number) => void;
}

interface TransportBarProps {
  isReady: boolean;
  isPlaying: boolean;
  isLooping: boolean;
  metronomeOn: boolean;
  countInOn: boolean;
  playbackSpeed: number;
  volume: number;
  currentBar: number;
  totalBars: number;
  soundFontProgress: number;
  onPlayPause: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  onToggleCountIn: () => void;
  onSpeedChange: (speed: number) => void;
  onVolumeChange: (vol: number) => void;
  onSeekRatio: (ratio: number) => void;
}

const SPEED_PRESETS = [0.5, 0.75, 1, 1.25];

export const TransportBar = memo(
  forwardRef<TransportBarHandle, TransportBarProps>(function TransportBar(
    {
      isReady,
      isPlaying,
      isLooping,
      metronomeOn,
      countInOn,
      playbackSpeed,
      volume,
      currentBar,
      totalBars,
      soundFontProgress,
      onPlayPause,
      onStop,
      onToggleLoop,
      onToggleMetronome,
      onToggleCountIn,
      onSpeedChange,
      onVolumeChange,
      onSeekRatio,
    },
    ref,
  ) {
    // Imperative DOM refs: updates progress bar & timestamps at 60fps with ZERO React re-renders!
    const fillRef = useRef<HTMLDivElement | null>(null);
    const thumbRef = useRef<HTMLDivElement | null>(null);
    const curLabelRef = useRef<HTMLSpanElement | null>(null);
    const endLabelRef = useRef<HTMLSpanElement | null>(null);
    const sliderRef = useRef<HTMLDivElement | null>(null);
    const lastSecRef = useRef({ cur: -1, end: -1 });

    useImperativeHandle(ref, () => ({
      updatePosition(currentMs: number, endMs: number) {
        const ratio = endMs > 0 ? Math.min(1, Math.max(0, currentMs / endMs)) : 0;
        const pct = `${(ratio * 100).toFixed(2)}%`;
        if (fillRef.current) fillRef.current.style.width = pct;
        if (thumbRef.current) thumbRef.current.style.left = pct;
        if (sliderRef.current) {
          sliderRef.current.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
        }
        const curSec = Math.floor(Math.max(0, currentMs) / 1000);
        const endSec = Math.floor(Math.max(0, endMs) / 1000);
        if (curSec !== lastSecRef.current.cur) {
          lastSecRef.current.cur = curSec;
          if (curLabelRef.current) curLabelRef.current.textContent = formatTime(currentMs);
        }
        if (endSec !== lastSecRef.current.end) {
          lastSecRef.current.end = endSec;
          if (endLabelRef.current) endLabelRef.current.textContent = formatTime(endMs);
        }
      },
    }));

    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#10141F]/95 px-4 py-3 shadow-lg">
        {/* Interactive Scrubber Timeline */}
        <div className="flex items-center gap-3">
          <span ref={curLabelRef} className="w-11 font-mono text-xs text-slate-300">
            0:00
          </span>

          <div
            ref={sliderRef}
            role="slider"
            aria-label="播放进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={0}
            tabIndex={0}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeekRatio(ratio);
            }}
            className="group relative h-2 flex-1 cursor-pointer rounded-full bg-white/10"
          >
            <div
              ref={fillRef}
              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-sky-400 to-cyan-300"
              style={{ width: '0%' }}
            />
            <div
              ref={thumbRef}
              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-sky-400 shadow-[0_0_10px_#38BDF8] transition-transform group-hover:scale-125"
              style={{ left: '0%' }}
            />
          </div>

          <span ref={endLabelRef} className="w-11 text-right font-mono text-xs text-slate-400">
            0:00
          </span>
          <span className="hidden rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-amber-300 sm:inline-block">
            小节 {Math.max(1, currentBar)}/{Math.max(1, totalBars)}
          </span>
        </div>

        {/* Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Transport Buttons */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!isReady}
              onClick={onPlayPause}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                !isReady
                  ? 'cursor-not-allowed bg-slate-800 text-slate-500'
                  : isPlaying
                    ? 'bg-amber-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.4)] hover:bg-amber-400'
                    : 'bg-sky-500 text-slate-950 shadow-[0_0_20px_rgba(56,189,248,0.4)] hover:bg-sky-400'
              }`}
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
              {!isReady
                ? `音色加载 ${Math.round(soundFontProgress * 100)}%`
                : isPlaying
                  ? '暂停'
                  : '演奏'}
            </button>

            <button
              type="button"
              disabled={!isReady}
              onClick={onStop}
              title="停止并回到开头"
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <Square className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onToggleLoop}
              title="循环播放"
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                isLooping
                  ? 'border-sky-400/40 bg-sky-500/20 text-sky-200'
                  : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span className="hidden md:inline">循环</span>
            </button>

            <button
              type="button"
              onClick={onToggleMetronome}
              title="节拍器"
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                metronomeOn
                  ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              <span className="hidden md:inline">节拍器</span>
            </button>

            <button
              type="button"
              onClick={onToggleCountIn}
              title="预备拍"
              className={`hidden items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium transition lg:inline-flex ${
                countInOn
                  ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
              }`}
            >
              预备拍
            </button>
          </div>

          {/* Right: Speed & Volume */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-2.5 py-1">
              <Gauge className="h-3.5 w-3.5 text-amber-300" />
              <div className="flex items-center gap-1">
                {SPEED_PRESETS.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => onSpeedChange(sp)}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] transition ${
                      Math.abs(playbackSpeed - sp) < 0.01
                        ? 'bg-amber-400/25 font-bold text-amber-200'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {Math.round(sp * 100)}%
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onVolumeChange(volume > 0 ? 0 : 0.85)}
                title={volume > 0 ? '静音' : '取消静音'}
                className="text-slate-300 hover:text-white"
              >
                {volume <= 0.01 ? (
                  <VolumeX className="h-4 w-4 text-rose-400" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="主音量"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="h-1.5 w-20 cursor-pointer accent-sky-400"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }),
);
