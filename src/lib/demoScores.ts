import type { ScoreMetadata } from '../types/guitar';
import { STANDARD_6_TUNING } from './musicTheory';

export interface BuiltinDemoScore {
  meta: ScoreMetadata;
  alphaTex: string;
}

export const BUILTIN_DEMO_SCORES: BuiltinDemoScore[] = [
  {
    meta: {
      id: 'demo-starlight-arpeggio',
      title: '星夜指弹序曲 · Starlight Arpeggio',
      artist: 'FretStage Studio',
      album: 'Built-in Showcase',
      filename: 'starlight-arpeggio.atex',
      format: 'atex',
      bpm: 102,
      barCount: 8,
      trackCount: 1,
      tracks: [
        {
          index: 0,
          name: 'Acoustic Steel Guitar',
          stringCount: 6,
          tuning: STANDARD_6_TUNING,
          tuningName: 'Standard E (EADGBE)',
          isPercussion: false,
        },
      ],
      defaultTrackIndex: 0,
      tuningName: 'Standard E (EADGBE)',
      difficulty: 'intermediate',
      tags: ['指弹', '分解和弦', '内置演示'],
      description: '流畅的 Am–F–C–G 分解和弦与高把位旋律过渡，展示跨把位指法与扫弦律动。',
      sizeBytes: 1420,
      featured: true,
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      source: 'builtin',
    },
    alphaTex: `\\title "Starlight Arpeggio"
\\artist "FretStage Studio"
\\tempo 102
.
\\track "Acoustic Steel Guitar"
\\staff {score tabs}
\\instrument 25
\\tuning E4 B3 G3 D3 A2 E2
:8 (0.5 2.4 2.3 1.2){ch "Am"} 0.1 1.2 2.3 0.1 2.4 1.2 2.3 |
(1.6 3.5 3.4 2.3 1.2 1.1){ch "F"} 2.3 1.2 1.1 3.4 2.3 1.2 1.1 |
(3.5 2.4 0.3 1.2 0.1){ch "C"} 0.3 1.2 0.1 2.4 0.3 1.2 3.1 |
(3.6 2.5 0.4 0.3 0.2 3.1){ch "G"} 0.3 0.2 3.1 0.4 0.3 3.2 0.1 |
:8 (5.6 7.5 7.4 5.3 5.2 5.1){ch "Am"} 5.2 5.1 7.1{h} 8.1 7.1 5.1 8.2 |
(8.5 10.4 9.3 8.2){ch "Fmaj7"} 10.2{sl} 12.2 10.1 8.1 9.3 8.2 7.1 5.1 |
(3.5 5.4 5.3 5.2){ch "Cadd9"} 7.1{v} 5.1 3.1 5.2 3.2 5.3 3.1 |
:4 (3.6 0.4 0.3 0.2 3.1){ch "G"} (2.5 0.4 0.3 3.2 2.1){ch "G/B"} :2 (0.5{lr} 2.4{lr} 2.3{lr} 1.2{lr} 0.1{lr}){ch "Am"} |`,
  },
  {
    meta: {
      id: 'demo-neon-rock-riff',
      title: '霓虹电音摇滚 · Neon Drive Riff',
      artist: 'FretStage Studio',
      album: 'Electric Sessions',
      filename: 'neon-drive-riff.atex',
      format: 'atex',
      bpm: 126,
      barCount: 8,
      trackCount: 1,
      tracks: [
        {
          index: 0,
          name: 'Overdriven Lead Guitar',
          stringCount: 6,
          tuning: STANDARD_6_TUNING,
          tuningName: 'Standard E (EADGBE)',
          isPercussion: false,
        },
      ],
      defaultTrackIndex: 0,
      tuningName: 'Standard E (EADGBE)',
      difficulty: 'advanced',
      tags: ['电吉他', '摇滚Riff', '推弦与击勾弦'],
      description: '充满动感的强力和弦切分与 E 小调五声音阶高把位 Solo，包含击弦、滑音与揉弦技巧。',
      sizeBytes: 1580,
      featured: false,
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      source: 'builtin',
    },
    alphaTex: `\\title "Neon Drive Riff"
\\artist "FretStage Studio"
\\tempo 126
.
\\track "Overdriven Lead Guitar"
\\staff {score tabs}
\\instrument 29
\\tuning E4 B3 G3 D3 A2 E2
:8 (0.6 2.5 2.4){ch "E5"} 0.6{pm} 0.6{pm} (3.6 5.5 5.4){ch "G5"} 0.6{pm} (5.6 7.5 7.4){ch "A5"} 0.6{pm} (3.6 5.5){ch "G5"} |
(0.6 2.5 2.4){ch "E5"} 0.6{pm} (7.5 9.4){ch "E5"} (5.5 7.4){ch "D5"} 5.4{h} 7.4 5.3 7.3{v} |
(3.5 5.4 5.3){ch "C5"} 3.5{pm} 3.5{pm} (5.5 7.4 7.3){ch "D5"} 5.5{pm} (7.5 9.4 9.3){ch "E5"} 9.3 7.3 |
(5.6 7.5 7.4){ch "A5"} 7.4 5.4 (7.6 9.5 9.4){ch "B5"} 9.4 7.4 9.3{sl} 11.3 |
:16 12.1 15.1 12.1 15.2 12.2 14.3 12.3 14.4 :8 12.3{h} 14.3 12.2 15.2{v} |
:8 15.2{b (0 4)} 15.2 12.2 14.3 12.3 14.3 15.2 12.1 |
:16 15.1 14.1 12.1 15.2 14.2 12.2 14.3 12.3 :8 14.4{sl} 12.4 14.3{v} 12.2 |
:4 (0.6 2.5 2.4 0.3 0.2 0.1){ch "Em"} (3.6 5.5 5.4){ch "G5"} :2 (0.6 2.5 2.4 4.3){ch "Em9" v} |`,
  },
  {
    meta: {
      id: 'demo-canon-etude',
      title: '卡农幻想练习曲 · Canon Fret Etude',
      artist: 'J. Pachelbel / Arr. FretStage',
      album: 'Classical Crossover',
      filename: 'canon-etude.atex',
      format: 'atex',
      bpm: 94,
      barCount: 8,
      trackCount: 1,
      tracks: [
        {
          index: 0,
          name: 'Clean Electric Guitar',
          stringCount: 6,
          tuning: STANDARD_6_TUNING,
          tuningName: 'Standard E (EADGBE)',
          isPercussion: false,
        },
      ],
      defaultTrackIndex: 0,
      tuningName: 'Standard E (EADGBE)',
      difficulty: 'beginner',
      tags: ['经典旋律', 'D大调', '入门推荐'],
      description: '经典 D 大调卡农进行与清晰琶音指法，非常适合观察把位移动与四指配合。',
      sizeBytes: 1310,
      featured: false,
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      source: 'builtin',
    },
    alphaTex: `\\title "Canon Fret Etude"
\\artist "J. Pachelbel / Arr. FretStage"
\\tempo 94
.
\\track "Clean Electric Guitar"
\\staff {score tabs}
\\instrument 27
\\tuning E4 B3 G3 D3 A2 E2
:4 (0.4 2.3 3.2 2.1){ch "D"} 2.1 (0.5 2.4 2.3 2.2 0.1){ch "A"} 0.1 |
(2.5 4.4 4.3 3.2 2.1){ch "Bm"} 2.1 (2.6 4.5 4.4 2.3 2.2 2.1){ch "F#m"} 2.1 |
(3.6 2.5 0.4 0.3 3.2 3.1){ch "G"} 3.1 (0.4 2.3 3.2 2.1){ch "D"} 2.1 |
(3.6 2.5 0.4 0.3 3.2 3.1){ch "G"} 3.1 (0.5 2.4 2.3 2.2 0.1){ch "A"} 2.2 |
:8 2.1 0.1 2.1 3.1 5.1 3.1 2.1 0.1 |
3.2 2.2 3.2 5.2 2.1 3.1 2.1 0.1 |
3.2 2.2 0.2 2.3 4.3 2.3 0.3 2.4 |
:4 (3.6 0.4 0.3 3.2 3.1){ch "G"} (0.5 2.4 2.3 2.2 5.1){ch "A"} :2 (0.4{lr} 2.3{lr} 3.2{lr} 2.1{lr}){ch "D"} |`,
  },
];

export function getBuiltinScoreById(id: string): BuiltinDemoScore | undefined {
  return BUILTIN_DEMO_SCORES.find((s) => s.meta.id === id);
}
