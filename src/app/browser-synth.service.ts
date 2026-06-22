import { Injectable } from '@angular/core';

export interface BrowserSynthVoiceOptions {
  note: number;
  velocity?: number;
  waveform?: OscillatorType;
  attack?: number;
  release?: number;
  detune?: number;
  gain?: number;
  filterFrequency?: number;
  subOctaveMix?: number;
}

@Injectable({ providedIn: 'root' })
export class BrowserSynthService {
  private audioContext: AudioContext | null = null;

  isSupported(): boolean {
    return typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window);
  }

  async play(options: BrowserSynthVoiceOptions): Promise<void> {
    if (!this.isSupported()) {
      return;
    }

    const context = await this.ensureContext();
    if (!context) {
      return;
    }

    const note = options.note;
    const velocity = Math.max(1, Math.min(options.velocity ?? 96, 127));
    const attack = Math.max(0.001, options.attack ?? 0.01);
    const release = Math.max(0.02, options.release ?? 0.22);
    const detune = options.detune ?? 0;
    const gainLevel = options.gain ?? 0.2;
    const filterFrequency = options.filterFrequency ?? 1800;
    const subOctaveMix = options.subOctaveMix ?? 0.2;
    const now = context.currentTime;
    const outputLevel = Math.max(0.02, (velocity / 127) * gainLevel);

    const filter = context.createBiquadFilter();
    const mainGain = context.createGain();
    const subGain = context.createGain();
    const oscillator = context.createOscillator();
    const subOscillator = context.createOscillator();

    oscillator.type = options.waveform ?? 'sine';
    oscillator.frequency.value = this.midiNoteToFrequency(note);
    oscillator.detune.value = detune;

    subOscillator.type = 'triangle';
    subOscillator.frequency.value = this.midiNoteToFrequency(note - 12);
    subOscillator.detune.value = detune;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFrequency, now);
    filter.Q.value = 0.8;

    mainGain.gain.setValueAtTime(0.0001, now);
    mainGain.gain.linearRampToValueAtTime(outputLevel, now + attack);
    mainGain.gain.exponentialRampToValueAtTime(0.0001, now + attack + release);

    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(outputLevel * subOctaveMix, now + attack);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + attack + release);

    oscillator.connect(filter);
    subOscillator.connect(subGain);
    subGain.connect(filter);
    filter.connect(mainGain);
    mainGain.connect(context.destination);

    oscillator.start(now);
    subOscillator.start(now);
    oscillator.stop(now + attack + release + 0.15);
    subOscillator.stop(now + attack + release + 0.15);
  }

  private async ensureContext(): Promise<AudioContext | null> {
    if (this.audioContext) {
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      return this.audioContext;
    }

    const AudioContextConstructor =
      window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextConstructor) {
      return null;
    }

    this.audioContext = new AudioContextConstructor();
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }

    return this.audioContext;
  }

  private midiNoteToFrequency(note: number): number {
    return 440 * Math.pow(2, (note - 69) / 12);
  }
}
