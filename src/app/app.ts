import { Component, computed, signal } from '@angular/core';

import { BrowserSynthService } from './browser-synth.service';
import { PlayableShapeComponent, PlayableShapeMotion } from './playable-shape/playable-shape.component';

type MidiOutput = MIDIOutput;
type AudioContextLike = AudioContext;

interface ShapeSpec {
  id: string;
  label: string;
  note: number;
  width: number;
  height: number;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  zIndex: number;
  shapePath: string;
  waveform: OscillatorType;
  attack: number;
  release: number;
  detune: number;
  gain: number;
  filterFrequency: number;
  toneColor: string;
  glowColor: string;
}

const NOTE_OFF_DELAY_MS = 180;
const SYNTH_RELEASE_MS = 240;
const MAX_SHAPES = 8;

@Component({
  selector: 'app-root',
  imports: [PlayableShapeComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly title = signal('web_midi');
  protected readonly audioSupported = signal(false);
  protected readonly audioStatus = signal('Checking browser audio support...');
  protected readonly midiSupported = signal(false);
  protected readonly midiStatus = signal('Browser synth is ready. MIDI is optional.');
  protected readonly outputs = signal<MidiOutput[]>([]);
  protected readonly selectedOutputId = signal('');
  protected readonly noteNumber = signal(60);
  protected readonly velocity = signal(96);
  protected readonly modWheel = signal(0);
  protected readonly stageWidth = 960;
  protected readonly stageHeight = 520;
  protected readonly showcaseShapes = signal<ShapeSpec[]>([
    {
      id: 'cloud',
      label: 'Cloud',
      note: 60,
      width: 236,
      height: 164,
      x: 36,
      y: 24,
      rotation: -4,
      scale: 1.08,
      zIndex: 2,
      shapePath:
        'M77.5 111.5c-19.2 0-35-15.8-35-35 0-18 13.6-32.8 31.1-34.8C78.8 28.8 94.7 18 113 18c23 0 42 17.2 44.8 39.4 1.6-.3 3.2-.4 4.9-.4 16.8 0 30.5 13.6 30.5 30.5S179.5 118 162.7 118H77.5Z',
      waveform: 'sine' as const,
      attack: 0.04,
      release: 0.45,
      detune: -4,
      gain: 0.18,
      filterFrequency: 1500,
      toneColor: '#67e8f9',
      glowColor: 'rgba(103, 232, 249, 0.35)',
    },
    {
      id: 'rain',
      label: 'Raindrop',
      note: 65,
      width: 204,
      height: 176,
      x: 280,
      y: 36,
      rotation: 7,
      scale: 0.98,
      zIndex: 3,
      shapePath: 'M120 18c18 28 42 54 42 84 0 23-18.9 42-42 42s-42-19-42-42c0-30 24-56 42-84Z',
      waveform: 'triangle' as const,
      attack: 0.01,
      release: 0.26,
      detune: 8,
      gain: 0.16,
      filterFrequency: 2600,
      toneColor: '#93c5fd',
      glowColor: 'rgba(147, 197, 253, 0.35)',
    },
    {
      id: 'leaf',
      label: 'Leaf',
      note: 69,
      width: 240,
      height: 176,
      x: 160,
      y: 210,
      rotation: -10,
      scale: 1.02,
      zIndex: 1,
      shapePath:
        'M66 115c0-43 34-79 82-79 12 0 23 2.5 33 7-5.4 38-22.4 64.7-49.3 82.6-20.6 13.7-42.7 18.8-65.1 14.9-1.2-8.2-0.6-16.8-0.6-25.5Z',
      waveform: 'square' as const,
      attack: 0.015,
      release: 0.18,
      detune: 0,
      gain: 0.14,
      filterFrequency: 2000,
      toneColor: '#86efac',
      glowColor: 'rgba(134, 239, 172, 0.28)',
    },
  ]);
  protected readonly hybrids = signal<ShapeSpec[]>([]);
  protected readonly notePads = [
    { label: 'C4', note: 60 },
    { label: 'E4', note: 64 },
    { label: 'G4', note: 67 },
    { label: 'C5', note: 72 },
  ];
  protected readonly activeOutput = computed(() => {
    const selectedId = this.selectedOutputId();
    return this.outputs().find((output) => output.id === selectedId) ?? null;
  });

  private midiAccess: MIDIAccess | null = null;
  private pendingNoteOff: number | null = null;

  constructor(private readonly browserSynth: BrowserSynthService) {
    this.audioSupported.set(this.browserSynth.isSupported());
    this.audioStatus.set(
      this.audioSupported()
        ? 'Browser audio is available. Hover a shape to start the synth.'
        : 'This browser does not expose the Web Audio API.',
    );
    this.midiSupported.set(typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator);
    this.midiStatus.set(this.midiSupported() ? 'Web MIDI is available if you want hardware routing.' : 'This browser does not expose the Web MIDI API.');
  }

  protected async connectMidi(): Promise<void> {
    if (!this.midiSupported()) {
      this.midiStatus.set('Web MIDI is not supported in this browser.');
      return;
    }

    try {
      this.midiStatus.set('Requesting MIDI access...');
      this.midiAccess = await navigator.requestMIDIAccess();
      this.midiAccess.onstatechange = () => this.refreshOutputs();
      this.refreshOutputs();
      this.midiStatus.set('MIDI ready. Pick a hardware output and trigger a note.');
    } catch (error) {
      this.midiStatus.set(`Unable to access MIDI: ${this.describeError(error)}`);
    }
  }

  protected refreshOutputs(): void {
    if (!this.midiAccess) {
      this.outputs.set([]);
      this.selectedOutputId.set('');
      return;
    }

    const outputs = Array.from(this.midiAccess.outputs.values());
    this.outputs.set(outputs);
    if (!outputs.some((output) => output.id === this.selectedOutputId())) {
      this.selectedOutputId.set(outputs[0]?.id ?? '');
    }
  }

  protected selectOutput(outputId: string): void {
    this.selectedOutputId.set(outputId);
  }

  protected handleShapeMoved(motion: PlayableShapeMotion): void {
    const shapes = this.showcaseShapes();
    const movedShape = shapes.find((shape) => shape.id === motion.id);
    if (!movedShape) {
      return;
    }

    movedShape.x = motion.x;
    movedShape.y = motion.y;
    movedShape.note = motion.note;
    this.showcaseShapes.set([...shapes]);
  }

  protected handleShapeDragEnded(shapeId: string): void {
    this.detectCollisionsFor(shapeId);
  }

  protected setNoteNumber(rawValue: string): void {
    this.noteNumber.set(Number(rawValue));
  }

  protected setVelocity(rawValue: string): void {
    this.velocity.set(Number(rawValue));
  }

  protected setModWheel(rawValue: string): void {
    const value = Number(rawValue);
    this.modWheel.set(value);
    this.sendControlChange(1, value);
  }

  protected triggerNote(): void {
    this.playNote(this.noteNumber(), this.velocity());
  }

  protected playNote(note: number, velocity: number = this.velocity()): void {
    void this.browserSynth.play({
      note,
      velocity,
      waveform: 'sine',
      attack: 0.01,
      release: 0.22,
      gain: 0.2,
      filterFrequency: 1800,
    });

    const output = this.activeOutput();
    if (!output) {
      this.midiStatus.set(`Played note ${note} in the browser synth.`);
      return;
    }

    this.clearPendingNoteOff();
    output.send([0x90, note, velocity]);
    this.pendingNoteOff = window.setTimeout(() => {
      output.send([0x80, note, 0]);
    }, NOTE_OFF_DELAY_MS);
    this.midiStatus.set(`Sent note ${note} to ${output.name}.`);
  }

  protected panic(): void {
    const output = this.activeOutput();
    if (!output) {
      this.midiStatus.set('Choose a MIDI output first.');
      return;
    }

    this.clearPendingNoteOff();
    output.send([0xb0, 123, 0]);
    output.send([0xb0, 120, 0]);
    this.midiStatus.set(`Sent panic/all-notes-off to ${output.name}.`);
  }

  private sendControlChange(controller: number, value: number): void {
    const output = this.activeOutput();
    if (!output) {
      this.midiStatus.set('Choose a MIDI output first.');
      return;
    }

    output.send([0xb0, controller, value]);
    this.midiStatus.set(`Sent CC${controller}=${value} to ${output.name}.`);
  }

  private clearPendingNoteOff(): void {
    if (this.pendingNoteOff !== null) {
      window.clearTimeout(this.pendingNoteOff);
      this.pendingNoteOff = null;
    }
  }

  private describeError(error: unknown): string {
    return error instanceof Error ? error.message : 'unknown error';
  }

  private detectCollisionsFor(shapeId: string): void {
    const shapes = this.showcaseShapes();
    const draggedShape = shapes.find((shape) => shape.id === shapeId);
    if (!draggedShape) {
      return;
    }

    for (const otherShape of shapes) {
      if (otherShape.id === draggedShape.id) {
        continue;
      }

      if (!this.overlaps(draggedShape, otherShape)) {
        continue;
      }

      if (!this.makeRoomForHybrid()) {
        this.midiStatus.set(`Shape limit reached (${MAX_SHAPES}). Could not create another hybrid.`);
        return;
      }

      this.bounceApart(draggedShape, otherShape);
      this.spawnHybrid(draggedShape, otherShape);
      return;
    }
  }

  private overlaps(first: ShapeSpec, second: ShapeSpec): boolean {
    const firstLeft = first.x;
    const firstTop = first.y;
    const firstRight = first.x + first.width;
    const firstBottom = first.y + first.height;
    const secondLeft = second.x;
    const secondTop = second.y;
    const secondRight = second.x + second.width;
    const secondBottom = second.y + second.height;

    return firstLeft < secondRight && firstRight > secondLeft && firstTop < secondBottom && firstBottom > secondTop;
  }

  private spawnHybrid(first: ShapeSpec, second: ShapeSpec): void {
    const hybridId = `hybrid-${first.id}-${second.id}-${this.hybrids().length}`;
    const hybridNote = Number(((first.note + second.note) / 2 + 0.25).toFixed(2));
    const hybridWidth = Math.max(120, Math.round(Math.min(first.width, second.width) * 0.84));
    const hybridHeight = Math.max(96, Math.round(Math.min(first.height, second.height) * 0.84));
    const hybridScale = Math.max(0.6, Math.min(first.scale, second.scale) * 0.82);
    const hybridShape: ShapeSpec = {
      id: hybridId,
      label: `${first.label} × ${second.label}`,
      note: hybridNote,
      width: hybridWidth,
      height: hybridHeight,
      x: Math.round((first.x + second.x) / 2),
      y: Math.round((first.y + second.y) / 2),
      rotation: (first.rotation + second.rotation) / 2,
      scale: hybridScale,
      zIndex: Math.max(first.zIndex, second.zIndex) + 1,
      shapePath: this.combinePaths(first.shapePath, second.shapePath),
      waveform: first.waveform,
      attack: Math.min(first.attack, second.attack),
      release: Math.max(0.12, Math.min(first.release, second.release) * 0.78),
      detune: (first.detune + second.detune) / 2,
      gain: Math.min(0.22, (first.gain + second.gain) / 2),
      filterFrequency: Math.round((first.filterFrequency + second.filterFrequency) / 2),
      toneColor: this.mixColor(first.toneColor, second.toneColor),
      glowColor: 'rgba(250, 204, 21, 0.35)',
    };

    this.hybrids.set([...this.hybrids(), hybridShape]);
    this.showcaseShapes.set([...this.showcaseShapes(), hybridShape]);
    void this.playNote(hybridNote, 108);
    this.midiStatus.set(`Created hybrid shape from ${first.label} and ${second.label}.`);
  }

  private makeRoomForHybrid(): boolean {
    const hybrids = this.hybrids();
    const shapes = this.showcaseShapes();
    if (shapes.length < MAX_SHAPES) {
      return true;
    }

    if (hybrids.length === 0) {
      const [, ...remainingShapes] = shapes;
      this.showcaseShapes.set(remainingShapes);
      return true;
    }

    const oldestHybrid = hybrids[0];
    this.hybrids.set(hybrids.slice(1));
    this.showcaseShapes.set(shapes.filter((shape) => shape.id !== oldestHybrid.id));
    return true;
  }

  private bounceApart(first: ShapeSpec, second: ShapeSpec): void {
    const firstLeft = first.x;
    const firstTop = first.y;
    const firstRight = first.x + first.width;
    const firstBottom = first.y + first.height;
    const secondLeft = second.x;
    const secondTop = second.y;
    const secondRight = second.x + second.width;
    const secondBottom = second.y + second.height;
    const overlapX = Math.min(firstRight, secondRight) - Math.max(firstLeft, secondLeft);
    const overlapY = Math.min(firstBottom, secondBottom) - Math.max(firstTop, secondTop);
    const padding = 24;

    if (overlapX <= overlapY) {
      const shift = overlapX + padding;
      if (firstLeft <= secondLeft) {
        first.x = this.clamp(first.x - shift / 2, 0, Math.max(0, this.stageWidth - first.width));
        second.x = this.clamp(second.x + shift / 2, 0, Math.max(0, this.stageWidth - second.width));
      } else {
        first.x = this.clamp(first.x + shift / 2, 0, Math.max(0, this.stageWidth - first.width));
        second.x = this.clamp(second.x - shift / 2, 0, Math.max(0, this.stageWidth - second.width));
      }
    } else {
      const shift = overlapY + padding;
      if (firstTop <= secondTop) {
        first.y = this.clamp(first.y - shift / 2, 0, Math.max(0, this.stageHeight - first.height));
        second.y = this.clamp(second.y + shift / 2, 0, Math.max(0, this.stageHeight - second.height));
      } else {
        first.y = this.clamp(first.y + shift / 2, 0, Math.max(0, this.stageHeight - first.height));
        second.y = this.clamp(second.y - shift / 2, 0, Math.max(0, this.stageHeight - second.height));
      }
    }

    this.showcaseShapes.set([...this.showcaseShapes()]);
  }

  private combinePaths(firstPath: string, secondPath: string): string {
    return `${firstPath} ${secondPath}`;
  }

  private mixColor(first: string, second: string): string {
    return `color-mix(in srgb, ${first} 50%, ${second} 50%)`;
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }
}
