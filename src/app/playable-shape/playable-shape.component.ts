import { Component, ElementRef, EventEmitter, HostBinding, HostListener, Input, Output } from '@angular/core';

import { BrowserSynthService } from '../browser-synth.service';

export interface PlayableShapeMotion {
  id: string;
  x: number;
  y: number;
  note: number;
  width: number;
  height: number;
}

@Component({
  selector: 'app-playable-shape',
  templateUrl: './playable-shape.component.html',
  styleUrl: './playable-shape.component.css',
})
export class PlayableShapeComponent {
  @Input({ required: true }) id = '';
  @Input({ required: true }) label = '';
  @Input({ required: true })
  set note(value: number) {
    this.baseNote = value;
    if (!this.dragging) {
      this.currentNote = value;
    }
  }

  get note(): number {
    return this.baseNote;
  }

  @Input() pitchRangeX = 14;
  @Input() pitchRangeY = 10;
  @Input() microtoneStep = 0;
  @Input() shapePath = '';
  @Input() shapePaths: string[] = [];
  @Input() viewBox = '0 0 240 160';
  @Input() waveform: OscillatorType = 'sine';
  @Input() attack = 0.01;
  @Input() release = 0.22;
  @Input() detune = 0;
  @Input() velocity = 96;
  @Input() gain = 0.2;
  @Input() filterFrequency = 1800;
  @Input() toneColor = '#67e8f9';
  @Input() surfaceColor = 'rgba(15, 23, 42, 0.85)';
  @Input() glowColor = 'rgba(34, 211, 238, 0.25)';
  @Input() width = 220;
  @Input() height = 160;
  @Input() rotation = -1;
  @Input() scale = 1;
  @Input() boundsWidth = 0;
  @Input() boundsHeight = 0;
  @Input()
  set x(value: number) {
    this._x = value;
    this.syncHostPosition();
  }

  get x(): number {
    return this._x;
  }

  @Input()
  set y(value: number) {
    this._y = value;
    this.syncHostPosition();
  }

  get y(): number {
    return this._y;
  }

  @Input()
  set zIndex(value: number) {
    this._zIndex = value;
    this.hostZIndex = value;
  }

  get zIndex(): number {
    return this._zIndex;
  }

  @HostBinding('style.left.px') protected hostLeft = 0;
  @HostBinding('style.top.px') protected hostTop = 0;
  @HostBinding('style.zIndex') protected hostZIndex = 1;

  @Output() moved = new EventEmitter<PlayableShapeMotion>();
  @Output() dragStarted = new EventEmitter<string>();
  @Output() dragEnded = new EventEmitter<string>();

  protected currentNote = 60;
  protected dragOffsetX = 0;
  protected dragOffsetY = 0;
  protected dragging = false;

  private baseNote = 60;
  private activePointerId: number | null = null;
  private pointerOffsetX = 0;
  private pointerOffsetY = 0;
  private _x = 0;
  private _y = 0;
  private _zIndex = 1;

  constructor(
    private readonly browserSynth: BrowserSynthService,
    private readonly elementRef: ElementRef<HTMLElement>,
  ) {
    this.syncHostPosition();
    this.hostZIndex = this.zIndex;
  }

  @Input()
  set position(value: { x: number; y: number } | null) {
    if (!value) {
      return;
    }

    this.x = value.x;
    this.y = value.y;
    this.syncHostPosition();
  }

  get position(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }

  get ariaLabel(): string {
    return `${this.label} note ${this.displayNote}. Drag to change pitch.`;
  }

  get displayNote(): string {
    return this.currentNote % 1 === 0 ? `${this.currentNote.toFixed(0)}` : this.currentNote.toFixed(2);
  }

  get widthCss(): string {
    return `${this.width}px`;
  }

  get heightCss(): string {
    return `${this.height}px`;
  }

  get rotationCss(): string {
    return `${this.rotation}deg`;
  }

  get scaleCss(): string {
    return `${this.scale}`;
  }

  async play(): Promise<void> {
    await this.browserSynth.play({
      note: this.currentNote,
      velocity: this.velocity,
      waveform: this.waveform,
      attack: this.attack,
      release: this.release,
      detune: this.detune,
      gain: this.gain,
      filterFrequency: this.filterFrequency,
    });
  }

  beginDrag(event: PointerEvent): void {
    event.preventDefault();
    this.dragging = true;
    this.activePointerId = event.pointerId;
    this.dragStarted.emit(this.id);
    const stageRect = this.stageRect();
    this.pointerOffsetX = event.clientX - stageRect.left - this.hostLeft;
    this.pointerOffsetY = event.clientY - stageRect.top - this.hostTop;
    this.moveTo(event.clientX, event.clientY);
    this.updateFromPosition(this.hostLeft + this.width / 2, this.hostTop + this.height / 2);
    this.emitMotion();
    void this.play();
  }

  @HostListener('window:pointermove', ['$event'])
  handleWindowPointerMove(event: PointerEvent): void {
    if (!this.dragging || event.pointerId !== this.activePointerId) {
      return;
    }

    this.moveTo(event.clientX, event.clientY);
    this.updateFromPosition(this.hostLeft + this.width / 2, this.hostTop + this.height / 2);
    this.emitMotion();
    void this.play();
  }

  @HostListener('window:pointerup', ['$event'])
  @HostListener('window:pointercancel', ['$event'])
  handleWindowPointerEnd(event: PointerEvent): void {
    if (this.activePointerId !== null && event.pointerId !== this.activePointerId) {
      return;
    }

    this.dragging = false;
    this.activePointerId = null;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.pointerOffsetX = 0;
    this.pointerOffsetY = 0;
    this.dragEnded.emit(this.id);
  }

  handlePointerEnter(): void {
    if (this.dragging) {
      return;
    }

    void this.play();
  }

  handleSpace(event: Event): void {
    event.preventDefault();
  }

  private syncHostPosition(): void {
    this.hostLeft = this.x;
    this.hostTop = this.y;
    this.hostZIndex = this.zIndex;
  }

  private moveTo(clientX: number, clientY: number): void {
    const stageRect = this.stageRect();
    const stageWidth = this.boundsWidth > 0 ? this.boundsWidth : stageRect.width;
    const stageHeight = this.boundsHeight > 0 ? this.boundsHeight : stageRect.height;
    const nextLeft = clientX - stageRect.left - this.pointerOffsetX;
    const nextTop = clientY - stageRect.top - this.pointerOffsetY;

    this.hostLeft = this.clamp(nextLeft, 0, Math.max(0, stageWidth - this.width));
    this.hostTop = this.clamp(nextTop, 0, Math.max(0, stageHeight - this.height));
  }

  private updateFromPosition(centerX: number, centerY: number): void {
    const stageRect = this.stageRect();
    const stageWidth = this.boundsWidth > 0 ? this.boundsWidth : stageRect.width;
    const stageHeight = this.boundsHeight > 0 ? this.boundsHeight : stageRect.height;
    const normalizedX = this.clamp(centerX / Math.max(1, stageWidth), 0, 1);
    const normalizedY = this.clamp(centerY / Math.max(1, stageHeight), 0, 1);
    const rawNote = this.baseNote + (normalizedX - 0.5) * this.pitchRangeX + (0.5 - normalizedY) * this.pitchRangeY;
    const snappedNote = this.microtoneStep > 0 ? Math.round(rawNote / this.microtoneStep) * this.microtoneStep : rawNote;

    this.currentNote = Number(snappedNote.toFixed(3));
    this.dragOffsetX = Math.round((normalizedX - 0.5) * 18);
    this.dragOffsetY = Math.round((normalizedY - 0.5) * 12);
  }

  private emitMotion(): void {
    this.moved.emit({
      id: this.id,
      x: this.hostLeft,
      y: this.hostTop,
      note: this.currentNote,
      width: this.width,
      height: this.height,
    });
  }

  private stageRect(): DOMRect {
    const stageElement = this.elementRef.nativeElement.parentElement ?? this.elementRef.nativeElement;
    return stageElement.getBoundingClientRect();
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }
}
