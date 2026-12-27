import { midiToFrequency } from './musicTheory';
import type { GuitarStyle } from '../types/guitar';

/**
 * Lightweight Karplus-Strong physical-modeling plucked guitar string synthesizer.
 * Used for interactive click-to-pluck on the visual guitar fretboard and instant preview feedback.
 */
class GuitarPluckSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.55;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public pluck(midi: number, style: GuitarStyle = 'electric', velocity = 0.85): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const freq = midiToFrequency(midi);
    const sampleRate = ctx.sampleRate;
    const duration = style === 'electric' ? 2.4 : 1.9;
    const totalSamples = Math.floor(sampleRate * duration);
    const period = Math.max(2, Math.round(sampleRate / freq));

    const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
    const output = buffer.getChannelData(0);

    // Initialize delay line with filtered noise burst (pick excitation)
    const ring = new Float32Array(period);
    let prevNoise = 0;
    const brightness = style === 'electric' ? 0.55 : 0.38;
    for (let i = 0; i < period; i++) {
      const white = Math.random() * 2 - 1;
      prevNoise = brightness * white + (1 - brightness) * prevNoise;
      ring[i] = prevNoise;
    }

    // Karplus-Strong lowpass feedback loop
    const decay = style === 'electric' ? 0.9968 : 0.9945;
    let ptr = 0;
    for (let i = 0; i < totalSamples; i++) {
      const current = ring[ptr];
      const next = ring[(ptr + 1) % period];
      const avg = 0.5 * (current + next) * decay;
      output[i] = current;
      ring[ptr] = avg;
      ptr = (ptr + 1) % period;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Shape tone according to electric vs acoustic body resonance
    const filter = ctx.createBiquadFilter();
    filter.type = style === 'electric' ? 'peaking' : 'lowpass';
    if (style === 'electric') {
      filter.frequency.value = 1800;
      filter.Q.value = 1.4;
      filter.gain.value = 4.5;
    } else {
      filter.frequency.value = 3400;
      filter.Q.value = 0.7;
    }

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const peak = Math.max(0.08, Math.min(0.95, velocity)) * 0.65;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    source.start(now);
    source.stop(now + duration + 0.02);
  }
}

export const guitarSynth = new GuitarPluckSynth();
