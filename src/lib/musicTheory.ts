import type {
  ActiveGuitarNote,
  BarreSpan,
  FingerCode,
  NoteTechnique,
} from '../types/guitar';

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const STANDARD_6_TUNING = [64, 59, 55, 50, 45, 40]; // High E4 (string 1) down to Low E2 (string 6)

export function midiToNoteName(midi: number, includeOctave = true): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const pitchClass = clamped % 12;
  const octave = Math.floor(clamped / 12) - 1;
  const name = NOTE_NAMES_SHARP[pitchClass];
  return includeOctave ? `${name}${octave}` : name;
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function describeTuning(tuning: number[]): string {
  if (!tuning || tuning.length === 0) return 'Standard E';
  const sig = tuning.join(',');
  const presets: Record<string, string> = {
    '64,59,55,50,45,40': 'Standard E (EADGBE)',
    '64,59,55,50,45,38': 'Drop D (DADGBE)',
    '63,58,54,49,44,39': 'Eb Standard (Half-Step Down)',
    '62,57,53,48,43,38': 'D Standard (DGCFAD)',
    '62,57,55,50,45,38': 'DADGAD',
    '62,57,54,50,45,38': 'Open D',
    '62,59,55,50,43,38': 'Open G',
    '64,59,55,50,45,40,35': '7-String Standard (BEADGBE)',
    '43,38,33,28': '4-String Bass (EADG)',
  };
  if (presets[sig]) return presets[sig];
  return [...tuning]
    .reverse()
    .map((m) => midiToNoteName(m, false))
    .join(' ');
}

/**
 * Finger color palette matching studio legend:
 * 0 = open, 1 = index, 2 = middle, 3 = ring, 4 = pinky, T = thumb
 */
export const FINGER_META: Record<
  FingerCode,
  { label: string; shortLabel: string; color: string; glow: string; bg: string }
> = {
  '0': {
    label: '空弦 Open',
    shortLabel: '空',
    color: '#E2E8F0',
    glow: 'rgba(226, 232, 240, 0.55)',
    bg: '#334155',
  },
  '1': {
    label: '食指 Index',
    shortLabel: '1',
    color: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.72)',
    bg: '#0284C7',
  },
  '2': {
    label: '中指 Middle',
    shortLabel: '2',
    color: '#34D399',
    glow: 'rgba(52, 211, 153, 0.72)',
    bg: '#059669',
  },
  '3': {
    label: '无名指 Ring',
    shortLabel: '3',
    color: '#FBBF24',
    glow: 'rgba(251, 191, 36, 0.75)',
    bg: '#D97706',
  },
  '4': {
    label: '小指 Pinky',
    shortLabel: '4',
    color: '#FB7185',
    glow: 'rgba(251, 113, 133, 0.75)',
    bg: '#E11D48',
  },
  T: {
    label: '拇指 Thumb',
    shortLabel: 'T',
    color: '#C084FC',
    glow: 'rgba(192, 132, 252, 0.72)',
    bg: '#9333EA',
  },
};

export interface RawNoteInput {
  stringNumber: number; // 1 = highest string
  fret: number;
  midi: number;
  explicitFinger?: number; // alphaTab Fingers enum: 0=Thumb, 1=Index, 2=Middle, 3=Annular, 4=Little
  techniques: NoteTechnique[];
  velocity: number;
  isTied?: boolean;
}

/**
 * Memory carried from beat to beat so fingering transitions obey real human continuity
 * (anchor fingers stay planted, slides keep the same finger, hammer-ons ascend fingers,
 * pull-offs descend fingers, and single-note runs stay inside the active hand box).
 */
export interface FingeringMemory {
  anchorFret: number;
  /** Map from "stringNumber:fret" -> finger used on previous beat */
  prevPositions: Map<string, FingerCode>;
  /** Map from finger -> { stringNumber, fret } on previous beat */
  prevByFinger: Map<FingerCode, { stringNumber: number; fret: number }>;
  /** Last single fretted note for smooth legato / slide / hammer / pull continuity */
  lastSingleNote: {
    stringNumber: number;
    fret: number;
    finger: FingerCode;
    hadSlideOut: boolean;
  } | null;
}

export function createFingeringMemory(initialAnchor = 1): FingeringMemory {
  return {
    anchorFret: initialAnchor,
    prevPositions: new Map(),
    prevByFinger: new Map(),
    lastSingleNote: null,
  };
}

function mapAlphaTabFinger(code?: number): FingerCode | null {
  switch (code) {
    case 0:
      return 'T';
    case 1:
      return '1';
    case 2:
      return '2';
    case 3:
      return '3';
    case 4:
      return '4';
    default:
      return null;
  }
}

/**
 * Iconic real-world human guitar open-chord & common voicing presets (keyed by sorted "string:fret").
 * Matches standard guitarist ergonomics with zero awkward finger crossings.
 */
const HUMAN_OPEN_CHORD_FINGERINGS: Record<string, Record<string, FingerCode>> = {
  // Open G (3-2-0-0-0-3) & 4-finger G (3-2-0-0-3-3)
  '1:3,5:2,6:3': { '5:2': '1', '6:3': '2', '1:3': '3' },
  '1:3,2:3,5:2,6:3': { '5:2': '1', '6:3': '2', '2:3': '3', '1:3': '4' },
  // Open Cadd9 (x-3-2-0-3-3) & (x-3-2-0-3-0)
  '1:3,2:3,4:2,5:3': { '4:2': '1', '5:3': '2', '2:3': '3', '1:3': '4' },
  '2:3,4:2,5:3': { '4:2': '1', '5:3': '2', '2:3': '3' },
  // Open C (x-3-2-0-1-0) & C/G
  '2:1,4:2,5:3': { '2:1': '1', '4:2': '2', '5:3': '3' },
  '1:3,2:1,4:2,5:3': { '2:1': '1', '4:2': '2', '5:3': '3', '1:3': '4' },
  '2:1,4:2,5:3,6:3': { '2:1': '1', '4:2': '2', '6:3': '3', '5:3': '4' },
  // Open Am / Am7
  '2:1,3:2,4:2': { '2:1': '1', '4:2': '2', '3:2': '3' },
  '2:1,4:2': { '2:1': '1', '4:2': '2' },
  // Open E / Em / E7
  '3:1,4:2,5:2': { '3:1': '1', '5:2': '2', '4:2': '3' },
  '4:2,5:2': { '5:2': '2', '4:2': '3' },
  '3:1,5:2': { '3:1': '1', '5:2': '2' },
  // Open D / Dm / D7 / Dsus4
  '1:2,2:3,3:2': { '3:2': '1', '1:2': '2', '2:3': '3' },
  '1:1,2:3,3:2': { '1:1': '1', '3:2': '2', '2:3': '3' },
  '1:2,2:1,3:2': { '2:1': '1', '3:2': '2', '1:2': '3' },
  '1:3,2:3,3:2': { '3:2': '1', '2:3': '3', '1:3': '4' },
  // Open A / A7 / Asus2
  '2:2,3:2,4:2': { '4:2': '1', '3:2': '2', '2:2': '3' },
  '2:2,4:2': { '4:2': '2', '2:2': '3' },
  // Open Fmaj7 (x-x-3-2-1-0) & C-shape F
  '2:1,3:2,4:3': { '2:1': '1', '3:2': '2', '4:3': '3' },
  // Open G/B
  '1:2,2:3,5:2': { '5:2': '1', '1:2': '2', '2:3': '3' },
  '1:3,2:3,5:2': { '5:2': '1', '2:3': '3', '1:3': '4' },
  // Open G7 (3-2-0-0-0-1)
  '1:1,5:2,6:3': { '1:1': '1', '5:2': '2', '6:3': '3' },
};

/**
 * Maximum comfortable fret gap between two adjacent fingers (fA < fB) depending on neck register.
 * Lower frets are physically much wider; higher frets (12+) are narrower so bigger fret gaps are easy.
 */
function maxNaturalAdjacentGap(lowerFret: number, fingerA: number, fingerB: number): number {
  const fingerDiff = fingerB - fingerA;
  const isHighNeck = lowerFret >= 10;
  const isMidNeck = lowerFret >= 5;
  if (fingerDiff === 1) {
    // Index <-> Middle has greatest abduction stretch; Ring <-> Pinky is tightest
    if (fingerA === 1 && fingerB === 2) return isHighNeck ? 2.5 : 2;
    if (fingerA === 2 && fingerB === 3) return isHighNeck ? 2 : 1.5;
    return isHighNeck ? 2 : 1.25; // Ring <-> Pinky
  }
  if (fingerDiff === 2) {
    return isHighNeck ? 4 : isMidNeck ? 3.2 : 3;
  }
  // Index <-> Pinky (diff === 3)
  return isHighNeck ? 5.5 : isMidNeck ? 4.8 : 4;
}

/**
 * Biomechanical combinatorial optimizer for multi-note chords (2-5 fretted notes).
 * Evaluates human-valid finger assignments and chooses the lowest physical strain + highest continuity.
 */
function solveChordBiomechanical(
  fretted: RawNoteInput[],
  hasIndexBarre: boolean,
  minFret: number,
  anchorFret: number,
  memory: FingeringMemory,
): Map<string, FingerCode> {
  const assigned = new Map<string, FingerCode>();

  // Separate fixed notes (explicit GP fingers or index barré notes) from free notes
  const freeNotes: RawNoteInput[] = [];
  const usedFingers = new Set<number>();

  for (const n of fretted) {
    const key = `${n.stringNumber}:${n.fret}`;
    const explicit = mapAlphaTabFinger(n.explicitFinger);
    if (explicit) {
      assigned.set(key, explicit);
      if (explicit !== 'T' && explicit !== '0') usedFingers.add(Number(explicit));
    } else if (hasIndexBarre && n.fret === minFret) {
      assigned.set(key, '1');
      usedFingers.add(1);
    } else {
      freeNotes.push(n);
    }
  }

  if (freeNotes.length === 0) return assigned;

  // Sort free notes from lowest fret -> highest fret, then bass string -> treble string
  freeNotes.sort((a, b) =>
    a.fret !== b.fret ? a.fret - b.fret : b.stringNumber - a.stringNumber,
  );

  // If > 4 free notes remain (rare 5-note chord without barré), assign monotonically
  const availablePool = [1, 2, 3, 4].filter((f) => !(hasIndexBarre && f === 1));
  if (freeNotes.length > availablePool.length) {
    for (let i = 0; i < freeNotes.length; i++) {
      const n = freeNotes[i];
      const f = availablePool[Math.min(availablePool.length - 1, i)];
      assigned.set(`${n.stringNumber}:${n.fret}`, String(f) as FingerCode);
    }
    return assigned;
  }

  // Generate all valid injective combinations of availablePool onto freeNotes (at most 24 permutations!)
  let bestPerm: number[] | null = null;
  let bestCost = Infinity;

  const current: number[] = [];
  const chosen = new Set<number>();

  const evaluate = (perm: number[]) => {
    let cost = 0;

    // Combine with fixed barre anchor if present for stretch evaluation
    const allPairs: Array<{ note: RawNoteInput; finger: number }> = freeNotes.map((note, i) => ({
      note,
      finger: perm[i],
    }));
    if (hasIndexBarre) {
      allPairs.push({
        note: { stringNumber: 6, fret: minFret, midi: 0, techniques: [], velocity: 1 },
        finger: 1,
      });
    }

    // 1. Pairwise anatomical ordering & stretch constraints
    for (let i = 0; i < allPairs.length; i++) {
      for (let j = i + 1; j < allPairs.length; j++) {
        const a = allPairs[i].finger < allPairs[j].finger ? allPairs[i] : allPairs[j];
        const b = allPairs[i].finger < allPairs[j].finger ? allPairs[j] : allPairs[i];
        if (a.finger === b.finger) continue;

        const fretDiff = b.note.fret - a.note.fret;

        // Finger crossing (higher finger on strictly lower fret) is heavily unnatural!
        if (fretDiff < 0) {
          cost += 120 + Math.abs(fretDiff) * 40;
          continue;
        }

        // Check inter-finger fret stretch against real human hand limits
        const maxGap = maxNaturalAdjacentGap(a.note.fret, a.finger, b.finger);
        if (fretDiff > maxGap) {
          cost += (fretDiff - maxGap) * 45;
        }

        // When Index (1) is locked flat in a barré, stretching Middle (2) >= 2 frets away is
        // biomechanically strained — real guitarists use Ring (3) + Pinky (4) on (barreFret + 2)
        // (e.g. Em-shape barré chords like Am at fret 5: 1 barré + 3 on 5th str + 4 on 4th str!)
        if (hasIndexBarre && a.finger === 1 && b.finger === 2 && fretDiff >= 2) {
          cost += 24;
        }

        // Ideal fret spacing: roughly 1 fret per finger step (slightly prefers Ring over Pinky on 2-fret power chords!)
        const fingerStep = b.finger - a.finger;
        cost += Math.abs(fretDiff - fingerStep) * 3.2;

        // Same-fret stacking preference: lower finger on thicker/bass string feels more ergonomic for A/Am/E/Em/power chords
        if (fretDiff === 0) {
          if (a.note.stringNumber < b.note.stringNumber) {
            cost += 14; // awkward inverted stack
          }
        }
      }
    }

    // 2. Per-finger comfort, hand-position alignment, and transition continuity
    for (let i = 0; i < freeNotes.length; i++) {
      const note = freeNotes[i];
      const f = perm[i];
      const fCode = String(f) as FingerCode;

      // Prefer aligning finger with the 4-fret hand box
      const expectedFret = anchorFret + (f - 1);
      cost += Math.abs(note.fret - expectedFret) * 4.5;

      // Slight ergonomic preference against unnecessary pinky use when Ring fits cleanly
      if (f === 4) cost += 1.8;

      // Strong reward for keeping a finger planted on the exact same (string, fret) from the previous beat!
      const posKey = `${note.stringNumber}:${note.fret}`;
      if (memory.prevPositions.get(posKey) === fCode) {
        cost -= 18;
      } else {
        // Gentle penalty for big physical travel of the same finger from its previous location
        const prevLoc = memory.prevByFinger.get(fCode);
        if (prevLoc) {
          const travel =
            Math.abs(note.fret - prevLoc.fret) + Math.abs(note.stringNumber - prevLoc.stringNumber) * 0.6;
          cost += Math.min(12, travel * 1.1);
        }
      }
    }

    if (cost < bestCost) {
      bestCost = cost;
      bestPerm = perm.slice();
    }
  };

  const dfs = (depth: number) => {
    if (depth === freeNotes.length) {
      evaluate(current);
      return;
    }
    for (const f of availablePool) {
      if (chosen.has(f)) continue;
      chosen.add(f);
      current.push(f);
      dfs(depth + 1);
      current.pop();
      chosen.delete(f);
    }
  };

  dfs(0);

  if (bestPerm) {
    for (let i = 0; i < freeNotes.length; i++) {
      const n = freeNotes[i];
      assigned.set(`${n.stringNumber}:${n.fret}`, String(bestPerm[i]) as FingerCode);
    }
  }

  return assigned;
}

/**
 * Ergonomic single-note solver obeying slide/hammer/pull/tie continuity and human reach limits.
 */
function solveSingleNoteFingering(
  raw: RawNoteInput,
  memory: FingeringMemory,
): { finger: FingerCode; anchorFret: number } {
  const explicit = mapAlphaTabFinger(raw.explicitFinger);
  if (explicit) {
    const fNum = explicit === 'T' || explicit === '0' ? 1 : Number(explicit);
    const nextAnchor =
      raw.fret >= memory.anchorFret && raw.fret <= memory.anchorFret + 3
        ? memory.anchorFret
        : Math.max(1, raw.fret - (fNum - 1));
    return { finger: explicit, anchorFret: nextAnchor };
  }

  const prevSingle = memory.lastSingleNote;
  const prevExact = memory.prevPositions.get(`${raw.stringNumber}:${raw.fret}`);

  // 1. Tied note or exact repeated (string, fret) MUST keep the exact same finger!
  if ((raw.isTied || prevExact) && prevExact && prevExact !== '0') {
    const fNum = prevExact === 'T' ? 1 : Number(prevExact);
    const keepAnchor =
      raw.fret >= memory.anchorFret && raw.fret <= memory.anchorFret + 3
        ? memory.anchorFret
        : Math.max(1, raw.fret - (fNum - 1));
    return { finger: prevExact, anchorFret: keepAnchor };
  }

  // 2. Slide continuity on the same string: real guitarists slide the SAME finger!
  if (
    prevSingle &&
    prevSingle.stringNumber === raw.stringNumber &&
    (prevSingle.hadSlideOut || raw.techniques.includes('slide')) &&
    prevSingle.finger !== '0'
  ) {
    const fNum = prevSingle.finger === 'T' ? 1 : Number(prevSingle.finger);
    return {
      finger: prevSingle.finger,
      anchorFret: Math.max(1, raw.fret - (fNum - 1)),
    };
  }

  // 3. Hammer-on / Pull-off on the same string: MUST use a different anatomically ordered finger!
  if (prevSingle && prevSingle.stringNumber === raw.stringNumber && prevSingle.finger !== '0' && prevSingle.finger !== 'T') {
    const prevF = Number(prevSingle.finger);
    const df = raw.fret - prevSingle.fret;

    if (raw.techniques.includes('hammer') && df > 0 && df <= 4) {
      const targetF = Math.min(4, Math.max(prevF + 1, prevF + (df >= 3 ? 3 : df)));
      const nextAnchor = Math.max(1, raw.fret - (targetF - 1));
      return { finger: String(targetF) as FingerCode, anchorFret: nextAnchor };
    }

    if (raw.techniques.includes('pull') && df < 0 && df >= -4) {
      const targetF = Math.max(1, Math.min(prevF - 1, prevF + df));
      const nextAnchor = Math.max(1, raw.fret - (targetF - 1));
      return { finger: String(targetF) as FingerCode, anchorFret: nextAnchor };
    }
  }

  // 4. Inside current 4-fret hand position box: map smoothly 1:1 with zero unnecessary hand shifts!
  const boxOffset = raw.fret - memory.anchorFret;
  if (boxOffset >= 0 && boxOffset <= 3) {
    // On a 2-fret pentatonic move from Index(1), prefer Ring(3) naturally (boxOffset = 2 -> finger 3)
    const fingerNum = Math.max(1, Math.min(4, boxOffset + 1));
    return {
      finger: String(fingerNum) as FingerCode,
      anchorFret: memory.anchorFret,
    };
  }

  // 5. Small 1-fret reach just outside the current box (avoid jarring full-hand jumps for 1-fret extensions!)
  if (boxOffset === 4 && raw.fret >= 5) {
    // Pinky stretches 1 fret up comfortably on mid/high neck
    return { finger: '4', anchorFret: memory.anchorFret + 1 };
  }
  if (boxOffset === -1 && raw.fret >= 1) {
    // Index reaches 1 fret down cleanly
    return { finger: '1', anchorFret: raw.fret };
  }

  // 6. Genuine position shift: anchor cleanly on the new region (open position for frets 1-4)
  if (raw.fret <= 4) {
    return {
      finger: String(Math.max(1, Math.min(4, raw.fret))) as FingerCode,
      anchorFret: 1,
    };
  }

  // When shifting down from a higher position, land comfortably with Ring(3) or Index(1)
  if (prevSingle && raw.fret < prevSingle.fret && prevSingle.fret - raw.fret <= 3) {
    return { finger: '1', anchorFret: raw.fret };
  }
  return { finger: '1', anchorFret: raw.fret };
}

/**
 * Ergonomic human guitar left-hand fingering solver with beat-to-beat memory.
 */
export function solveBeatFingering(
  rawNotes: RawNoteInput[],
  memoryOrAnchor: FingeringMemory | number = 1,
): {
  notes: ActiveGuitarNote[];
  barres: BarreSpan[];
  handPositionFret: number;
  nextMemory: FingeringMemory;
} {
  const memory: FingeringMemory =
    typeof memoryOrAnchor === 'number'
      ? createFingeringMemory(memoryOrAnchor)
      : memoryOrAnchor;

  if (rawNotes.length === 0) {
    return {
      notes: [],
      barres: [],
      handPositionFret: memory.anchorFret,
      nextMemory: memory,
    };
  }

  const fretted = rawNotes.filter((n) => n.fret > 0);
  if (fretted.length === 0) {
    // All open strings: preserve hand position smoothly
    const openResolved: ActiveGuitarNote[] = rawNotes
      .map((raw) => ({
        stringNumber: raw.stringNumber,
        fret: 0,
        midi: raw.midi,
        noteName: midiToNoteName(raw.midi, true),
        finger: '0' as FingerCode,
        techniques: raw.techniques,
        velocity: raw.velocity,
        isTied: raw.isTied,
      }))
      .sort((a, b) => a.stringNumber - b.stringNumber);

    return {
      notes: openResolved,
      barres: [],
      handPositionFret: memory.anchorFret,
      nextMemory: memory,
    };
  }

  const buildNextMemory = (
    resolved: ActiveGuitarNote[],
    anchorFret: number,
  ): FingeringMemory => {
    const prevPositions = new Map<string, FingerCode>();
    const prevByFinger = new Map<FingerCode, { stringNumber: number; fret: number }>();
    const activeFretted = resolved.filter((n) => n.fret > 0);

    for (const n of activeFretted) {
      prevPositions.set(`${n.stringNumber}:${n.fret}`, n.finger);
      if (!prevByFinger.has(n.finger)) {
        prevByFinger.set(n.finger, { stringNumber: n.stringNumber, fret: n.fret });
      }
    }

    const lastSingleNote =
      activeFretted.length === 1
        ? {
            stringNumber: activeFretted[0].stringNumber,
            fret: activeFretted[0].fret,
            finger: activeFretted[0].finger,
            hadSlideOut: activeFretted[0].techniques.includes('slide'),
          }
        : null;

    return {
      anchorFret: Math.max(1, Math.min(19, anchorFret)),
      prevPositions,
      prevByFinger,
      lastSingleNote,
    };
  };

  // --- CASE A: Single fretted note (with optional open strings) ---
  if (fretted.length === 1) {
    const target = fretted[0];
    const { finger, anchorFret } = solveSingleNoteFingering(target, memory);
    const resolved: ActiveGuitarNote[] = rawNotes
      .map((raw) => ({
        stringNumber: raw.stringNumber,
        fret: raw.fret,
        midi: raw.midi,
        noteName: midiToNoteName(raw.midi, true),
        finger: raw.fret <= 0 ? ('0' as FingerCode) : finger,
        techniques: raw.techniques,
        velocity: raw.velocity,
        isTied: raw.isTied,
      }))
      .sort((a, b) => a.stringNumber - b.stringNumber);

    const clampedAnchor = Math.max(1, Math.min(19, anchorFret));
    return {
      notes: resolved,
      barres: [],
      handPositionFret: clampedAnchor,
      nextMemory: buildNextMemory(resolved, clampedAnchor),
    };
  }

  // --- CASE B: Multi-note chord / dyad ---
  const minFret = Math.min(...fretted.map((n) => n.fret));
  const maxFret = Math.max(...fretted.map((n) => n.fret));
  const anchorFret =
    maxFret <= 4 && rawNotes.some((n) => n.fret === 0)
      ? 1
      : Math.max(1, minFret);

  // Check natural human open-chord template first (when GP doesn't specify explicit fingerings)
  const hasAnyExplicit = fretted.some((n) => mapAlphaTabFinger(n.explicitFinger) !== null);
  const openChordSig = fretted
    .map((n) => `${n.stringNumber}:${n.fret}`)
    .sort()
    .join(',');
  const openPreset = !hasAnyExplicit ? HUMAN_OPEN_CHORD_FINGERINGS[openChordSig] : undefined;

  if (openPreset) {
    const resolved: ActiveGuitarNote[] = rawNotes
      .map((raw) => ({
        stringNumber: raw.stringNumber,
        fret: raw.fret,
        midi: raw.midi,
        noteName: midiToNoteName(raw.midi, true),
        finger:
          raw.fret <= 0
            ? ('0' as FingerCode)
            : (openPreset[`${raw.stringNumber}:${raw.fret}`] ?? ('1' as FingerCode)),
        techniques: raw.techniques,
        velocity: raw.velocity,
        isTied: raw.isTied,
      }))
      .sort((a, b) => a.stringNumber - b.stringNumber);

    return {
      notes: resolved,
      barres: [],
      handPositionFret: 1,
      nextMemory: buildNextMemory(resolved, 1),
    };
  }

  // Detect index-finger barré (2+ notes on lowest fret when higher notes exist, or 3+ notes across spanning strings)
  const minFretGroup = fretted.filter((n) => n.fret === minFret);
  const barres: BarreSpan[] = [];
  let hasIndexBarre = false;
  if (
    minFret > 0 &&
    ((minFretGroup.length >= 2 && fretted.length >= 3) || minFretGroup.length >= 3)
  ) {
    const strings = minFretGroup.map((n) => n.stringNumber);
    const lowStr = Math.max(...strings);
    const highStr = Math.min(...strings);
    if (lowStr - highStr >= 1) {
      hasIndexBarre = true;
      barres.push({
        fret: minFret,
        fromString: highStr,
        toString: lowStr,
        finger: '1',
      });
    }
  }

  const assignedMap = solveChordBiomechanical(
    fretted,
    hasIndexBarre,
    minFret,
    anchorFret,
    memory,
  );

  const resolved: ActiveGuitarNote[] = rawNotes
    .map((raw) => ({
      stringNumber: raw.stringNumber,
      fret: raw.fret,
      midi: raw.midi,
      noteName: midiToNoteName(raw.midi, true),
      finger:
        raw.fret <= 0
          ? ('0' as FingerCode)
          : (assignedMap.get(`${raw.stringNumber}:${raw.fret}`) ?? ('1' as FingerCode)),
      techniques: raw.techniques,
      velocity: raw.velocity,
      isTied: raw.isTied,
    }))
    .sort((a, b) => a.stringNumber - b.stringNumber);

  const clampedAnchor = Math.max(1, Math.min(19, anchorFret));
  return {
    notes: resolved,
    barres,
    handPositionFret: clampedAnchor,
    nextMemory: buildNextMemory(resolved, clampedAnchor),
  };
}

/**
 * Lightweight chord recognizer from active MIDI notes when the GP score doesn't explicitly annotate a chord name.
 */
const CHORD_TEMPLATES: Array<{ suffix: string; intervals: number[] }> = [
  { suffix: '', intervals: [0, 4, 7] },
  { suffix: 'm', intervals: [0, 3, 7] },
  { suffix: '5', intervals: [0, 7] },
  { suffix: '7', intervals: [0, 4, 7, 10] },
  { suffix: 'maj7', intervals: [0, 4, 7, 11] },
  { suffix: 'm7', intervals: [0, 3, 7, 10] },
  { suffix: 'sus2', intervals: [0, 2, 7] },
  { suffix: 'sus4', intervals: [0, 5, 7] },
  { suffix: 'add9', intervals: [0, 2, 4, 7] },
  { suffix: 'madd9', intervals: [0, 2, 3, 7] },
  { suffix: '6', intervals: [0, 4, 7, 9] },
  { suffix: 'm6', intervals: [0, 3, 7, 9] },
  { suffix: 'dim', intervals: [0, 3, 6] },
  { suffix: 'aug', intervals: [0, 4, 8] },
];

export function detectChordName(midis: number[]): string | null {
  if (midis.length < 2) return null;
  const sorted = [...midis].sort((a, b) => a - b);
  const bassPitchClass = sorted[0] % 12;
  const uniquePCs = Array.from(new Set(sorted.map((m) => m % 12)));

  if (uniquePCs.length === 1) return null;

  let bestMatch: { name: string; score: number } | null = null;

  for (const root of uniquePCs) {
    const intervals = uniquePCs.map((pc) => (pc - root + 12) % 12).sort((a, b) => a - b);
    for (const tpl of CHORD_TEMPLATES) {
      const matched = tpl.intervals.filter((iv) => intervals.includes(iv)).length;
      const extra = intervals.filter((iv) => !tpl.intervals.includes(iv)).length;
      if (matched === tpl.intervals.length && extra === 0) {
        const isRootInBass = root === bassPitchClass;
        const score = tpl.intervals.length * 10 + (isRootInBass ? 5 : 0);
        const rootName = NOTE_NAMES_SHARP[root];
        const slash = isRootInBass ? '' : `/${NOTE_NAMES_SHARP[bassPitchClass]}`;
        const name = `${rootName}${tpl.suffix}${slash}`;
        if (!bestMatch || score > bestMatch.score) {
          bestMatch = { name, score };
        }
      }
    }
  }

  return bestMatch ? bestMatch.name : null;
}

export function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
