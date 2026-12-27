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
  // Display from lowest string to highest string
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
  explicitFinger?: number; // alphaTab Fingers enum: 0=Unknown, 1=Thumb, 2=Index, 3=Middle, 4=Annular, 5=Little
  techniques: NoteTechnique[];
  velocity: number;
  isTied?: boolean;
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
 * Ergonomic guitar left-hand fingering solver.
 * Respects GP explicit fingerings first, detects barrés, and keeps hand anchor smooth across beats.
 */
export function solveBeatFingering(
  rawNotes: RawNoteInput[],
  previousAnchorFret = 1,
): {
  notes: ActiveGuitarNote[];
  barres: BarreSpan[];
  handPositionFret: number;
} {
  if (rawNotes.length === 0) {
    return { notes: [], barres: [], handPositionFret: previousAnchorFret };
  }

  const fretted = rawNotes.filter((n) => n.fret > 0);
  let anchorFret = previousAnchorFret;

  if (fretted.length > 0) {
    const minFret = Math.min(...fretted.map((n) => n.fret));
    const maxFret = Math.max(...fretted.map((n) => n.fret));

    if (fretted.length === 1) {
      // Keep previous 4-fret hand box if the single note falls comfortably inside it
      if (minFret >= previousAnchorFret && minFret <= previousAnchorFret + 3) {
        anchorFret = previousAnchorFret;
      } else if (minFret <= 4) {
        anchorFret = 1;
      } else {
        anchorFret = Math.max(1, minFret);
      }
    } else {
      // Multi-note chord or dyad: anchor at the lowest fretted note (or 1 for open-position chords)
      if (maxFret <= 4 && rawNotes.some((n) => n.fret === 0)) {
        anchorFret = 1;
      } else {
        anchorFret = Math.max(1, minFret);
      }
    }
  }

  // Group fretted notes by fret to detect barré and stacked fingers on the same fret
  const fretGroups = new Map<number, RawNoteInput[]>();
  for (const n of fretted) {
    const list = fretGroups.get(n.fret) ?? [];
    list.push(n);
    fretGroups.set(n.fret, list);
  }

  const barres: BarreSpan[] = [];
  const minFret = fretted.length > 0 ? Math.min(...fretted.map((n) => n.fret)) : 0;
  const minFretGroup = fretGroups.get(minFret) ?? [];

  // Detect index-finger barré: 2+ notes on the lowest fret when there are additional higher-fret notes,
  // or 3+ notes sharing the lowest fret across spanning strings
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

  // Sort fretted notes from bass string (higher stringNumber) to treble string for natural finger stacking
  const fingerUsage = new Map<string, number>();
  const resolved: ActiveGuitarNote[] = rawNotes.map((raw) => {
    const noteName = midiToNoteName(raw.midi, true);

    if (raw.fret <= 0) {
      return {
        stringNumber: raw.stringNumber,
        fret: 0,
        midi: raw.midi,
        noteName,
        finger: '0',
        techniques: raw.techniques,
        velocity: raw.velocity,
        isTied: raw.isTied,
      };
    }

    const explicit = mapAlphaTabFinger(raw.explicitFinger);
    if (explicit) {
      return {
        stringNumber: raw.stringNumber,
        fret: raw.fret,
        midi: raw.midi,
        noteName,
        finger: explicit,
        techniques: raw.techniques,
        velocity: raw.velocity,
        isTied: raw.isTied,
      };
    }

    if (hasIndexBarre && raw.fret === minFret) {
      return {
        stringNumber: raw.stringNumber,
        fret: raw.fret,
        midi: raw.midi,
        noteName,
        finger: '1',
        techniques: raw.techniques,
        velocity: raw.velocity,
        isTied: raw.isTied,
      };
    }

    const offset = raw.fret - anchorFret;
    let baseFingerNum = Math.max(1, Math.min(4, offset + 1));

    // If multiple non-barre notes share the same fret (e.g. A major 2-2-2 or Em 2-2),
    // stack fingers cleanly from bass to treble
    const sameFretNotes = (fretGroups.get(raw.fret) ?? [])
      .slice()
      .sort((a, b) => b.stringNumber - a.stringNumber);
    if (sameFretNotes.length > 1) {
      const idxInGroup = sameFretNotes.findIndex(
        (n) => n.stringNumber === raw.stringNumber,
      );
      if (hasIndexBarre) {
        // Reserve finger 1 for the barré
        baseFingerNum = Math.min(4, Math.max(2, baseFingerNum) + idxInGroup);
      } else {
        baseFingerNum = Math.min(4, baseFingerNum + idxInGroup);
      }
    } else if (hasIndexBarre && baseFingerNum === 1) {
      baseFingerNum = 2;
    }

    // Avoid duplicate non-barre finger collision when possible
    const key = String(baseFingerNum);
    const count = fingerUsage.get(key) ?? 0;
    if (count > 0 && baseFingerNum < 4 && !(hasIndexBarre && raw.fret === minFret)) {
      baseFingerNum = Math.min(4, baseFingerNum + 1);
    }
    fingerUsage.set(String(baseFingerNum), (fingerUsage.get(String(baseFingerNum)) ?? 0) + 1);

    const finger = String(baseFingerNum) as FingerCode;
    return {
      stringNumber: raw.stringNumber,
      fret: raw.fret,
      midi: raw.midi,
      noteName,
      finger,
      techniques: raw.techniques,
      velocity: raw.velocity,
      isTied: raw.isTied,
    };
  });

  // Sort output by string number ascending (high E to low E)
  resolved.sort((a, b) => a.stringNumber - b.stringNumber);

  return {
    notes: resolved,
    barres,
    handPositionFret: Math.max(1, Math.min(19, anchorFret)),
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
