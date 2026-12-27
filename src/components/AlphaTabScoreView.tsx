import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  AlphaTabApi,
  LayoutMode,
  Settings,
  StaveProfile,
  model,
  synth,
} from '@coderline/alphatab';
import {
  AlignHorizontalJustifyStart,
  FileText,
  Loader2,
  Moon,
  Sun,
} from 'lucide-react';
import {
  STANDARD_6_TUNING,
  createFingeringMemory,
  describeTuning,
  detectChordName,
  solveBeatFingering,
  type FingeringMemory,
  type RawNoteInput,
} from '../lib/musicTheory';
import type {
  BeatVisualState,
  NoteTechnique,
  ScoreTrackSummary,
  StrumDirection,
} from '../types/guitar';

export interface AlphaTabHandle {
  playPause: () => void;
  stop: () => void;
  seekRatio: (ratio: number) => void;
  setLooping: (looping: boolean) => void;
  setMetronome: (on: boolean) => void;
  setCountIn: (on: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setVolume: (vol: number) => void;
  selectTrack: (trackIndex: number) => void;
}

export interface ScoreLoadedInfo {
  title: string;
  artist: string;
  bpm: number;
  barCount: number;
  tracks: ScoreTrackSummary[];
  activeTrackIndex: number;
  tuning: number[];
}

interface AlphaTabScoreViewProps {
  scoreSource:
    | { kind: 'tex'; id: string; tex: string; preferredTrackIndex: number }
    | { kind: 'bytes'; id: string; bytes: Uint8Array; preferredTrackIndex: number };
  onScoreLoaded: (info: ScoreLoadedInfo) => void;
  onBeatChange: (state: BeatVisualState, bpm: number) => void;
  onPlayerStateChange: (isPlaying: boolean) => void;
  onPositionChange: (currentMs: number, endMs: number) => void;
  onReadyChange: (ready: boolean, progress: number) => void;
  onError: (msg: string | null) => void;
}

function extractNoteTechniques(note: model.Note): NoteTechnique[] {
  const techs: NoteTechnique[] = [];
  if (note.isHammerPullOrigin || note.hammerPullOrigin) {
    if (note.hammerPullOrigin && note.fret < note.hammerPullOrigin.fret) {
      techs.push('pull');
    } else {
      techs.push('hammer');
    }
  }
  if (note.slideOutType !== model.SlideOutType.None || note.slideInType !== model.SlideInType.None) {
    techs.push('slide');
  }
  if (note.hasBend) techs.push('bend');
  if (note.vibrato !== model.VibratoType.None) techs.push('vibrato');
  if (note.isHarmonic) techs.push('harmonic');
  if (note.isPalmMute) techs.push('palmMute');
  if (note.isDead) techs.push('dead');
  if (note.isLetRing) techs.push('letRing');
  return techs.length > 0 ? techs : ['normal'];
}

function beatToRawNotes(beat: model.Beat, stringCount: number, tuning: number[]): RawNoteInput[] {
  const raw: RawNoteInput[] = [];
  for (const n of beat.notes) {
    if (n.fret < 0) continue;
    // alphaTab Note.string is 1-based from lowest string; GuitarFretboard stringNumber is 1-based from highest string
    const visualString = Math.max(1, Math.min(stringCount, stringCount - n.string + 1));
    const openMidi = tuning[visualString - 1] ?? STANDARD_6_TUNING[visualString - 1] ?? 64;
    const midi = Number.isFinite(n.realValue) && n.realValue > 0 ? n.realValue : openMidi + n.fret;
    raw.push({
      stringNumber: visualString,
      fret: n.fret,
      midi,
      explicitFinger: n.leftHandFinger,
      techniques: extractNoteTechniques(n),
      velocity: Math.max(0.35, Math.min(1, (n.dynamics || 5) / 8)),
      isTied: n.isTieDestination,
    });
  }
  return raw;
}

function findNextPlayableBeat(beat: model.Beat): model.Beat | null {
  let cursor = beat.nextBeat;
  let guard = 0;
  while (cursor && guard < 12) {
    if (!cursor.isRest && cursor.notes.length > 0) return cursor;
    cursor = cursor.nextBeat;
    guard++;
  }
  // Check start of next bar in same voice
  const nextBar = beat.voice.bar.nextBar;
  if (nextBar && nextBar.voices[beat.voice.index]) {
    for (const b of nextBar.voices[beat.voice.index].beats) {
      if (!b.isRest && b.notes.length > 0) return b;
    }
  }
  return null;
}

function inferStrumDirection(beat: model.Beat, noteCount: number, beatIndex: number): StrumDirection {
  if (noteCount === 0 || beat.isRest) return 'rest';
  if (
    beat.brushType === model.BrushType.BrushUp ||
    beat.brushType === model.BrushType.ArpeggioUp
  ) {
    return 'up';
  }
  if (
    beat.brushType === model.BrushType.BrushDown ||
    beat.brushType === model.BrushType.ArpeggioDown
  ) {
    return 'down';
  }
  if (noteCount >= 3) {
    return beatIndex % 2 === 0 ? 'down' : 'up';
  }
  return 'pick';
}

function applySheetTheme(settings: Settings, darkSheet: boolean) {
  const res = settings.display.resources;
  if (darkSheet) {
    res.mainGlyphColor = new model.Color(241, 245, 249, 255);
    res.secondaryGlyphColor = new model.Color(148, 163, 184, 255);
    res.staffLineColor = new model.Color(71, 85, 105, 255);
    res.barSeparatorColor = new model.Color(100, 116, 139, 255);
    res.barNumberColor = new model.Color(251, 191, 36, 255);
    res.scoreInfoColor = new model.Color(226, 232, 240, 255);
  } else {
    res.mainGlyphColor = new model.Color(15, 23, 42, 255);
    res.secondaryGlyphColor = new model.Color(71, 85, 105, 255);
    res.staffLineColor = new model.Color(148, 163, 184, 255);
    res.barSeparatorColor = new model.Color(100, 116, 139, 255);
    res.barNumberColor = new model.Color(217, 119, 6, 255);
    res.scoreInfoColor = new model.Color(15, 23, 42, 255);
  }
}

export const AlphaTabScoreView = forwardRef<AlphaTabHandle, AlphaTabScoreViewProps>(
  function AlphaTabScoreView(
    {
      scoreSource,
      onScoreLoaded,
      onBeatChange,
      onPlayerStateChange,
      onPositionChange,
      onReadyChange,
      onError,
    },
    ref,
  ) {
    const scrollViewportRef = useRef<HTMLDivElement | null>(null);
    const mountRef = useRef<HTMLDivElement | null>(null);
    const apiRef = useRef<AlphaTabApi | null>(null);

    const fingeringMemoryRef = useRef<FingeringMemory>(createFingeringMemory(1));
    const activeTrackIndexRef = useRef(0);
    const activeTuningRef = useRef<number[]>(STANDARD_6_TUNING);
    const currentBpmRef = useRef(120);
    const endTimeMsRef = useRef(0);
    const preferredTrackRef = useRef(scoreSource.preferredTrackIndex);

    // Keep latest callbacks in refs to avoid re-instantiating AlphaTabApi
    const callbacksRef = useRef({
      onScoreLoaded,
      onBeatChange,
      onPlayerStateChange,
      onPositionChange,
      onReadyChange,
      onError,
    });
    callbacksRef.current = {
      onScoreLoaded,
      onBeatChange,
      onPlayerStateChange,
      onPositionChange,
      onReadyChange,
      onError,
    };

    const [layoutMode, setLayoutMode] = useState<'horizontal' | 'page'>('horizontal');
    const [tabOnly, setTabOnly] = useState(false);
    const [darkSheet, setDarkSheet] = useState(true);
    const [isRendering, setIsRendering] = useState(true);

    // Initialize AlphaTabApi once
    useEffect(() => {
      const mountEl = mountRef.current;
      const scrollEl = scrollViewportRef.current;
      if (!mountEl || !scrollEl) return;

      const settings = new Settings();
      settings.core.fontDirectory = '/font/';
      settings.core.useWorkers = true;
      settings.display.layoutMode = LayoutMode.Horizontal;
      settings.display.staveProfile = StaveProfile.ScoreTab;
      settings.display.scale = 0.92;
      applySheetTheme(settings, true);

      settings.player.enablePlayer = true;
      settings.player.enableCursor = true;
      settings.player.enableUserInteraction = true;
      settings.player.soundFont = '/soundfont/sonivox.sf3';
      settings.player.scrollElement = scrollEl;
      settings.player.scrollOffsetX = -140;
      settings.player.scrollOffsetY = -20;

      const api = new AlphaTabApi(mountEl, settings);
      apiRef.current = api;

      const extractTracks = (score: model.Score): ScoreTrackSummary[] => {
        return score.tracks.map((tr, idx) => {
          const staff = tr.staves[0];
          const tuning =
            staff && staff.tuning && staff.tuning.length > 0
              ? Array.from(staff.tuning)
              : STANDARD_6_TUNING;
          return {
            index: idx,
            name: tr.name || `Track ${idx + 1}`,
            stringCount: tuning.length,
            tuning,
            tuningName: describeTuning(tuning),
            isPercussion: Boolean(staff?.isPercussion),
          };
        });
      };

      const emitBeatVisual = (beat: model.Beat) => {
        // Only reflect the currently focused guitar track on the fretboard & Live2D
        const beatTrackIdx = beat.voice.bar.staff.track.index;
        if (beatTrackIdx !== activeTrackIndexRef.current) return;

        const tuning = activeTuningRef.current;
        const stringCount = tuning.length || 6;

        const rawNotes = beatToRawNotes(beat, stringCount, tuning);
        const solved = solveBeatFingering(rawNotes, fingeringMemoryRef.current);
        fingeringMemoryRef.current = solved.nextMemory;

        const nextBeat = findNextPlayableBeat(beat);
        const upcomingRaw = nextBeat ? beatToRawNotes(nextBeat, stringCount, tuning) : [];
        const upcomingSolved =
          upcomingRaw.length > 0
            ? solveBeatFingering(upcomingRaw, solved.nextMemory).notes.map((n) => ({
                ...n,
                isGhost: true,
              }))
            : [];

        const chordName =
          beat.chord?.name ||
          detectChordName(solved.notes.map((n) => n.midi));

        const strumDirection = inferStrumDirection(beat, solved.notes.length, beat.index);
        const avgVel =
          solved.notes.length > 0
            ? solved.notes.reduce((sum, n) => sum + n.velocity, 0) / solved.notes.length
            : 0.25;

        const beatBpm =
          beat.voice.bar.masterBar.tempoAutomations?.[0]?.value ||
          currentBpmRef.current;
        if (beatBpm > 0) currentBpmRef.current = beatBpm;

        const visual: BeatVisualState = {
          beatId: `${beat.voice.bar.index}:${beat.index}:${beat.id}`,
          barIndex: beat.voice.bar.index,
          beatIndex: beat.index,
          chordName,
          notes: solved.notes,
          upcomingNotes: upcomingSolved,
          barres: solved.barres,
          handPositionFret: solved.handPositionFret,
          strumDirection,
          intensity: Math.min(1, avgVel + (solved.notes.length >= 4 ? 0.2 : 0)),
          hasBend: solved.notes.some((n) => n.techniques.includes('bend')),
          hasVibrato: solved.notes.some((n) => n.techniques.includes('vibrato')),
          hasSlide: solved.notes.some((n) => n.techniques.includes('slide')),
          isPalmMute: solved.notes.some((n) => n.techniques.includes('palmMute')),
          timestampMs: performance.now(),
        };

        callbacksRef.current.onBeatChange(visual, currentBpmRef.current);
      };

      api.renderStarted.on(() => setIsRendering(true));
      api.renderFinished.on(() => setIsRendering(false));

      api.error.on((err) => {
        setIsRendering(false);
        callbacksRef.current.onError(
          err instanceof Error ? err.message : '曲谱解析失败，请检查 GP 文件是否完整',
        );
      });

      api.soundFontLoad.on((e) => {
        const pct = e.total > 0 ? e.loaded / e.total : 0;
        callbacksRef.current.onReadyChange(false, pct);
      });

      api.soundFontLoaded.on(() => {
        callbacksRef.current.onReadyChange(true, 1);
      });

      api.playerReady.on(() => {
        callbacksRef.current.onReadyChange(true, 1);
      });

      api.playerStateChanged.on((e) => {
        callbacksRef.current.onPlayerStateChange(e.state === synth.PlayerState.Playing);
      });

      api.playerPositionChanged.on((e) => {
        endTimeMsRef.current = e.endTime;
        callbacksRef.current.onPositionChange(e.currentTime, e.endTime);
      });

      api.scoreLoaded.on((score) => {
        callbacksRef.current.onError(null);
        const tracks = extractTracks(score);
        let targetIdx = preferredTrackRef.current;
        if (targetIdx < 0 || targetIdx >= tracks.length) {
          const firstGuitar = tracks.find((t) => !t.isPercussion && t.stringCount >= 4);
          targetIdx = firstGuitar ? firstGuitar.index : 0;
        }
        activeTrackIndexRef.current = targetIdx;
        const selected = tracks[targetIdx] ?? tracks[0];
        activeTuningRef.current = selected?.tuning ?? STANDARD_6_TUNING;
        fingeringMemoryRef.current = createFingeringMemory(1);
        currentBpmRef.current = score.tempo || 120;

        // Render focused track on screen
        if (score.tracks[targetIdx]) {
          api.renderTracks([score.tracks[targetIdx]]);
        }

        callbacksRef.current.onScoreLoaded({
          title: score.title || '未命名曲谱',
          artist: score.artist || '未知演奏家',
          bpm: currentBpmRef.current,
          barCount: score.masterBars.length,
          tracks,
          activeTrackIndex: targetIdx,
          tuning: activeTuningRef.current,
        });

        // Emit first playable beat immediately so the fretboard shows opening fingering before play
        const trackObj = score.tracks[targetIdx];
        const firstBeat = trackObj?.staves[0]?.bars[0]?.voices[0]?.beats.find(
          (b) => !b.isRest && b.notes.length > 0,
        );
        if (firstBeat) {
          emitBeatVisual(firstBeat);
        }
      });

      api.playedBeatChanged.on((beat) => {
        if (beat) emitBeatVisual(beat);
      });

      api.beatMouseDown.on((beat) => {
        if (beat) emitBeatVisual(beat);
      });

      return () => {
        api.destroy();
        apiRef.current = null;
      };
    }, []);

    // Load score whenever scoreSource changes
    useEffect(() => {
      const api = apiRef.current;
      if (!api) return;
      preferredTrackRef.current = scoreSource.preferredTrackIndex;
      setIsRendering(true);
      callbacksRef.current.onError(null);

      try {
        api.stop();
      } catch {
        // ignore if player not ready yet
      }

      if (scoreSource.kind === 'tex') {
        api.tex(scoreSource.tex);
      } else {
        api.load(scoreSource.bytes);
      }
    }, [scoreSource]);

    // Update display settings cleanly
    useEffect(() => {
      const api = apiRef.current;
      if (!api) return;
      api.settings.display.layoutMode =
        layoutMode === 'horizontal' ? LayoutMode.Horizontal : LayoutMode.Page;
      api.settings.display.staveProfile = tabOnly ? StaveProfile.Tab : StaveProfile.ScoreTab;
      applySheetTheme(api.settings, darkSheet);
      api.updateSettings();
      api.render();
    }, [layoutMode, tabOnly, darkSheet]);

    useImperativeHandle(ref, () => ({
      playPause() {
        apiRef.current?.playPause();
      },
      stop() {
        apiRef.current?.stop();
      },
      seekRatio(ratio: number) {
        const api = apiRef.current;
        if (!api || endTimeMsRef.current <= 0) return;
        api.timePosition = Math.max(0, Math.min(endTimeMsRef.current, ratio * endTimeMsRef.current));
      },
      setLooping(looping: boolean) {
        if (apiRef.current) apiRef.current.isLooping = looping;
      },
      setMetronome(on: boolean) {
        if (apiRef.current) apiRef.current.metronomeVolume = on ? 0.8 : 0;
      },
      setCountIn(on: boolean) {
        if (apiRef.current) apiRef.current.countInVolume = on ? 0.8 : 0;
      },
      setPlaybackSpeed(speed: number) {
        if (apiRef.current) apiRef.current.playbackSpeed = speed;
      },
      setVolume(vol: number) {
        if (apiRef.current) apiRef.current.masterVolume = vol;
      },
      selectTrack(trackIndex: number) {
        const api = apiRef.current;
        const score = api?.score;
        if (!api || !score || !score.tracks[trackIndex]) return;
        activeTrackIndexRef.current = trackIndex;
        const track = score.tracks[trackIndex];
        const staff = track.staves[0];
        activeTuningRef.current =
          staff && staff.tuning && staff.tuning.length > 0
            ? Array.from(staff.tuning)
            : STANDARD_6_TUNING;
        fingeringMemoryRef.current = createFingeringMemory(1);
        api.renderTracks([track]);

        callbacksRef.current.onScoreLoaded({
          title: score.title || '未命名曲谱',
          artist: score.artist || '未知演奏家',
          bpm: currentBpmRef.current,
          barCount: score.masterBars.length,
          tracks: score.tracks.map((tr, idx) => {
            const st = tr.staves[0];
            const tun =
              st && st.tuning && st.tuning.length > 0
                ? Array.from(st.tuning)
                : STANDARD_6_TUNING;
            return {
              index: idx,
              name: tr.name || `Track ${idx + 1}`,
              stringCount: tun.length,
              tuning: tun,
              tuningName: describeTuning(tun),
              isPercussion: Boolean(st?.isPercussion),
            };
          }),
          activeTrackIndex: trackIndex,
          tuning: activeTuningRef.current,
        });
      },
    }));

    return (
      <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0E121B] shadow-xl">
        {/* Tab Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-4 py-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            <span>同步 Guitar Pro 曲谱视图</span>
            <span className="hidden text-[11px] font-normal text-slate-400 sm:inline">
              (点击任意小节或音符可跳转演奏)
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setLayoutMode((m) => (m === 'horizontal' ? 'page' : 'horizontal'))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/10"
            >
              {layoutMode === 'horizontal' ? (
                <>
                  <AlignHorizontalJustifyStart className="h-3.5 w-3.5 text-sky-300" />
                  横向滚动
                </>
              ) : (
                <>
                  <FileText className="h-3.5 w-3.5 text-amber-300" />
                  分页全谱
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTabOnly((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                tabOnly
                  ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {tabOnly ? '仅六线谱 TAB' : '五线谱 + 六线谱'}
            </button>

            <button
              type="button"
              onClick={() => setDarkSheet((v) => !v)}
              title={darkSheet ? '切换明亮纸质谱面' : '切换暗色舞台谱面'}
              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              {darkSheet ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Scrollable AlphaTab Viewport */}
        <div
          ref={scrollViewportRef}
          className={`alphatab-viewport relative isolate z-0 min-h-[240px] flex-1 overflow-auto p-3 transition-colors ${
            darkSheet ? 'bg-[#0C1018]' : 'bg-[#FAF8F4]'
          }`}
        >
          {isRendering && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#0C1018]/65 backdrop-blur-[2px]">
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#121826] px-4 py-2 text-xs text-slate-200 shadow-lg">
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                正在渲染 Guitar Pro 曲谱...
              </div>
            </div>
          )}
          <div ref={mountRef} className="min-w-full" />
        </div>
      </div>
    );
  },
);
