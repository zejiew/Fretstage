export type ScoreFormat = 'gp' | 'gp3' | 'gp4' | 'gp5' | 'gpx' | 'gtp' | 'atex';

export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced' | 'virtuoso';

export interface ScoreTrackSummary {
  index: number;
  name: string;
  stringCount: number;
  tuning: number[];
  tuningName: string;
  isPercussion: boolean;
}

export interface ScoreMetadata {
  id: string;
  title: string;
  artist: string;
  album?: string;
  filename: string;
  format: ScoreFormat;
  bpm: number;
  barCount: number;
  trackCount: number;
  tracks: ScoreTrackSummary[];
  defaultTrackIndex: number;
  tuningName: string;
  difficulty: DifficultyLevel;
  tags: string[];
  description?: string;
  sizeBytes: number;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
  source: 'cloud' | 'builtin';
}

export type Live2DEngineMode = 'kudryavka' | 'builtin' | 'cubism';

export type GuitarStyle = 'electric' | 'acoustic';

export type FretLabelMode = 'finger' | 'note' | 'fret';

export interface Live2DParamMapping {
  headAngleX: string;
  headAngleY: string;
  headAngleZ: string;
  bodyAngleX: string;
  bodyAngleZ: string;
  eyeBallX: string;
  mouthOpenY: string;
  leftHandFret: string;
  rightHandStrum: string;
}

export interface StageConfig {
  siteTitle: string;
  brandName: string;
  siteIconUrl: string;
  showTransparentHand: boolean;
  handOpacity: number;
  live2dMode: Live2DEngineMode;
  cubismModelUrl: string;
  cubismScale: number;
  cubismOffsetX: number;
  cubismOffsetY: number;
  showGuitarPropOverlay: boolean;
  swayIntensity: number;
  guitarStyle: GuitarStyle;
  defaultScoreId: string | null;
  paramMapping: Live2DParamMapping;
  characterName: string;
  stageSubtitle: string;
}

export const DEFAULT_PARAM_MAPPING: Live2DParamMapping = {
  headAngleX: 'ParamAngleX',
  headAngleY: 'ParamAngleY',
  headAngleZ: 'ParamAngleZ',
  bodyAngleX: 'ParamBodyAngleX',
  bodyAngleZ: 'ParamBodyAngleZ',
  eyeBallX: 'ParamEyeBallX',
  mouthOpenY: 'ParamMouthOpenY',
  leftHandFret: 'ParamArmL',
  rightHandStrum: 'ParamArmR',
};

export const DEFAULT_STAGE_CONFIG: StageConfig = {
  siteTitle: 'Fretstage 弦影工坊 — 可视化吉他演奏舞台',
  brandName: 'Fretstage 弦影工坊',
  siteIconUrl: '',
  showTransparentHand: true,
  handOpacity: 0.8,
  live2dMode: 'kudryavka',
  cubismModelUrl: '',
  cubismScale: 1.0,
  cubismOffsetX: 0,
  cubismOffsetY: 0,
  showGuitarPropOverlay: true,
  swayIntensity: 0.85,
  guitarStyle: 'electric',
  defaultScoreId: null,
  paramMapping: DEFAULT_PARAM_MAPPING,
  characterName: '库特公 · Kudryavka',
  stageSubtitle: 'LIVE GUITAR PERFORMANCE',
};

export type FingerCode = '0' | '1' | '2' | '3' | '4' | 'T';

export type NoteTechnique =
  | 'normal'
  | 'hammer'
  | 'pull'
  | 'slide'
  | 'bend'
  | 'vibrato'
  | 'harmonic'
  | 'palmMute'
  | 'dead'
  | 'letRing';

export interface ActiveGuitarNote {
  /** 1-based string number: 1 = highest pitch (high E), 6 = lowest pitch (low E) */
  stringNumber: number;
  fret: number;
  midi: number;
  noteName: string;
  finger: FingerCode;
  techniques: NoteTechnique[];
  velocity: number; // 0..1
  isGhost?: boolean;
  isTied?: boolean;
}

export interface BarreSpan {
  fret: number;
  fromString: number;
  toString: number;
  finger: FingerCode;
}

export type StrumDirection = 'down' | 'up' | 'pick' | 'rest';

export interface BeatVisualState {
  beatId: string;
  barIndex: number;
  beatIndex: number;
  chordName: string | null;
  notes: ActiveGuitarNote[];
  upcomingNotes: ActiveGuitarNote[];
  barres: BarreSpan[];
  handPositionFret: number; // anchor fret for the 4-fret position window
  strumDirection: StrumDirection;
  intensity: number; // 0..1
  hasBend: boolean;
  hasVibrato: boolean;
  hasSlide: boolean;
  isPalmMute: boolean;
  timestampMs: number;
}

export interface Live2DTelemetry {
  isPlaying: boolean;
  bpm: number;
  beatPhase: number; // 0..1 within current beat
  fretNorm: number; // 0..1 along the guitar neck (0 = nut, 1 = fret 22)
  targetFret: number;
  activeStrings: number[]; // 1..6
  strumDirection: StrumDirection;
  strumTriggerId: number;
  intensity: number; // 0..1
  hasBend: boolean;
  hasVibrato: boolean;
  isPalmMute: boolean;
  chordDensity: number; // 0..1 based on number of simultaneous notes
  chordName: string | null;
  barIndex: number;
  guitarStyle: GuitarStyle;
}

export interface AuthStatusResponse {
  requiresPassword: boolean;
  authenticated: boolean;
  devMode: boolean;
}
