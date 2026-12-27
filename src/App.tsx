import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FlipHorizontal2,
  Guitar,
  Hand,
  Music,
  Sparkles,
} from 'lucide-react';
import { AdminStudioModal } from './components/AdminStudioModal';
import {
  AlphaTabScoreView,
  type AlphaTabHandle,
  type ScoreLoadedInfo,
} from './components/AlphaTabScoreView';
import { GuitarFretboard } from './components/GuitarFretboard';
import { HeaderBar } from './components/HeaderBar';
import { Live2DStage } from './components/Live2DStage';
import { TransportBar, type TransportBarHandle } from './components/TransportBar';
import { fetchCloudScores, fetchScoreBytes, fetchStageConfig } from './lib/api';
import { BUILTIN_DEMO_SCORES, getBuiltinScoreById } from './lib/demoScores';
import { guitarSynth } from './lib/guitarSynth';
import {
  FINGER_META,
  STANDARD_6_TUNING,
  midiToNoteName,
  solveBeatFingering,
} from './lib/musicTheory';
import {
  DEFAULT_STAGE_CONFIG,
  type BeatVisualState,
  type FretLabelMode,
  type Live2DTelemetry,
  type ScoreMetadata,
  type ScoreTrackSummary,
  type StageConfig,
  type StrumDirection,
} from './types/guitar';

const EMPTY_BEAT: BeatVisualState = {
  beatId: 'init',
  barIndex: 0,
  beatIndex: 0,
  chordName: null,
  notes: [],
  upcomingNotes: [],
  barres: [],
  handPositionFret: 1,
  strumDirection: 'rest',
  intensity: 0.3,
  hasBend: false,
  hasVibrato: false,
  hasSlide: false,
  isPalmMute: false,
  timestampMs: 0,
};

function describeStrum(dir: StrumDirection, isPalmMute: boolean): string {
  if (isPalmMute) return '护弦闷音 PM';
  switch (dir) {
    case 'down':
      return '下扫 ↓';
    case 'up':
      return '上扫 ↑';
    case 'pick':
      return '拨弦 ♩';
    default:
      return '待奏';
  }
}

function isAdminPath(pathname: string, hash: string): boolean {
  const normalizedPath = pathname.replace(/\/+$/, '').toLowerCase();
  if (normalizedPath === '/admin' || normalizedPath.endsWith('/admin')) {
    return true;
  }
  const normalizedHash = hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase();
  return normalizedHash === 'admin';
}

export function App() {
  const alphaTabRef = useRef<AlphaTabHandle | null>(null);
  const transportRef = useRef<TransportBarHandle | null>(null);
  const strumCounterRef = useRef(0);

  // Admin route detection (/Admin or /admin suffix required to access configuration & upload studio)
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? isAdminPath(window.location.pathname, window.location.hash)
      : false,
  );

  // Scores & Cloudflare backend state
  const [cloudScores, setCloudScores] = useState<ScoreMetadata[]>([]);
  const [stageConfig, setStageConfig] = useState<StageConfig>(DEFAULT_STAGE_CONFIG);
  const [activeScoreId, setActiveScoreId] = useState<string>(
    BUILTIN_DEMO_SCORES[0].meta.id,
  );
  const [scoreSource, setScoreSource] = useState<
    | { kind: 'tex'; id: string; tex: string; preferredTrackIndex: number }
    | { kind: 'bytes'; id: string; bytes: Uint8Array; preferredTrackIndex: number }
  >({
    kind: 'tex',
    id: BUILTIN_DEMO_SCORES[0].meta.id,
    tex: BUILTIN_DEMO_SCORES[0].alphaTex,
    preferredTrackIndex: 0,
  });
  const [loadingScoreMsg, setLoadingScoreMsg] = useState<string | null>(null);
  const [scoreError, setScoreError] = useState<string | null>(null);

  // Loaded score live properties
  const [activeTracks, setActiveTracks] = useState<ScoreTrackSummary[]>(
    BUILTIN_DEMO_SCORES[0].meta.tracks,
  );
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [tuning, setTuning] = useState<number[]>(STANDARD_6_TUNING);
  const [bpm, setBpm] = useState(BUILTIN_DEMO_SCORES[0].meta.bpm);
  const [totalBars, setTotalBars] = useState(BUILTIN_DEMO_SCORES[0].meta.barCount);

  // Visual fretboard preferences
  const [labelMode, setLabelMode] = useState<FretLabelMode>('finger');
  const [showGhostNotes, setShowGhostNotes] = useState(true);
  const [leftHanded, setLeftHanded] = useState(false);

  // Player transport state
  const [isReady, setIsReady] = useState(false);
  const [soundFontProgress, setSoundFontProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [countInOn, setCountInOn] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [volume, setVolume] = useState(0.85);

  // Live Beat & Live2D Telemetry
  const [beatState, setBeatState] = useState<BeatVisualState>(EMPTY_BEAT);
  const telemetryRef = useRef<Live2DTelemetry>({
    isPlaying: false,
    bpm: 102,
    beatPhase: 0,
    fretNorm: 0.12,
    targetFret: 1,
    activeStrings: [],
    strumDirection: 'rest',
    strumTriggerId: 0,
    intensity: 0.3,
    hasBend: false,
    hasVibrato: false,
    isPalmMute: false,
    chordDensity: 0,
    chordName: null,
    barIndex: 0,
    guitarStyle: 'electric',
  });

  // Admin modal state (auto-opens when visiting /Admin directly)
  const [adminOpen, setAdminOpen] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? isAdminPath(window.location.pathname, window.location.hash)
      : false,
  );
  const [adminTab, setAdminTab] = useState<'upload' | 'library' | 'live2d'>('upload');

  // Sync admin state with browser history back/forward navigation
  useEffect(() => {
    const syncRoute = () => {
      const nextIsAdmin = isAdminPath(window.location.pathname, window.location.hash);
      setIsAdminRoute(nextIsAdmin);
      if (nextIsAdmin) {
        setAdminOpen(true);
      } else {
        setAdminOpen(false);
      }
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const handleExitAdminRoute = useCallback(() => {
    window.history.pushState({}, '', '/');
    setIsAdminRoute(false);
    setAdminOpen(false);
  }, []);

  const allScores = useMemo<ScoreMetadata[]>(() => {
    return [...cloudScores, ...BUILTIN_DEMO_SCORES.map((d) => d.meta)];
  }, [cloudScores]);

  const activeScore = useMemo<ScoreMetadata>(() => {
    return (
      allScores.find((s) => s.id === activeScoreId) ?? BUILTIN_DEMO_SCORES[0].meta
    );
  }, [allScores, activeScoreId]);

  // Keep guitarStyle synced into Live2D telemetry ref + sync browser tab title & favicon ICO
  useEffect(() => {
    telemetryRef.current.guitarStyle = stageConfig.guitarStyle;
  }, [stageConfig.guitarStyle]);

  useEffect(() => {
    const nextTitle = stageConfig.siteTitle?.trim() || 'Fretstage 弦影工坊 — 可视化吉他演奏舞台';
    document.title = nextTitle;

    const iconHref = stageConfig.siteIconUrl?.trim() || '/api/favicon';
    let link = document.querySelector<HTMLLinkElement>('link#app-favicon') ??
      document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.id = 'app-favicon';
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    if (link.getAttribute('href') !== iconHref) {
      link.setAttribute('href', iconHref);
    }
  }, [stageConfig.siteTitle, stageConfig.siteIconUrl]);

  // Load a specific score by ID (cloud KV binary or builtin AlphaTex)
  const loadScoreById = useCallback(
    async (id: string, scoresPool: ScoreMetadata[]) => {
      const builtin = getBuiltinScoreById(id);
      if (builtin) {
        setActiveScoreId(id);
        setScoreError(null);
        setLoadingScoreMsg(null);
        setScoreSource({
          kind: 'tex',
          id,
          tex: builtin.alphaTex,
          preferredTrackIndex: builtin.meta.defaultTrackIndex,
        });
        return;
      }

      const cloudMeta = scoresPool.find((s) => s.id === id);
      if (!cloudMeta) return;

      setActiveScoreId(id);
      setScoreError(null);
      setLoadingScoreMsg(`正在从 Cloudflare 云端加载《${cloudMeta.title}》...`);
      try {
        const bytes = await fetchScoreBytes(id);
        if (cloudMeta.format === 'atex') {
          const tex = new TextDecoder().decode(bytes);
          setScoreSource({
            kind: 'tex',
            id,
            tex,
            preferredTrackIndex: cloudMeta.defaultTrackIndex,
          });
        } else {
          setScoreSource({
            kind: 'bytes',
            id,
            bytes,
            preferredTrackIndex: cloudMeta.defaultTrackIndex,
          });
        }
      } catch (err) {
        setScoreError(
          err instanceof Error ? err.message : '加载云端 GP 曲谱失败',
        );
      } finally {
        setLoadingScoreMsg(null);
      }
    },
    [],
  );

  // Initial hydration from Cloudflare Worker API
  useEffect(() => {
    let active = true;
    Promise.all([
      fetchCloudScores().catch(() => [] as ScoreMetadata[]),
      fetchStageConfig(),
    ]).then(([scores, cfg]) => {
      if (!active) return;
      setCloudScores(scores);
      setStageConfig(cfg);
      telemetryRef.current.guitarStyle = cfg.guitarStyle;

      const preferred =
        (cfg.defaultScoreId && scores.find((s) => s.id === cfg.defaultScoreId)) ||
        scores.find((s) => s.featured);

      if (preferred) {
        void loadScoreById(preferred.id, scores);
      }
    });
    return () => {
      active = false;
    };
  }, [loadScoreById]);

  // Keyboard shortcut: Space to Play/Pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (adminOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (isReady) alphaTabRef.current?.playPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adminOpen, isReady]);

  const handleScoreLoaded = useCallback((info: ScoreLoadedInfo) => {
    setActiveTracks(info.tracks);
    setActiveTrackIndex(info.activeTrackIndex);
    setTuning(info.tuning);
    setBpm(info.bpm);
    setTotalBars(info.barCount);
    telemetryRef.current.bpm = info.bpm;
  }, []);

  const handleBeatChange = useCallback((nextBeat: BeatVisualState, liveBpm: number) => {
    setBeatState(nextBeat);
    setBpm(liveBpm);

    const fretted = nextBeat.notes.filter((n) => n.fret > 0);
    const avgFret =
      fretted.length > 0
        ? fretted.reduce((sum, n) => sum + n.fret, 0) / fretted.length
        : nextBeat.handPositionFret;

    strumCounterRef.current += 1;
    telemetryRef.current = {
      ...telemetryRef.current,
      bpm: liveBpm,
      fretNorm: Math.max(0.03, Math.min(0.96, avgFret / 20)),
      targetFret: Math.round(avgFret),
      activeStrings: nextBeat.notes.map((n) => n.stringNumber),
      strumDirection: nextBeat.strumDirection,
      strumTriggerId: strumCounterRef.current,
      intensity: nextBeat.intensity,
      hasBend: nextBeat.hasBend,
      hasVibrato: nextBeat.hasVibrato,
      isPalmMute: nextBeat.isPalmMute,
      chordDensity: Math.min(1, nextBeat.notes.length / 6),
      chordName: nextBeat.chordName,
      barIndex: nextBeat.barIndex,
    };
  }, []);

  const handlePlayerStateChange = useCallback((playing: boolean) => {
    setIsPlaying(playing);
    telemetryRef.current.isPlaying = playing;
  }, []);

  // Zero-render imperative position update (prevents 20Hz full-App re-render storm!)
  const handlePositionChange = useCallback((cur: number, end: number) => {
    transportRef.current?.updatePosition(cur, end);
  }, []);

  const handleReadyChange = useCallback((ready: boolean, progress: number) => {
    setIsReady(ready);
    setSoundFontProgress(progress);
  }, []);

  const handleManualPluck = useCallback(
    (stringNumber: number, fret: number, midi: number) => {
      guitarSynth.pluck(midi, stageConfig.guitarStyle, 0.85);
      const solved = solveBeatFingering(
        [
          {
            stringNumber,
            fret,
            midi,
            techniques: ['normal'],
            velocity: 0.9,
          },
        ],
        beatState.handPositionFret,
      );

      const manualBeat: BeatVisualState = {
        ...beatState,
        beatId: `manual-${Date.now()}`,
        chordName: `${midiToNoteName(midi, true)} (${stringNumber}弦${fret}品)`,
        notes: solved.notes,
        barres: [],
        handPositionFret: solved.handPositionFret,
        strumDirection: 'pick',
        intensity: 0.8,
        hasBend: false,
        hasVibrato: false,
        hasSlide: false,
        isPalmMute: false,
        timestampMs: performance.now(),
      };
      setBeatState(manualBeat);

      strumCounterRef.current += 1;
      telemetryRef.current = {
        ...telemetryRef.current,
        fretNorm: Math.max(0.03, Math.min(0.96, fret / 20)),
        targetFret: fret,
        activeStrings: [stringNumber],
        strumDirection: 'pick',
        strumTriggerId: strumCounterRef.current,
        intensity: 0.8,
        chordDensity: 0.2,
        chordName: manualBeat.chordName,
      };
    },
    [beatState, stageConfig.guitarStyle],
  );

  const refreshCloudScores = useCallback(
    async (selectId?: string) => {
      const fresh = await fetchCloudScores().catch(() => cloudScores);
      setCloudScores(fresh);
      if (selectId) {
        await loadScoreById(selectId, fresh);
      }
    },
    [cloudScores, loadScoreById],
  );

  const hudSnapshot = {
    isPlaying,
    bpm,
    targetFret: telemetryRef.current.targetFret,
    strumLabel: describeStrum(beatState.strumDirection, beatState.isPalmMute),
    chordName: beatState.chordName,
    hasBend: beatState.hasBend,
    hasVibrato: beatState.hasVibrato,
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#080B11] text-slate-100 selection:bg-sky-500/30 selection:text-sky-100">
      {/* Subtle ambient background glow */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(circle at 14% 18%, rgba(56, 189, 248, 0.09), transparent 40%), radial-gradient(circle at 82% 12%, rgba(245, 158, 11, 0.08), transparent 36%)',
        }}
      />

      <HeaderBar
        brandName={stageConfig.brandName}
        siteIconUrl={stageConfig.siteIconUrl}
        isAdminRoute={isAdminRoute}
        scores={allScores}
        activeScore={activeScore}
        activeTracks={activeTracks}
        activeTrackIndex={activeTrackIndex}
        bpm={bpm}
        isPlaying={isPlaying}
        onSelectScore={(id) => void loadScoreById(id, allScores)}
        onSelectTrack={(idx) => alphaTabRef.current?.selectTrack(idx)}
        onOpenAdmin={(initial = 'upload') => {
          if (!isAdminRoute) return;
          setAdminTab(initial);
          setAdminOpen(true);
        }}
        onExitAdminRoute={handleExitAdminRoute}
      />

      {/* Main Two-Column Performance Stage: Left Live2D Guitarist | Center Guitar Panel + Tab */}
      <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-4 p-4 lg:flex-row lg:p-5">
        {/* LEFT COLUMN: Live2D Guitarist Holding Guitar */}
        <div className="w-full lg:w-[330px] lg:shrink-0 xl:w-[365px]">
          <Live2DStage
            config={stageConfig}
            isAdminRoute={isAdminRoute}
            telemetryRef={telemetryRef}
            hudSnapshot={hudSnapshot}
            onLocalConfigChange={(patch) =>
              setStageConfig((prev) => ({ ...prev, ...patch }))
            }
            onOpenAdminLive2D={() => {
              if (!isAdminRoute) return;
              setAdminTab('live2d');
              setAdminOpen(true);
            }}
          />
        </div>

        {/* CENTER MAIN STAGE: Guitar Panel, Fingering Telemetry, Transport & Synchronized GP Tab */}
        <section className="flex min-w-0 flex-1 flex-col gap-3.5">
          {/* Error / Loading Banner */}
          {(loadingScoreMsg || scoreError) && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs ${
                scoreError
                  ? 'border-rose-500/35 bg-rose-500/15 text-rose-200'
                  : 'border-sky-400/30 bg-sky-500/15 text-sky-200'
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{scoreError ?? loadingScoreMsg}</span>
            </div>
          )}

          {/* Guitar Panel HUD & Fingering Legend Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0F131E]/90 px-4 py-2.5">
            {/* Live Chord & Hand Position Telemetry */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 min-w-[68px] items-center justify-center rounded-xl border border-amber-400/35 bg-gradient-to-br from-amber-500/20 to-orange-500/10 px-3 font-mono text-lg font-extrabold text-amber-300 shadow-inner">
                  {beatState.chordName || '—'}
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <Hand className="h-3.5 w-3.5 text-sky-400" />
                    <span>
                      第 {beatState.handPositionFret}–{Math.min(22, beatState.handPositionFret + 3)}{' '}
                      把位
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {beatState.notes.length > 0
                      ? beatState.notes
                          .map((n) => `${n.stringNumber}弦${n.fret}品(${n.noteName})`)
                          .slice(0, 4)
                          .join(' · ')
                      : '点击指板任意品格可即兴试弹'}
                  </p>
                </div>
              </div>

              {/* Finger Color Legend */}
              <div className="hidden items-center gap-1.5 border-l border-white/10 pl-3 2xl:flex">
                {(['1', '2', '3', '4', 'T'] as const).map((code) => {
                  const m = FINGER_META[code];
                  return (
                    <span
                      key={code}
                      className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/30 px-2 py-0.5 text-[10px] text-slate-300"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: m.color }}
                      />
                      {m.label.split(' ')[0]}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Guitar Panel View Options */}
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Finger / Note / Fret label switch */}
              <div className="flex rounded-xl border border-white/10 bg-black/35 p-0.5 text-[11px]">
                {(
                  [
                    ['finger', '指法 1-4'],
                    ['note', '音名'],
                    ['fret', '品格'],
                  ] as const
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setLabelMode(mode)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      labelMode === mode
                        ? 'bg-sky-500/25 text-sky-200'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {/* Electric vs Acoustic visual switch */}
              <button
                type="button"
                onClick={() =>
                  setStageConfig((prev) => ({
                    ...prev,
                    guitarStyle: prev.guitarStyle === 'electric' ? 'acoustic' : 'electric',
                  }))
                }
                className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-white/10"
              >
                <Guitar className="h-3.5 w-3.5 text-amber-300" />
                {stageConfig.guitarStyle === 'electric' ? '电吉他面板' : '木吉他面板'}
              </button>

              <button
                type="button"
                onClick={() =>
                  setStageConfig((prev) => ({
                    ...prev,
                    showTransparentHand: !prev.showTransparentHand,
                  }))
                }
                title="在吉他面板上显示或隐藏透明模拟手指"
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  stageConfig.showTransparentHand
                    ? 'border-sky-400/40 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Hand className="h-3.5 w-3.5" />
                透明手指
              </button>

              <button
                type="button"
                onClick={() => setShowGhostNotes((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  showGhostNotes
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                预读指法
              </button>

              <button
                type="button"
                onClick={() => setLeftHanded((v) => !v)}
                title="切换左手镜像视角"
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  leftHanded
                    ? 'border-purple-400/40 bg-purple-500/20 text-purple-200'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                }`}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                左手视角
              </button>
            </div>
          </div>

          {/* HERO: Interactive Realistic Guitar Panel & Fingering Visualizer */}
          <GuitarFretboard
            tuning={tuning}
            beatState={beatState}
            guitarStyle={stageConfig.guitarStyle}
            labelMode={labelMode}
            showGhostNotes={showGhostNotes}
            showTransparentHand={stageConfig.showTransparentHand}
            handOpacity={stageConfig.handOpacity}
            leftHanded={leftHanded}
            onManualPluck={handleManualPluck}
          />

          {/* Compact Finger Color Legend on smaller viewports */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400 2xl:hidden">
            <div className="flex flex-wrap items-center gap-2">
              {(['0', '1', '2', '3', '4', 'T'] as const).map((code) => {
                const m = FINGER_META[code];
                return (
                  <span key={code} className="inline-flex items-center gap-1">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: m.color }}
                    />
                    <span>
                      {code === '0' ? '空弦' : `${code} ${m.label.split(' ')[0]}`}
                    </span>
                  </span>
                );
              })}
            </div>
            <span className="inline-flex items-center gap-1 text-slate-500">
              <Music className="h-3 w-3" />
              点击指板品格可发声试弹 · 空格键播放/暂停
            </span>
          </div>

          {/* Transport Playback Console */}
          <TransportBar
            ref={transportRef}
            isReady={isReady}
            isPlaying={isPlaying}
            isLooping={isLooping}
            metronomeOn={metronomeOn}
            countInOn={countInOn}
            playbackSpeed={playbackSpeed}
            volume={volume}
            currentBar={beatState.barIndex + 1}
            totalBars={totalBars}
            soundFontProgress={soundFontProgress}
            onPlayPause={() => alphaTabRef.current?.playPause()}
            onStop={() => alphaTabRef.current?.stop()}
            onToggleLoop={() => {
              const next = !isLooping;
              setIsLooping(next);
              alphaTabRef.current?.setLooping(next);
            }}
            onToggleMetronome={() => {
              const next = !metronomeOn;
              setMetronomeOn(next);
              alphaTabRef.current?.setMetronome(next);
            }}
            onToggleCountIn={() => {
              const next = !countInOn;
              setCountInOn(next);
              alphaTabRef.current?.setCountIn(next);
            }}
            onSpeedChange={(sp) => {
              setPlaybackSpeed(sp);
              alphaTabRef.current?.setPlaybackSpeed(sp);
            }}
            onVolumeChange={(vol) => {
              setVolume(vol);
              alphaTabRef.current?.setVolume(vol);
            }}
            onSeekRatio={(r) => alphaTabRef.current?.seekRatio(r)}
          />

          {/* Synchronized Guitar Pro Tablature & Score Strip */}
          <AlphaTabScoreView
            ref={alphaTabRef}
            scoreSource={scoreSource}
            onScoreLoaded={handleScoreLoaded}
            onBeatChange={handleBeatChange}
            onPlayerStateChange={handlePlayerStateChange}
            onPositionChange={handlePositionChange}
            onReadyChange={handleReadyChange}
            onError={setScoreError}
          />
        </section>
      </main>

      {/* Backend Admin Upload & Live2D Config Modal (only accessible on /Admin route) */}
      {isAdminRoute && (
        <AdminStudioModal
          isOpen={adminOpen}
          initialTab={adminTab}
          cloudScores={cloudScores}
          stageConfig={stageConfig}
          onClose={() => setAdminOpen(false)}
          onScoresMutated={refreshCloudScores}
          onStageConfigSaved={(next) => setStageConfig(next)}
          onPlayScore={(id) => void loadScoreById(id, allScores)}
        />
      )}
    </div>
  );
}

export default App;
