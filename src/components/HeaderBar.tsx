import {
  ChevronDown,
  Cloud,
  ExternalLink,
  Guitar,
  Layers,
  Music2,
  Settings2,
  Shield,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { ScoreMetadata, ScoreTrackSummary } from '../types/guitar';

interface HeaderBarProps {
  brandName: string;
  siteIconUrl: string;
  isAdminRoute: boolean;
  scores: ScoreMetadata[];
  activeScore: ScoreMetadata;
  activeTracks: ScoreTrackSummary[];
  activeTrackIndex: number;
  bpm: number;
  isPlaying: boolean;
  onSelectScore: (id: string) => void;
  onSelectTrack: (trackIndex: number) => void;
  onOpenAdmin: (tab?: 'upload' | 'library' | 'live2d') => void;
  onExitAdminRoute: () => void;
}

export function HeaderBar({
  brandName,
  siteIconUrl,
  isAdminRoute,
  scores,
  activeScore,
  activeTracks,
  activeTrackIndex,
  bpm,
  isPlaying,
  onSelectScore,
  onSelectTrack,
  onOpenAdmin,
  onExitAdminRoute,
}: HeaderBarProps) {
  const cloudScores = scores.filter((s) => s.source === 'cloud');
  const builtinScores = scores.filter((s) => s.source === 'builtin');

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0A0D14]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
        {/* Left: Brand Identity */}
        <div className="flex items-center gap-3">
          <div className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-sky-500 text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.35)]">
            {siteIconUrl ? (
              <img
                src={siteIconUrl}
                alt={brandName}
                className="h-full w-full object-cover"
              />
            ) : (
              <Guitar className="h-5 w-5 stroke-[2.3]" />
            )}
            {isPlaying && (
              <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-wide text-white sm:text-base">
                {brandName || 'Fretstage 弦影工坊'}
              </h1>
              {isAdminRoute && (
                <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  <Shield className="h-2.5 w-2.5" />
                  ADMIN
                </span>
              )}
            </div>
            <p className="hidden text-[11px] text-slate-400 md:block">
              Guitar Pro 实时指法可视化 · Live2D 联动演奏舞台
            </p>
          </div>
        </div>

        {/* Center: Score Selector & Track Selector */}
        <div className="flex flex-1 flex-wrap items-center justify-center gap-2 md:max-w-2xl">
          <div className="relative min-w-[210px] flex-1">
            <Music2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-amber-400" />
            <select
              aria-label="选择曲谱"
              value={activeScore.id}
              onChange={(e) => onSelectScore(e.target.value)}
              className="w-full appearance-none rounded-xl border border-white/12 bg-white/[0.06] py-2 pr-9 pl-9 text-xs font-medium text-slate-100 outline-none transition hover:border-white/25 focus:border-sky-400/60 sm:text-sm"
            >
              {cloudScores.length > 0 && (
                <optgroup label="☁️ 云端后台上传曲谱 (Cloudflare KV)" className="bg-[#0F1420]">
                  {cloudScores.map((s) => (
                    <option key={s.id} value={s.id} className="bg-[#0F1420] text-slate-100">
                      {s.featured ? '★ ' : ''}
                      {s.title} — {s.artist} (.{s.format})
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="🎸 内置精选示例曲谱" className="bg-[#0F1420]">
                {builtinScores.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#0F1420] text-slate-100">
                    {s.title} ({s.bpm} BPM)
                  </option>
                ))}
              </optgroup>
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </div>

          {activeTracks.length > 1 && (
            <div className="relative min-w-[150px]">
              <Layers className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-sky-400" />
              <select
                aria-label="选择演奏音轨"
                value={activeTrackIndex}
                onChange={(e) => onSelectTrack(Number(e.target.value))}
                className="w-full appearance-none rounded-xl border border-white/12 bg-white/[0.06] py-2 pr-8 pl-8 text-xs font-medium text-slate-100 outline-none transition hover:border-white/25 focus:border-sky-400/60"
              >
                {activeTracks.map((tr) => (
                  <option
                    key={tr.index}
                    value={tr.index}
                    className="bg-[#0F1420] text-slate-100"
                  >
                    #{tr.index + 1} {tr.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
          )}

          <div className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5 font-mono text-xs text-slate-300 xl:flex">
            {activeScore.source === 'cloud' ? (
              <Cloud className="h-3.5 w-3.5 text-sky-400" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            )}
            <span>{Math.round(bpm)} BPM</span>
          </div>
        </div>

        {/* Right: Admin-only Configuration & GP Upload Controls (visible only on /Admin route) */}
        {isAdminRoute ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenAdmin('live2d')}
              className="hidden items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-sky-400/40 hover:bg-sky-500/10 hover:text-white sm:inline-flex"
            >
              <Settings2 className="h-3.5 w-3.5 text-sky-300" />
              Live2D 配置
            </button>
            <button
              type="button"
              onClick={() => onOpenAdmin('upload')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.28)] transition hover:brightness-110"
            >
              <Upload className="h-3.5 w-3.5 stroke-[2.5]" />
              后台上传 GP 谱
            </button>
            <button
              type="button"
              onClick={onExitAdminRoute}
              title="退出管理模式，返回前台演奏页面"
              className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/5 px-2.5 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden md:inline">返回前台</span>
            </button>
          </div>
        ) : (
          <div className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-3 py-1.5 font-mono text-xs text-slate-300 sm:flex xl:hidden">
            {activeScore.source === 'cloud' ? (
              <Cloud className="h-3.5 w-3.5 text-sky-400" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            )}
            <span>{Math.round(bpm)} BPM</span>
          </div>
        )}
      </div>
    </header>
  );
}
