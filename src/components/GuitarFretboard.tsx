import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FINGER_META,
  STANDARD_6_TUNING,
  midiToNoteName,
} from '../lib/musicTheory';
import {
  createRealisticHandAnimator,
  renderRealisticTranslucentHand,
  type HandGeometryHelpers,
  type RealisticHandAnimator,
} from '../lib/realisticHandRenderer';
import type {
  ActiveGuitarNote,
  BeatVisualState,
  FretLabelMode,
  GuitarStyle,
  NoteTechnique,
} from '../types/guitar';

interface GuitarFretboardProps {
  tuning: number[]; // high string (index 0) to low string (index N-1)
  beatState: BeatVisualState;
  guitarStyle: GuitarStyle;
  labelMode: FretLabelMode;
  showGhostNotes: boolean;
  showTransparentHand: boolean;
  handOpacity: number;
  leftHanded: boolean;
  onManualPluck: (stringNumber: number, fret: number, midi: number) => void;
}

const TOTAL_FRETS = 22;
const SINGLE_INLAY_FRETS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const DOUBLE_INLAY_FRETS = new Set([12]);

const TECHNIQUE_BADGE: Partial<Record<NoteTechnique, { text: string; color: string }>> = {
  hammer: { text: 'H', color: '#38BDF8' },
  pull: { text: 'P', color: '#34D399' },
  slide: { text: '/', color: '#FBBF24' },
  bend: { text: '↑', color: '#FB7185' },
  vibrato: { text: '~', color: '#C084FC' },
  harmonic: { text: '◆', color: '#67E8F9' },
  palmMute: { text: 'PM', color: '#94A3B8' },
  dead: { text: 'X', color: '#F87171' },
};

/**
 * Compute blended logarithmic fret positions from 0..1 across the neck width.
 * Authentic taper while keeping upper frets (15–22) comfortably legible.
 */
function buildFretPositions(totalFrets: number): number[] {
  const maxRaw = 1 - Math.pow(2, -totalFrets / 12);
  const positions: number[] = [0];
  for (let f = 1; f <= totalFrets; f++) {
    const logPos = (1 - Math.pow(2, -f / 12)) / maxRaw;
    const linPos = f / totalFrets;
    positions.push(logPos * 0.58 + linPos * 0.42);
  }
  return positions;
}

const FRET_POS = buildFretPositions(TOTAL_FRETS);

// Layout geometry constants (in normalized SVG viewBox 1220 x 304)
const VB_W = 1220;
const VB_H = 304;
const NUT_X = 78;
const NECK_END_X = 1042;
const NECK_W = NECK_END_X - NUT_X;
const BOARD_TOP = 38;
const BOARD_BOTTOM = 222;
const BOARD_H = BOARD_BOTTOM - BOARD_TOP;

function fretX(f: number): number {
  const clamped = Math.max(0, Math.min(TOTAL_FRETS, f));
  const lo = Math.floor(clamped);
  const hi = Math.min(TOTAL_FRETS, Math.ceil(clamped));
  const frac = clamped - lo;
  const pos = FRET_POS[lo] + (FRET_POS[hi] - FRET_POS[lo]) * frac;
  return NUT_X + pos * NECK_W;
}

function fretCenterX(f: number): number {
  if (f <= 0) return NUT_X - 24;
  return (fretX(f - 1) + fretX(f)) * 0.5;
}

function computeStringY(stringIdxZeroBased: number, stringCount: number): number {
  if (stringCount <= 1) return BOARD_TOP + BOARD_H / 2;
  const pad = 19;
  return BOARD_TOP + pad + (stringIdxZeroBased / (stringCount - 1)) * (BOARD_H - pad * 2);
}

export const GuitarFretboard = memo(function GuitarFretboard({
  tuning,
  beatState,
  guitarStyle,
  labelMode,
  showGhostNotes,
  showTransparentHand,
  handOpacity,
  leftHanded,
  onManualPluck,
}: GuitarFretboardProps) {
  const activeTuning = tuning.length > 0 ? tuning : STANDARD_6_TUNING;
  const stringCount = activeTuning.length;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredCell, setHoveredCell] = useState<{ stringNumber: number; fret: number } | null>(
    null,
  );

  // Latest props ref for zero-rebind 60fps canvas animation loop
  const beatStateRef = useRef(beatState);
  beatStateRef.current = beatState;
  const showHandRef = useRef(showTransparentHand);
  showHandRef.current = showTransparentHand;
  const handOpacityRef = useRef(handOpacity);
  handOpacityRef.current = handOpacity;

  // Per-string physics vibration state
  const vibStateRef = useRef<
    Array<{ amp: number; phase: number; fret: number; color: string }>
  >([]);

  // Smooth 60fps lifelike anatomical translucent left-hand state
  const handGeomRef = useRef<HandGeometryHelpers>({
    fretCenterX,
    stringY: (idx) => computeStringY(idx, stringCount),
    stringCount,
    totalFrets: TOTAL_FRETS,
    boardTop: BOARD_TOP,
    boardBottom: BOARD_BOTTOM,
    viewBoxHeight: VB_H,
  });
  handGeomRef.current = {
    fretCenterX,
    stringY: (idx) => computeStringY(idx, stringCount),
    stringCount,
    totalFrets: TOTAL_FRETS,
    boardTop: BOARD_TOP,
    boardBottom: BOARD_BOTTOM,
    viewBoxHeight: VB_H,
  };

  const handAnimRef = useRef<RealisticHandAnimator | null>(null);
  if (!handAnimRef.current) {
    handAnimRef.current = createRealisticHandAnimator(handGeomRef.current);
  }

  useEffect(() => {
    while (vibStateRef.current.length < stringCount) {
      vibStateRef.current.push({ amp: 0, phase: 0, fret: 0, color: '#38BDF8' });
    }
  }, [stringCount]);

  // Excite strings whenever beatState changes
  useEffect(() => {
    if (beatState.notes.length === 0) return;
    for (const note of beatState.notes) {
      const idx = note.stringNumber - 1;
      if (idx >= 0 && idx < vibStateRef.current.length) {
        vibStateRef.current[idx].amp = Math.min(1, 0.65 + note.velocity * 0.35);
        vibStateRef.current[idx].fret = note.fret;
        vibStateRef.current[idx].color = FINGER_META[note.finger].color;
      }
    }
  }, [beatState]);

  const stringY = (stringIdxZeroBased: number) =>
    computeStringY(stringIdxZeroBased, stringCount);

  // 60fps Canvas overlay: Vibrating Strings + Translucent Glass-Hologram Left Hand Fingers
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let last = performance.now();

    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = container.getBoundingClientRect();
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(120, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      if (document.hidden) {
        last = now;
        return;
      }

      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const sec = now / 1000;

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cw = canvas.width / dpr;
      const ch = canvas.height / dpr;
      const sx = cw / VB_W;
      const sy = ch / VB_H;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cw, ch);

      if (leftHanded) {
        ctx.translate(cw, 0);
        ctx.scale(-1, 1);
      }

      // === PASS 1: 60fps Vibrating Guitar Strings ===
      const bridgeEndX = VB_W - 22;

      for (let i = 0; i < stringCount; i++) {
        const st = vibStateRef.current[i] ?? { amp: 0, phase: 0, fret: 0, color: '#38BDF8' };
        st.phase += dt * (54 + (stringCount - i) * 9);
        st.amp *= Math.pow(0.11, dt);

        const y = computeStringY(i, stringCount) * sy;
        const thickness =
          (1.1 + (i / Math.max(1, stringCount - 1)) * 2.1) * Math.min(sx, sy) * 1.15;
        const startVibX = (st.fret > 0 ? fretX(st.fret) : NUT_X) * sx;
        const endX = bridgeEndX * sx;

        // Quiet span behind fretted note
        ctx.beginPath();
        ctx.strokeStyle =
          guitarStyle === 'acoustic'
            ? i >= 2
              ? 'rgba(217, 159, 98, 0.72)'
              : 'rgba(226, 232, 240, 0.68)'
            : 'rgba(203, 213, 225, 0.62)';
        ctx.lineWidth = thickness;
        ctx.moveTo(22 * sx, y);
        ctx.lineTo(startVibX, y);
        ctx.stroke();

        // Active vibrating span (fret to bridge)
        const disp = Math.sin(st.phase) * st.amp * (4.6 * sy);

        if (st.amp > 0.04) {
          ctx.save();
          ctx.strokeStyle = st.color;
          ctx.globalAlpha = Math.min(0.45, st.amp * 0.42);
          ctx.lineWidth = thickness + 5.2 * sy;
          ctx.beginPath();
          ctx.moveTo(startVibX, y);
          ctx.quadraticCurveTo((startVibX + endX) * 0.5, y + disp * 1.3, endX, y);
          ctx.stroke();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.strokeStyle =
          st.amp > 0.08
            ? '#FFFFFF'
            : guitarStyle === 'acoustic' && i >= 2
              ? '#D4A36A'
              : '#CBD5E1';
        ctx.lineWidth = thickness;
        ctx.moveTo(startVibX, y);
        ctx.quadraticCurveTo((startVibX + endX) * 0.5, y + disp, endX, y);
        ctx.stroke();

        if (st.amp > 0.15) {
          const strikeX = 1126 * sx;
          const r = (4 + st.amp * 9) * sy;
          const g = ctx.createRadialGradient(strikeX, y, 0.5, strikeX, y, r);
          g.addColorStop(0, st.color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.globalAlpha = st.amp * 0.8;
          ctx.beginPath();
          ctx.arc(strikeX, y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // === PASS 2: Lifelike 3-Phalanx Translucent Human Left Hand ===
      if (showHandRef.current && handAnimRef.current) {
        ctx.save();
        ctx.scale(sx, sy);
        renderRealisticTranslucentHand(
          ctx,
          handAnimRef.current,
          beatStateRef.current,
          handGeomRef.current,
          dt,
          sec,
          handOpacityRef.current,
        );
        ctx.restore();
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [stringCount, guitarStyle, leftHanded]);

  const activeNoteMap = useMemo(() => {
    const map = new Map<string, ActiveGuitarNote>();
    for (const n of beatState.notes) {
      map.set(`${n.stringNumber}:${n.fret}`, n);
    }
    return map;
  }, [beatState.notes]);

  const handBoxStartX = fretX(Math.max(0, beatState.handPositionFret - 1));
  const handBoxEndX = fretX(Math.min(TOTAL_FRETS, beatState.handPositionFret + 3));

  const triggerClick = useCallback(
    (stringIdxZeroBased: number, fret: number) => {
      const stringNumber = stringIdxZeroBased + 1;
      const openMidi = activeTuning[stringIdxZeroBased] ?? 64;
      const midi = openMidi + fret;

      if (stringIdxZeroBased < vibStateRef.current.length) {
        vibStateRef.current[stringIdxZeroBased].amp = 1;
        vibStateRef.current[stringIdxZeroBased].fret = fret;
        vibStateRef.current[stringIdxZeroBased].color = '#38BDF8';
      }
      onManualPluck(stringNumber, fret, midi);
    },
    [activeTuning, onManualPluck],
  );

  // O(1) mathematical pointer hit-test replacing 138 SVG <rect> elements
  const resolvePointerCell = useCallback(
    (e: React.MouseEvent<SVGSVGElement>): { stringIdx: number; fret: number } | null => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      let vx = ((e.clientX - rect.left) / rect.width) * VB_W;
      const vy = ((e.clientY - rect.top) / rect.height) * VB_H;
      if (leftHanded) vx = VB_W - vx;

      if (vy < BOARD_TOP - 8 || vy > BOARD_BOTTOM + 8) return null;
      if (vx < NUT_X - 58 || vx > NECK_END_X) return null;

      // Nearest string
      let bestStr = 0;
      let bestDist = Infinity;
      for (let i = 0; i < stringCount; i++) {
        const d = Math.abs(vy - computeStringY(i, stringCount));
        if (d < bestDist) {
          bestDist = d;
          bestStr = i;
        }
      }

      if (vx < NUT_X) {
        return { stringIdx: bestStr, fret: 0 };
      }

      for (let f = 1; f <= TOTAL_FRETS; f++) {
        if (vx <= fretX(f)) {
          return { stringIdx: bestStr, fret: f };
        }
      }
      return { stringIdx: bestStr, fret: TOTAL_FRETS };
    },
    [leftHanded, stringCount],
  );

  const handleSvgMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const cell = resolvePointerCell(e);
      setHoveredCell((prev) => {
        if (!cell) return prev ? null : prev;
        if (prev && prev.stringNumber === cell.stringIdx + 1 && prev.fret === cell.fret) {
          return prev;
        }
        return { stringNumber: cell.stringIdx + 1, fret: cell.fret };
      });
    },
    [resolvePointerCell],
  );

  const handleSvgClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const cell = resolvePointerCell(e);
      if (cell) triggerClick(cell.stringIdx, cell.fret);
    },
    [resolvePointerCell, triggerClick],
  );

  const renderNodeLabel = (note: ActiveGuitarNote) => {
    if (labelMode === 'note') return note.noteName.replace(/\d+$/, '');
    if (labelMode === 'fret') return String(note.fret);
    return note.finger === '0' ? '空' : note.finger;
  };

  const isAcoustic = guitarStyle === 'acoustic';

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-x-auto rounded-2xl border border-white/10 bg-[#0D1017] shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
    >
      <div className="relative min-w-[780px] aspect-[1220/304]">
        {/* LAYER 1 (Bottom SVG): Fretboard Hardware, Wood Grain, Inlays, Soundhole / Pickups & O(1) Click Handler */}
        <svg
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          className={`h-full w-full cursor-pointer select-none ${leftHanded ? '-scale-x-100' : ''}`}
          role="img"
          aria-label="可视化吉他面板与实时指法指板"
          onMouseMove={handleSvgMouseMove}
          onMouseLeave={() => setHoveredCell(null)}
          onClick={handleSvgClick}
        >
          <defs>
            <linearGradient id="ebonyWood" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isAcoustic ? '#432818' : '#1E1B1A'} />
              <stop offset="50%" stopColor={isAcoustic ? '#311C10' : '#161414'} />
              <stop offset="100%" stopColor={isAcoustic ? '#24140B' : '#100E0F'} />
            </linearGradient>

            <linearGradient id="guitarBodyPanel" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={isAcoustic ? '#9A5B25' : '#1A202C'} />
              <stop offset="55%" stopColor={isAcoustic ? '#6F3C15' : '#0F172A'} />
              <stop offset="100%" stopColor={isAcoustic ? '#4A250C' : '#090D16'} />
            </linearGradient>

            <linearGradient id="fretWire" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#64748B" />
              <stop offset="50%" stopColor="#F1F5F9" />
              <stop offset="100%" stopColor="#475569" />
            </linearGradient>

            <linearGradient id="nutBone" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#CBD5E1" />
              <stop offset="50%" stopColor="#FFFBEB" />
              <stop offset="100%" stopColor="#94A3B8" />
            </linearGradient>

            <linearGradient id="handWindowFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(245, 158, 11, 0.16)" />
              <stop offset="100%" stopColor="rgba(56, 189, 248, 0.05)" />
            </linearGradient>
          </defs>

          {/* Studio Backdrop Plate */}
          <rect x="0" y="0" width={VB_W} height={VB_H} fill="#0C0F16" />

          {/* Right Guitar Body Wing (Soundhole or Electric Pickups) */}
          <g>
            <path
              d={`M ${NECK_END_X - 6} 10 L ${VB_W} 10 L ${VB_W} ${BOARD_BOTTOM + 24} L ${NECK_END_X - 6} ${BOARD_BOTTOM + 24} Q ${NECK_END_X - 24} ${(BOARD_TOP + BOARD_BOTTOM) / 2} ${NECK_END_X - 6} 10 Z`}
              fill="url(#guitarBodyPanel)"
              stroke={isAcoustic ? 'rgba(253, 230, 138, 0.25)' : 'rgba(56, 189, 248, 0.18)'}
              strokeWidth="1.5"
            />
            {isAcoustic ? (
              <g>
                <circle
                  cx="1132"
                  cy={(BOARD_TOP + BOARD_BOTTOM) / 2}
                  r="76"
                  fill="#0E0906"
                  stroke="#D97706"
                  strokeWidth="2.5"
                />
                <circle
                  cx="1132"
                  cy={(BOARD_TOP + BOARD_BOTTOM) / 2}
                  r="83"
                  fill="none"
                  stroke="#FDE68A"
                  strokeWidth="1.4"
                  strokeDasharray="4 3"
                  opacity="0.65"
                />
                <circle
                  cx="1132"
                  cy={(BOARD_TOP + BOARD_BOTTOM) / 2}
                  r="88"
                  fill="none"
                  stroke="rgba(253,230,138,0.28)"
                  strokeWidth="1"
                />
              </g>
            ) : (
              <g>
                {[1088, 1152].map((px) => (
                  <g key={px}>
                    <rect
                      x={px - 17}
                      y={BOARD_TOP + 4}
                      width="34"
                      height={BOARD_H - 8}
                      rx="6"
                      fill="#0B0F19"
                      stroke="#475569"
                      strokeWidth="1.6"
                    />
                    {activeTuning.map((_, idx) => (
                      <g key={idx}>
                        <circle cx={px - 6} cy={stringY(idx)} r="3.1" fill="#CBD5E1" />
                        <circle cx={px + 6} cy={stringY(idx)} r="3.1" fill="#94A3B8" />
                      </g>
                    ))}
                  </g>
                ))}
                <rect
                  x={VB_W - 24}
                  y={BOARD_TOP + 8}
                  width="14"
                  height={BOARD_H - 16}
                  rx="3"
                  fill="#64748B"
                  stroke="#CBD5E1"
                  strokeWidth="1"
                />
              </g>
            )}
          </g>

          {/* Left Headstock / Tuning Peg Strip */}
          <rect
            x="10"
            y={BOARD_TOP - 2}
            width={NUT_X - 14}
            height={BOARD_H + 4}
            rx="8"
            fill="#131824"
            stroke="rgba(148, 163, 184, 0.16)"
            strokeWidth="1.2"
          />

          {/* Main Fretboard Plank */}
          <rect
            x={NUT_X}
            y={BOARD_TOP}
            width={NECK_W}
            height={BOARD_H}
            rx="4"
            fill="url(#ebonyWood)"
            stroke={isAcoustic ? 'rgba(253, 230, 138, 0.25)' : 'rgba(226, 232, 240, 0.16)'}
            strokeWidth="1.5"
          />

          {/* Subtle horizontal wood grain streaks */}
          {[0.18, 0.36, 0.54, 0.72, 0.88].map((r, i) => (
            <line
              key={i}
              x1={NUT_X + 6}
              y1={BOARD_TOP + BOARD_H * r}
              x2={NECK_END_X - 4}
              y2={BOARD_TOP + BOARD_H * r}
              stroke="rgba(255,255,255,0.025)"
              strokeWidth="2"
            />
          ))}

          {/* Active 4-Fret Hand Position Window */}
          <g className="transition-all duration-200">
            <rect
              x={handBoxStartX}
              y={BOARD_TOP - 2}
              width={Math.max(20, handBoxEndX - handBoxStartX)}
              height={BOARD_H + 4}
              rx="6"
              fill="url(#handWindowFill)"
              stroke="rgba(251, 191, 36, 0.38)"
              strokeWidth="1.4"
              strokeDasharray="6 4"
            />
            <rect
              x={handBoxStartX}
              y={BOARD_TOP - 18}
              width={Math.max(20, handBoxEndX - handBoxStartX)}
              height="4"
              rx="2"
              fill="#F59E0B"
              opacity="0.85"
            />
          </g>

          {/* Pearloid Fretboard Inlays */}
          {Array.from({ length: TOTAL_FRETS }, (_, i) => i + 1).map((f) => {
            const cx = fretCenterX(f);
            if (SINGLE_INLAY_FRETS.has(f)) {
              return (
                <circle
                  key={`inlay-${f}`}
                  cx={cx}
                  cy={BOARD_TOP + BOARD_H / 2}
                  r={isAcoustic ? 6 : 6.8}
                  fill="rgba(241, 245, 249, 0.2)"
                  stroke="rgba(255, 255, 255, 0.12)"
                  strokeWidth="1"
                />
              );
            }
            if (DOUBLE_INLAY_FRETS.has(f)) {
              return (
                <g key={`inlay-${f}`}>
                  <circle
                    cx={cx}
                    cy={BOARD_TOP + BOARD_H * 0.28}
                    r="6.2"
                    fill="rgba(241, 245, 249, 0.26)"
                  />
                  <circle
                    cx={cx}
                    cy={BOARD_TOP + BOARD_H * 0.72}
                    r="6.2"
                    fill="rgba(241, 245, 249, 0.26)"
                  />
                </g>
              );
            }
            return null;
          })}

          {/* Fret Wires */}
          {Array.from({ length: TOTAL_FRETS }, (_, i) => i + 1).map((f) => {
            const x = fretX(f);
            return (
              <rect
                key={`wire-${f}`}
                x={x - 1.4}
                y={BOARD_TOP}
                width="2.8"
                height={BOARD_H}
                fill="url(#fretWire)"
                opacity="0.85"
              />
            );
          })}

          {/* Nut */}
          <rect
            x={NUT_X - 4}
            y={BOARD_TOP - 1}
            width="8"
            height={BOARD_H + 2}
            rx="2"
            fill="url(#nutBone)"
          />

          {/* Fret Number Rail */}
          {Array.from({ length: TOTAL_FRETS }, (_, i) => i + 1).map((f) => {
            const cx = fretCenterX(f);
            const isLandmark = SINGLE_INLAY_FRETS.has(f) || DOUBLE_INLAY_FRETS.has(f);
            return (
              <g
                key={`fnum-${f}`}
                transform={leftHanded ? `translate(${cx * 2}, 0) scale(-1, 1)` : undefined}
              >
                <text
                  x={cx}
                  y={BOARD_BOTTOM + 21}
                  textAnchor="middle"
                  fill={isLandmark ? '#FBBF24' : '#64748B'}
                  fontSize={isLandmark ? '12' : '10.5'}
                  fontWeight={isLandmark ? '700' : '500'}
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {f}
                </text>
              </g>
            );
          })}

          {/* Tuning Labels on Headstock */}
          {activeTuning.map((midi, idx) => {
            const y = stringY(idx);
            const label = midiToNoteName(midi, true);
            const tx = 40;
            return (
              <g
                key={`tune-${idx}`}
                transform={leftHanded ? `translate(${tx * 2}, 0) scale(-1, 1)` : undefined}
                className="cursor-pointer"
                onClick={() => triggerClick(idx, 0)}
              >
                <rect
                  x={tx - 21}
                  y={y - 11}
                  width="42"
                  height="22"
                  rx="6"
                  fill="#1E293B"
                  stroke="rgba(148, 163, 184, 0.28)"
                  strokeWidth="1"
                />
                <text
                  x={tx}
                  y={y + 4}
                  textAnchor="middle"
                  fill="#E2E8F0"
                  fontSize="11.5"
                  fontWeight="700"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Single Hover Cell Highlight (replaces 138 static hit-zone rects) */}
          {hoveredCell && (() => {
            const y = stringY(hoveredCell.stringNumber - 1);
            const rowH = BOARD_H / Math.max(1, stringCount);
            const x1 = hoveredCell.fret === 0 ? NUT_X - 42 : fretX(hoveredCell.fret - 1);
            const x2 = hoveredCell.fret === 0 ? NUT_X - 2 : fretX(hoveredCell.fret);
            return (
              <rect
                x={x1}
                y={y - rowH * 0.46}
                width={Math.max(12, x2 - x1)}
                height={rowH * 0.92}
                fill="rgba(56, 189, 248, 0.14)"
                rx="4"
                pointerEvents="none"
              />
            );
          })()}
        </svg>

        {/* LAYER 2 (60fps Canvas): Vibrating Strings + Translucent Glass-Hologram Left Hand & 5 Fingers */}
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* LAYER 3 (Top SVG): Crisp Fingering Nodes, Barré Indicators, Ghost Next-Beat & Hover Tooltip */}
        <svg
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          className={`pointer-events-none absolute inset-0 h-full w-full select-none ${
            leftHanded ? '-scale-x-100' : ''
          }`}
          aria-hidden="true"
        >

          {/* Barré Chord Indicators */}
          {beatState.barres.map((b, idx) => {
            const cx = fretCenterX(b.fret);
            const y1 = stringY(Math.max(0, b.fromString - 1));
            const y2 = stringY(Math.min(stringCount - 1, b.toString - 1));
            const meta = FINGER_META[b.finger];
            return (
              <g key={`barre-${idx}`}>
                <rect
                  x={cx - 12}
                  y={Math.min(y1, y2) - 12}
                  width="24"
                  height={Math.abs(y2 - y1) + 24}
                  rx="12"
                  fill={meta.color}
                  fillOpacity="0.2"
                  stroke={meta.color}
                  strokeWidth="2"
                />
              </g>
            );
          })}

          {/* Upcoming Beat Ghost Fingering Preview */}
          {showGhostNotes &&
            beatState.upcomingNotes.map((note, idx) => {
              if (activeNoteMap.has(`${note.stringNumber}:${note.fret}`)) return null;
              const cx = fretCenterX(note.fret);
              const cy = stringY(Math.max(0, Math.min(stringCount - 1, note.stringNumber - 1)));
              const meta = FINGER_META[note.finger];
              return (
                <g key={`ghost-${idx}-${note.stringNumber}-${note.fret}`} opacity="0.52">
                  <circle
                    cx={cx}
                    cy={cy}
                    r="11.5"
                    fill="rgba(15, 23, 42, 0.72)"
                    stroke={meta.color}
                    strokeWidth="1.6"
                    strokeDasharray="3 2.5"
                  />
                  <g transform={leftHanded ? `translate(${cx * 2}, 0) scale(-1, 1)` : undefined}>
                    <text
                      x={cx}
                      y={cy + 3.8}
                      textAnchor="middle"
                      fill={meta.color}
                      fontSize="10"
                      fontWeight="700"
                    >
                      {renderNodeLabel(note)}
                    </text>
                  </g>
                </g>
              );
            })}

          {/* Active Pressed / Plucked Fingering Nodes (Rendered cleanly above translucent fingertips) */}
          {beatState.notes.map((note, idx) => {
            const cx = fretCenterX(note.fret);
            const cy = stringY(Math.max(0, Math.min(stringCount - 1, note.stringNumber - 1)));
            const meta = FINGER_META[note.finger];
            const primaryTech = note.techniques.find(
              (tech) => tech !== 'normal' && TECHNIQUE_BADGE[tech],
            );
            const techInfo = primaryTech ? TECHNIQUE_BADGE[primaryTech] : undefined;

            return (
              <g key={`note-${idx}-${note.stringNumber}-${note.fret}`}>
                <circle cx={cx} cy={cy} r="15.5" fill={meta.color} fillOpacity="0.16" />
                <circle
                  cx={cx}
                  cy={cy}
                  r="10.4"
                  fill={meta.bg}
                  fillOpacity="0.88"
                  stroke={meta.color}
                  strokeWidth="2.1"
                />
                <g transform={leftHanded ? `translate(${cx * 2}, 0) scale(-1, 1)` : undefined}>
                  <text
                    x={cx}
                    y={cy + 3.8}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize={labelMode === 'note' && note.noteName.includes('#') ? '9.2' : '10.6'}
                    fontWeight="800"
                    fontFamily="ui-sans-serif, system-ui, sans-serif"
                  >
                    {renderNodeLabel(note)}
                  </text>
                </g>

                {techInfo && (
                  <g
                    transform={
                      leftHanded ? `translate(${(cx + 12) * 2}, 0) scale(-1, 1)` : undefined
                    }
                  >
                    <rect
                      x={cx + 6}
                      y={cy - 20}
                      width={techInfo.text.length > 1 ? 22 : 15}
                      height="14"
                      rx="4"
                      fill="#0F172A"
                      stroke={techInfo.color}
                      strokeWidth="1.2"
                    />
                    <text
                      x={cx + (techInfo.text.length > 1 ? 17 : 13.5)}
                      y={cy - 10}
                      textAnchor="middle"
                      fill={techInfo.color}
                      fontSize="9"
                      fontWeight="800"
                    >
                      {techInfo.text}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Hover Tooltip */}
          {hoveredCell && (
            <g>
              {(() => {
                const cx = fretCenterX(hoveredCell.fret);
                const cy = stringY(hoveredCell.stringNumber - 1);
                const midi = (activeTuning[hoveredCell.stringNumber - 1] ?? 64) + hoveredCell.fret;
                const label = `${midiToNoteName(midi, true)} · ${hoveredCell.stringNumber}弦${hoveredCell.fret}品`;
                return (
                  <g transform={leftHanded ? `translate(${cx * 2}, 0) scale(-1, 1)` : undefined}>
                    <rect
                      x={Math.max(8, Math.min(VB_W - 110, cx - 50))}
                      y={Math.max(4, cy - 34)}
                      width="100"
                      height="20"
                      rx="5"
                      fill="rgba(15, 23, 42, 0.94)"
                      stroke="rgba(56, 189, 248, 0.5)"
                      strokeWidth="1"
                    />
                    <text
                      x={Math.max(58, Math.min(VB_W - 60, cx))}
                      y={Math.max(17, cy - 21)}
                      textAnchor="middle"
                      fill="#E0F2FE"
                      fontSize="10"
                      fontWeight="600"
                    >
                      {label}
                    </text>
                  </g>
                );
              })()}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
});
