import {pinClipboard} from "../../document/clipboard";
import {snapPinVolume} from "../../model/pin-volume";
import {activeNoteSelection, ChangePatternNotes, moveInterval, type NoteInterval} from "../../document/note-selection";

import { Config, NotePin, makeNotePin, Note, makeNote, Pattern } from '../../model';
import { volumeIsOnOff } from '../../model/instrument';
import { ChangeEnsurePatternExists, ChangeChannelBar, ChangePitchAdded, ChangePinTime, ChangePitchBend, ChangeNoteAdded, ChangeNoteTruncate, ChangeVolumeBend, ChangeTransposeNote } from '../../document/changes';
import { UndoableChange, ChangeSequence } from '../../document/Change';
import { SongDocument } from '../../document/SongDocument';
import { html, svgElement } from '../shell/html';
import { EditorLifecycle } from './lifecycle';
/*
Copyright (C) 2018 John Nesky

Permission is hereby granted, free of charge, to any person obtaining a copy of 
this software and associated documentation files (the "Software"), to deal in 
the Software without restriction, including without limitation the rights to 
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies 
of the Software, and to permit persons to whom the Software is furnished to do 
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all 
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR 
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, 
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE 
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER 
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, 
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE 
SOFTWARE.
*/



	function prettyNumber(value: number): string {
		return value.toFixed(2).replace(/\.?0*$/, "");
	}
	
	function makeEmptyReplacementElement(node: Node): Node {
		const clone: Node = node.cloneNode(false);
		node.parentNode!.replaceChild(clone, node);
		return clone;
	}
	
	class PatternCursor {
		public valid:        boolean = false;
		public prevNote:     Note | null = null;
		public curNote:      Note | null = null;
		public nextNote:     Note | null = null;
		public pitch:        number = 0;
		public pitchIndex:   number = -1;
		public curIndex:     number = 0;
		public start:        number = 0;
		public end:          number = 0;
		public part:         number = 0;
		public exactPart:    number = 0;
		public notePart:     number = 0;
		public nearPinIndex: number = 0;
		public pins:         NotePin[] = [];
	}
	
	export class PatternEditor {
 private readonly _lifecycle = new EditorLifecycle();
 public dispose(): void { this._clearHold(); this._lifecycle.dispose(); }
 public refresh(): void { this._documentChanged(); }
		private readonly _svgNoteBackground: SVGPatternElement;
		private readonly _svgDrumBackground: SVGPatternElement;
		private readonly _svgBackground: SVGRectElement;
		private _svgNoteContainer: SVGSVGElement;
		private readonly _svgPlayhead: SVGRectElement;
		private readonly _svgPreview: SVGPathElement;
		private readonly _svgSelection = <SVGRectElement> svgElement("rect", {class: "cb-note-selection", x: "0", y: "0", width: "0", visibility: "hidden"});
		// How the current gesture treats the note-time selection; null for ordinary note editing.
		private _selectionGesture: "start" | "end" | "move" | "shift" | null = null;
		private _selectionBeforeDrag: NoteInterval | null = null;
		private _holdTimer: number = 0;
		private readonly _svg: SVGSVGElement;
		public readonly container: HTMLDivElement;
		
		private readonly _defaultPitchHeight: number = 13;
		private readonly _defaultDrumHeight: number = 40;
		private readonly _backgroundPitchRows: SVGRectElement[] = [];
		private readonly _backgroundDrumRow: SVGRectElement = <SVGRectElement> svgElement("rect");
		private readonly _defaultPinChannels: NotePin[][] = [
			[makeNotePin(0, 0, 15), makeNotePin(0, 2, 15)],
			[makeNotePin(0, 0, 15), makeNotePin(0, 2, 15)],
			[makeNotePin(0, 0, 15), makeNotePin(0, 2, 15)],
			[makeNotePin(0, 0, 15), makeNotePin(0, 2, 0)],
		];
		
		private _editorWidth!: number;
		private _editorHeight: number = 481;
		private _partWidth!: number;
		private _pitchHeight!: number;
		private _pitchCount!: number;
		private _mouseX: number = 0;
		private _mouseY: number = 0;
		private _mouseDown: boolean = false;
		private _mouseOver: boolean = false;
		private _mouseDragging: boolean = false;
		private _mouseHorizontal: boolean = false;
		private _usingTouch: boolean = false;
		private _copiedPinChannels: NotePin[][] = [];
        private _lastPinCopy = "";
		private _copiedPins!: NotePin[];
		private _mouseXStart: number = 0;
		private _mouseYStart: number = 0;
		private _mouseXPrev: number = 0;
		private _mouseYPrev: number = 0;
		private _dragTime: number = 0;
		private _dragPitch: number = 0;
		private _dragVolume: number = 0;
		private _dragVisible: boolean = false;
		//private _precise: boolean = false;
		//private _precisionX: number = 0;
		private _dragChange: UndoableChange | null = null;
		// A note created by the current drag, previewed when the drag ends.
		private _dragNewNote: Note | null = null;
		private _cursor: PatternCursor = new PatternCursor();
		private _pattern: Pattern | null = null;
		private _playheadX: number = 0.0;
		private _octaveOffset: number = 0;
		private _renderedWidth: number = -1;
		private _renderedHeight: number = -1;
		private _renderedBeatWidth: number = -1;
		private _renderedPitchHeight: number = -1;
		private _renderedFifths: boolean = false;
		private _renderedDrums: boolean = false;
		private _renderedPartsPerBeat: number = -1;
		private _renderedPitchChannelCount: number = -1;
		private _renderedDrumChannelCount: number = -1;
		private _followPlayheadBar: number = -1;
		
		private _getDrumPitchCount(): number {
			return Config.drumCount;
		}
		
		constructor(private _doc: SongDocument, private _interactive: boolean = true, private _barOffset: number = 0) {
			this._svgNoteBackground = <SVGPatternElement> svgElement("pattern", {id: "patternEditorNoteBackground" + this._barOffset, x: "0", y: "0", width: "64", height: "156", patternUnits: "userSpaceOnUse"});
			this._svgDrumBackground = <SVGPatternElement> svgElement("pattern", {id: "patternEditorDrumBackground" + this._barOffset, x: "0", y: "0", width: "64", height: "40", patternUnits: "userSpaceOnUse"});
			this._svgBackground = <SVGRectElement> svgElement("rect", {x: "0", y: "0", width: "512", height: "481", "pointer-events": "none", fill: "url(#patternEditorNoteBackground" + this._barOffset + ")"});
			this._svgNoteContainer = <SVGSVGElement> svgElement("svg");
			this._svgPlayhead = <SVGRectElement> svgElement("rect", {id: "", x: "0", y: "0", width: "4", height: "481", fill: "white", "pointer-events": "none"});
			this._svgPreview = <SVGPathElement> svgElement("path", {fill: "none", stroke: "white", "stroke-width": "2", "pointer-events": "none"});
			this._svg = <SVGSVGElement> svgElement("svg", {style: "background-color: var(--color-000000); touch-action: none; position: absolute;", width: "100%", height: "100%", viewBox: "0 0 512 481", preserveAspectRatio: "none"}, [
				svgElement("defs", undefined, [
					this._svgNoteBackground,
					this._svgDrumBackground,
				]),
				this._svgBackground,
				this._svgSelection,
				this._svgNoteContainer,
				this._svgPreview,
				this._svgPlayhead,
			]);
			this.container = html.div({style: "height: 100%; overflow:hidden; position: relative; flex-grow: 1;"}, [this._svg]);
			for (let i: number = 0; i < 12; i++) {
				const y: number = (12 - i) % 12;
				const rectangle: SVGRectElement = <SVGRectElement> svgElement("rect");
				rectangle.setAttribute("x", "1");
				rectangle.setAttribute("y", "" + (y * this._defaultPitchHeight + 1));
				rectangle.setAttribute("height", "" + (this._defaultPitchHeight - 2));
				rectangle.setAttribute("fill", (i == 0) ? "#886644" : "#444444");
				this._svgNoteBackground.appendChild(rectangle);
				this._backgroundPitchRows[i] = rectangle;
			}

			this._backgroundDrumRow.setAttribute("x", "1");
			this._backgroundDrumRow.setAttribute("y", "1");
			this._backgroundDrumRow.setAttribute("height", "" + (this._defaultDrumHeight - 2));
			this._backgroundDrumRow.setAttribute("fill", "#444444");
			this._svgDrumBackground.appendChild(this._backgroundDrumRow);
			
			
			this._documentChanged();
			this._updateCursorStatus();
			this._updatePreview();
			if (this._interactive) {
				this._lifecycle.frame(this._animatePlayhead);
				this._lifecycle.listen(this._svg, "mousedown", this._whenMousePressed);
				this._lifecycle.listen(document, "mousemove", this._whenMouseMoved);
				this._lifecycle.listen(document, "mouseup", this._whenCursorReleased);
				this._lifecycle.listen(this._svg, "mouseover", this._whenMouseOver);
				this._lifecycle.listen(this._svg, "mouseout", this._whenMouseOut);
				
				this._lifecycle.listen(this._svg, "touchstart", this._whenTouchPressed);
				this._lifecycle.listen(this._svg, "touchmove", this._whenTouchMoved);
				this._lifecycle.listen(this._svg, "touchend", this._whenCursorReleased);
				this._lifecycle.listen(this._svg, "touchcancel", this._cancelDrag);
				// Capture phase on window: while a gesture is held, Escape belongs to it alone.
				this._lifecycle.listen(window, "keydown", this._whenKeyDuringDrag, {capture: true});
			} else {
				this._svgPlayhead.setAttribute("visibility", "hidden");
				this._svg.appendChild(svgElement("rect", {x: 0, y: 0, width: 10000, height: 10000, fill: "#000000", style: "opacity: 0.5;", "pointer-events": "none"}));
			}
			
			this.resetCopiedPins();
		}
		
		public render(): void {
			this._documentChanged();
		}
		
		private get _minDivision(): number { return 24/this._doc.song.rhythm; }
        private _snap(time:number):number { return Math.round(time/this._minDivision)*this._minDivision; }
        private _freehandLength = false;
        public movePlayheadToMouse(): boolean {
            if (!this._mouseOver) return false;
            this._doc.synth.playhead = this._doc.bar + Math.max(0, Math.min(1, this._mouseX / this._editorWidth));
            return true;
        }
		private _getMaxDivision(): number {
			if (this._doc.song.rhythm % 3 == 0) {
				// Beat is divisible by 3.
				return this._doc.song.partsPerBeat / 3;
			} else if (this._doc.song.rhythm % 2 == 0) {
				// Beat is divisible by 2.
				return this._doc.song.partsPerBeat / 2;
			}
			return this._doc.song.partsPerBeat;
		}
		
		private _canEdit(): boolean {
			if (!this._interactive) return false;
			const barIndex: number = this._doc.bar + this._barOffset;
			return barIndex >= 0 && barIndex < this._doc.song.barCount;
		}

		private _updateCursorStatus(): void {
            const shape = pinClipboard.read();
            const text = JSON.stringify(shape);
            if (shape && text !== this._lastPinCopy && shape.drums === this._doc.song.getChannelIsDrum(this._doc.channel)) {
                this._copiedPins = shape.pins;
                this._copiedPinChannels[this._doc.channel] = shape.pins;
                this._lastPinCopy = text;
            }
			if (!this._canEdit()) return;

			this._cursor = new PatternCursor();

			if (this._mouseX < 0 || this._mouseX > this._editorWidth || this._mouseY < 0 || this._mouseY > this._editorHeight) return;

			this._cursor.exactPart = this._mouseX / this._partWidth;
			this._cursor.part = Math.floor(Math.max(0, Math.min(this._doc.song.beatsPerBar * 24 - this._minDivision, this._mouseX / this._partWidth))/this._minDivision)*this._minDivision;

			const notes: Note[] = this._pattern == null ? [] : this._pattern.notes;
			for (const note of notes) {
				if (note.end <= this._cursor.part) {
					this._cursor.prevNote = note;
					this._cursor.curIndex++;
				} else if (note.start <= this._cursor.part && note.end > this._cursor.part) {
					this._cursor.curNote = note;
				} else if (note.start > this._cursor.part) {
					this._cursor.nextNote = note;
					break;
				}
			}
			
            let mousePitch: number = this._findMousePitch(this._mouseY);
			
			if (this._cursor.curNote != null) {
				this._cursor.start = this._cursor.curNote.start;
				this._cursor.end   = this._cursor.curNote.end;
				this._cursor.pins  = this._cursor.curNote.pins;
				
				let interval: number = 0;
				let error: number = 0;
				let prevPin: NotePin;
				let nextPin: NotePin = this._cursor.curNote.pins[0];
				for (let j: number = 1; j < this._cursor.curNote.pins.length; j++) {
					prevPin = nextPin;
					nextPin = this._cursor.curNote.pins[j];
					const leftSide:    number = this._partWidth * (this._cursor.curNote.start + prevPin.time);
					const rightSide:   number = this._partWidth * (this._cursor.curNote.start + nextPin.time);
					if (this._mouseX > rightSide) continue;
					if (this._mouseX < leftSide) throw new Error();
					const intervalRatio: number = (this._mouseX - leftSide) / (rightSide - leftSide);
					const arc: number = Math.sqrt(1.0 / Math.sqrt(4.0) - Math.pow(intervalRatio - 0.5, 2.0)) - 0.5;
					const bendHeight: number = Math.abs(nextPin.interval - prevPin.interval);
					interval = prevPin.interval * (1.0 - intervalRatio) + nextPin.interval * intervalRatio;
					error = arc * bendHeight + 0.95;
					break;
				}
				
				let minInterval: number = Number.MAX_VALUE;
				let maxInterval: number = -Number.MAX_VALUE;
				let bestDistance: number = Number.MAX_VALUE;
				for (const pin of this._cursor.curNote.pins) {
					if (minInterval > pin.interval) minInterval = pin.interval;
					if (maxInterval < pin.interval) maxInterval = pin.interval;
					const pinDistance: number = Math.abs(this._cursor.curNote.start + pin.time - this._mouseX / this._partWidth);
					if (bestDistance > pinDistance) {
						bestDistance = pinDistance;
						this._cursor.nearPinIndex = this._cursor.curNote.pins.indexOf(pin);
					}
				}
				
				mousePitch -= interval;
				const drumMax: number = this._getDrumPitchCount() - 1;
				this._cursor.pitch = this._snapToPitch(mousePitch, -minInterval, (this._doc.song.getChannelIsDrum(this._doc.channel) ? drumMax : Config.maxPitch) - maxInterval);
				
				// Snap to nearby existing note if present.
				if (!this._doc.song.getChannelIsDrum(this._doc.channel)) {
					let nearest: number = error;
					for (let i: number = 0; i < this._cursor.curNote.pitches.length; i++) {
						const distance: number = Math.abs(this._cursor.curNote.pitches[i] - mousePitch + 0.5);
						if (distance > nearest) continue;
						nearest = distance;
						this._cursor.pitch = this._cursor.curNote.pitches[i];
					}
				}
				
				for (let i: number = 0; i < this._cursor.curNote.pitches.length; i++) {
					if (this._cursor.curNote.pitches[i] == this._cursor.pitch) {
						this._cursor.pitchIndex = i;
						break;
					}
				}
			} else {
				this._cursor.pitch = this._snapToPitch(mousePitch, 0, Config.maxPitch);
				const defaultLength: number = Math.max(this._minDivision,this._snap(this._copiedPins[this._copiedPins.length-1].time));
				const fullBeats: number = Math.floor(this._cursor.part / this._doc.song.partsPerBeat);
				const maxDivision: number = this._getMaxDivision();
				const modMouse: number = this._cursor.part % this._doc.song.partsPerBeat;
				if (defaultLength <= this._minDivision) {
					this._cursor.start = this._cursor.part;
				} else if (defaultLength > this._doc.song.partsPerBeat) {
					this._cursor.start = fullBeats * this._doc.song.partsPerBeat;
				} else if (defaultLength == this._doc.song.partsPerBeat) {
					this._cursor.start = fullBeats * this._doc.song.partsPerBeat;
					if (maxDivision < this._doc.song.partsPerBeat && modMouse > maxDivision) {
						this._cursor.start += Math.floor(modMouse / maxDivision) * maxDivision;
					}
				} else {
					this._cursor.start = fullBeats * this._doc.song.partsPerBeat;
					let division = this._doc.song.partsPerBeat % defaultLength == 0 ? defaultLength : Math.min(defaultLength, maxDivision);
					while (division < maxDivision && this._doc.song.partsPerBeat % division != 0) {
						division++;
					}
					this._cursor.start += Math.floor(modMouse / division) * division;
				}
				this._cursor.start = Math.floor(this._cursor.start/this._minDivision)*this._minDivision;
                this._cursor.end = this._cursor.start + defaultLength;
				let forceStart: number = 0;
				let forceEnd: number = this._doc.song.beatsPerBar * this._doc.song.partsPerBeat;
				if (this._cursor.prevNote != null) {
					forceStart = this._cursor.prevNote.end;
				}
				if (this._cursor.nextNote != null) {
					forceEnd   = this._cursor.nextNote.start;
				}
				if (this._cursor.start < forceStart) {
					this._cursor.start = forceStart;
					this._cursor.end = this._cursor.start + defaultLength;
					if (this._cursor.end > forceEnd) {
						this._cursor.end = forceEnd;
					}
				} else if (this._cursor.end > forceEnd) {
					this._cursor.end = forceEnd;
					this._cursor.start = this._cursor.end - defaultLength;
					if (this._cursor.start < forceStart) {
						this._cursor.start = forceStart;
					}
				}
				
				if (this._cursor.end - this._cursor.start == this._copiedPins[this._copiedPins.length-1].time) {
					this._cursor.pins = this._copiedPins;
				} else {
					this._cursor.pins = [];
					for (const oldPin of this._copiedPins) {
						if (oldPin.time <= this._cursor.end - this._cursor.start) {
							this._cursor.pins.push(makeNotePin(0, oldPin.time, oldPin.volume));
							if (oldPin.time == this._cursor.end - this._cursor.start) break;
						} else {
							this._cursor.pins.push(makeNotePin(0, this._cursor.end - this._cursor.start, oldPin.volume));
							break;
						}
					}
                    const duration=this._cursor.end-this._cursor.start;
                    if(this._cursor.pins[this._cursor.pins.length-1].time<duration) {
                        this._cursor.pins.push(makeNotePin(0,duration,this._copiedPins[this._copiedPins.length-1].volume));
                    }
				}
			}
			
			this._cursor.valid = true;
		}
		
		// If the edited bar uses pattern 0, assign it a fresh pattern as part of the given change.
		private _ensurePatternExists(sequence: ChangeSequence): Pattern | null {
			if (!this._canEdit()) return null;
			const barIndex: number = this._doc.bar + this._barOffset;
			const existing: Pattern | null = this._doc.song.getPattern(this._doc.channel, barIndex);
			if (existing != null) return existing;
			sequence.append(new ChangeEnsurePatternExists(this._doc, this._doc.channel, barIndex));
			const pattern: Pattern | null = this._doc.song.getPattern(this._doc.channel, barIndex);
			this._pattern = pattern;
			return pattern;
		}

		private _previewNotes(pitches: ReadonlyArray<number>, start: number, end: number, instrument=this._doc.getCurrentInstrument()): void {
			if (!this._doc.enableNotePreview || this._doc.synth.playing) return;
			const durationParts: number = Math.min(this._doc.song.partsPerBeat, end - start);
			this._doc.synth.previewAddedNotes(this._doc.channel, Array.from(pitches), instrument, durationParts);
		}

		private _stopNotePreview(): void {
			if (!this._doc.enableNotePreview || this._doc.synth.playing) return;
			this._doc.synth.stopNotePreview();
		}

		private _findMousePitch(pixelY: number): number {
			return Math.max(0, Math.min(this._pitchCount - 1, this._pitchCount - (pixelY / this._pitchHeight))) + this._octaveOffset;
		}
		
		private _snapToPitch(guess: number, min: number, max: number): number {
			if (guess < min) guess = min;
			if (guess > max) guess = max;
			const scale: ReadonlyArray<boolean> = Config.scaleFlags[this._doc.song.scale];
			if (this._doc.notesOutsideScale || scale[Math.floor(guess) % 12] || this._doc.song.getChannelIsDrum(this._doc.channel)) {
				return Math.floor(guess);
			} else {
				let topPitch: number = Math.floor(guess) + 1;
				let bottomPitch: number = Math.floor(guess) - 1;
				while (!scale[topPitch % 12]) {
					topPitch++;
				}
				while (!scale[(bottomPitch) % 12]) {
					bottomPitch--;
				}
				if (topPitch > max) {
					if (bottomPitch < min) {
						return min;
					} else {
						return bottomPitch;
					}
				} else if (bottomPitch < min) {
					return topPitch;
				}
				let topRange: number = topPitch;
				let bottomRange: number = bottomPitch + 1;
				if (topPitch % 12 == 0 || topPitch % 12 == 7) {
					topRange -= 0.5;
				}
				if (bottomPitch % 12 == 0 || bottomPitch % 12 == 7) {
					bottomRange += 0.5;
				}
				return guess - bottomRange > topRange - guess ? topPitch : bottomPitch;
			}
		}
		
		private _copyPins(note: Note): void {
            if(this._doc.song.instrumentMode===4){this._doc.noteInstrumentMemory[this._doc.channel]=note.instrument ?? 0;this._doc.viewedInstrument[this._doc.channel]=note.instrument ?? 0;this._doc.notifier.changed();}
			this._copiedPins = [];
			for (const oldPin of note.pins) {
				this._copiedPins.push(makeNotePin(0, oldPin.time, oldPin.volume));
			}
			for (let i: number = 1; i < this._copiedPins.length - 1; ) {
				if (this._copiedPins[i-1].volume == this._copiedPins[i].volume && 
				    this._copiedPins[i].volume == this._copiedPins[i+1].volume)
				{
					this._copiedPins.splice(i, 1);
				} else {
					i++;
				}
			}
			this._copiedPinChannels[this._doc.channel] = this._copiedPins;
            const shape = {pins: this._copiedPins, drums: this._doc.song.getChannelIsDrum(this._doc.channel), partsPerBeat: this._doc.song.partsPerBeat};
            pinClipboard.write(shape);
            this._lastPinCopy = JSON.stringify(shape);
		}
		
		public resetCopiedPins = (): void => {
			const maxDivision: number = this._getMaxDivision();
			this._copiedPinChannels.length = this._doc.song.getChannelCount();
			for (let i: number = 0; i < this._doc.song.pitchChannelCount; i++) {
				this._copiedPinChannels[i] = [makeNotePin(0, 0, 15), makeNotePin(0, maxDivision, 15)];
			}
			for (let i: number = this._doc.song.pitchChannelCount; i < this._doc.song.getChannelCount(); i++) {
				this._copiedPinChannels[i] = [makeNotePin(0, 0, 15), makeNotePin(0, maxDivision, 0)];
			}
		}
		
		private _animatePlayhead = (timestamp: number): void => {
			const playhead: number = this._doc.synth.playhead;
			const playheadBar: number = Math.floor(playhead);
			const playheadInBar: boolean = (this._pattern != null && this._doc.song.getPattern(this._doc.channel, playheadBar) == this._pattern) || playheadBar == this._doc.bar + this._barOffset;
			if (!this._doc.synth.playing || !playheadInBar) {
				this._svgPlayhead.setAttribute("visibility", "hidden");
			} else {
				this._svgPlayhead.setAttribute("visibility", "visible");
				const modPlayhead: number = playhead - playheadBar;
				if (Math.abs(modPlayhead - this._playheadX) > 0.1) {
					this._playheadX = modPlayhead;
				} else {
					this._playheadX += (modPlayhead - this._playheadX) * 0.2;
				}
				this._svgPlayhead.setAttribute("x", "" + prettyNumber(this._playheadX * this._editorWidth - 2));
			}
			
			if (this._interactive && this._barOffset == 0 && this._doc.synth.playing && this._doc.autoFollow && this._followPlayheadBar != playheadBar) {
				new ChangeChannelBar(this._doc, this._doc.channel, playheadBar);
				this._doc.notifier.notifyWatchers();
			}
			this._followPlayheadBar = playheadBar;
			this._lifecycle.frame(this._animatePlayhead);
		}
		
		private _whenMouseOver = (event: MouseEvent): void => {
			if (this._mouseOver) return;
			this._mouseOver = true;
			this._usingTouch = false;
		}
		
		private _whenMouseOut = (event: MouseEvent): void => {
			if (!this._mouseOver) return;
			this._mouseOver = false;
		}
		
		private _whenMousePressed = (event: MouseEvent): void => {
			event.preventDefault();
			if (!this._canEdit()) return;
			const boundingRect: ClientRect = this._svg.getBoundingClientRect();
    		this._mouseX = ((event.clientX || event.pageX) - boundingRect.left) * this._editorWidth / (boundingRect.right - boundingRect.left);
		    this._mouseY = ((event.clientY || event.pageY) - boundingRect.top) * this._editorHeight / (boundingRect.bottom - boundingRect.top);
		    if (isNaN(this._mouseX)) this._mouseX = 0;
		    if (isNaN(this._mouseY)) this._mouseY = 0;
			this._usingTouch = false;
			this._clearHold();
			this._whenCursorPressed(event.shiftKey);
		}
		
		private _whenTouchPressed = (event: TouchEvent): void => {
			event.preventDefault();
			if (!this._canEdit()) return;
			this._freehandLength = false;
			const boundingRect: ClientRect = this._svg.getBoundingClientRect();
			this._mouseX = (event.touches[0].clientX - boundingRect.left) * this._editorWidth / (boundingRect.right - boundingRect.left);
			this._mouseY = (event.touches[0].clientY - boundingRect.top) * this._editorHeight / (boundingRect.bottom - boundingRect.top);
		    if (isNaN(this._mouseX)) this._mouseX = 0;
		    if (isNaN(this._mouseY)) this._mouseY = 0;
			this._usingTouch = true;
			this._clearHold();
			this._whenCursorPressed(false);
			// A finger held still selects like Shift (BeepBox's hold time).
			this._holdTimer = window.setTimeout(this._whenHeldStill, 800);
		}

		private _clearHold(): void { window.clearTimeout(this._holdTimer); }

		private _whenHeldStill = (): void => {
			if (!this._mouseDown || this._mouseDragging || !this._cursor.valid || !this._canEdit()) return;
			if (this._selectionGesture !== null && this._selectionGesture !== "move") return;
			this._selectionGesture = "shift";
			this._pressShiftSelection();
			this._updatePreview();
			this._doc.notifier.notifyWatchers();
		}

		private _setNoteSelection(selection: NoteInterval | null): void {
			const next = selection && selection.start < selection.end ? selection : null;
			this._doc.noteSelection = next;
			this._doc.notifier.changed();
			this._updateSelectionRect();
		}

		private _updateSelectionRect(): void {
			const selection = this._interactive && this._canEdit() ? activeNoteSelection(this._doc) : null;
			this._svgSelection.setAttribute("visibility", selection ? "visible" : "hidden");
			if (!selection) return;
			this._svgSelection.setAttribute("x", "" + prettyNumber(this._partWidth * selection.start));
			this._svgSelection.setAttribute("width", "" + prettyNumber(this._partWidth * (selection.end - selection.start)));
			this._svgSelection.setAttribute("height", "" + this._editorHeight);
		}

		private _cursorInSelection(): boolean {
			const selection = activeNoteSelection(this._doc);
			return this._cursor.valid && selection !== null && selection.start <= this._cursor.exactPart && this._cursor.exactPart <= selection.end;
		}

		// The edge handles are grabbed where the pointer is not on a note's pitch.
		private _selectionEdgeAtCursor(): "start" | "end" | null {
			const selection = activeNoteSelection(this._doc), part = this._cursor.exactPart;
			if (!this._cursor.valid || selection === null || this._cursor.pitchIndex !== -1) return null;
			if (selection.start - 3 <= part && part <= selection.start + 1.25) return "start";
			if (selection.end - 1.25 <= part && part <= selection.end + 3) return "end";
			return null;
		}

		private _beatAtCursor(): NoteInterval {
			const start = Math.max(0, Math.min(this._doc.song.beatsPerBar - 1, Math.floor(this._cursor.exactPart / 24))) * 24;
			return {start, end: start + 24};
		}

		// Shift press: select the note or beat under the pointer; again (or beside the selection) clears it.
		private _pressShiftSelection(): void {
			if ((activeNoteSelection(this._doc) && this._cursor.pitchIndex === -1) || this._cursorInSelection()) this._setNoteSelection(null);
			else if (this._cursor.curNote) this._setNoteSelection({start: this._cursor.curNote.start, end: this._cursor.curNote.end});
			else this._setNoteSelection(this._beatAtCursor());
		}

		private _dragSelection(sequence: ChangeSequence): void {
			const length = this._doc.song.beatsPerBar * 24;
			const pointer = Math.max(0, Math.min(length, this._mouseX / this._partWidth));
			this._doc.noteSelection = this._selectionBeforeDrag;
			const before = activeNoteSelection(this._doc);
			if (this._selectionGesture === "shift") {
				// Start from the beat (within the note) that was pressed and reach out to the pointer.
				const current = Math.floor(pointer / this._minDivision) * this._minDivision;
				let {start, end} = this._beatAtCursor();
				if (this._cursor.curNote) {
					start = Math.max(start, this._cursor.curNote.start);
					end = Math.min(end, this._cursor.curNote.end);
				}
				const edges = (this._pattern?.notes ?? []).flatMap(n => [n.start, n.end]);
				for (let beat = 0; beat <= this._doc.song.beatsPerBar; beat++) edges.push(beat * 24);
				if (current < start) start = Math.max(0, ...edges.filter(part => part <= current));
				if (current > end) end = Math.min(length, ...edges.filter(part => part > current));
				this._setNoteSelection({start, end});
			} else if (before && (this._selectionGesture === "start" || this._selectionGesture === "end")) {
				// An edge dragged past the other one swaps them.
				const moved = Math.max(0, Math.min(length, this._snap(pointer)));
				const fixed = this._selectionGesture === "start" ? before.end : before.start;
				this._setNoteSelection({start: Math.min(moved, fixed), end: Math.max(moved, fixed)});
			} else if (before && this._pattern) {
				const isDrum = this._doc.song.getChannelIsDrum(this._doc.channel);
				const inScale = Config.scaleFlags[this._doc.song.scale].filter(Boolean).length;
				const rowsPerStep = isDrum || this._doc.notesOutsideScale ? 1 : 12 / inScale;
				const parts = Math.round((this._mouseX - this._mouseXStart) / (this._partWidth * this._minDivision)) * this._minDivision;
				const steps = Math.round((this._mouseYStart - this._mouseY) / (this._pitchHeight * rowsPerStep));
				const result = moveInterval(this._pattern.notes, before, parts, length, steps === 0 ? undefined : note => {
					for (let i = 0; i < Math.abs(steps); i++) new ChangeTransposeNote(this._doc, note, steps > 0, false, this._doc.channel);
				});
				sequence.append(new ChangePatternNotes(this._doc, this._pattern, result.notes));
				this._setNoteSelection(result.selection);
			}
		}
		
		// The remembered note shape from before the gesture, which dragging overwrites.
		private _pinsBeforeDrag!: {channel: number; pins: NotePin[]; shape: ReturnType<typeof pinClipboard.read>};
		// Per-note mode: the instrument chosen before a press, restored when the click deletes the note.
		private _instrumentBeforePress: {channel: number; viewed: number | undefined; memory: number | undefined} | null = null;
		private _restoreInstrumentBeforePress(): void {
			const saved = this._instrumentBeforePress;
			if (saved == null || this._doc.song.instrumentMode !== 4) return;
			this._doc.viewedInstrument[saved.channel] = saved.viewed as number;
			this._doc.noteInstrumentMemory[saved.channel] = saved.memory;
			this._doc.notifier.changed();
		}
		
		private _whenKeyDuringDrag = (event: KeyboardEvent): void => {
			if (!this._mouseDown || event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			this._cancelDrag();
		}
		
		/** Escape or an interrupted touch: take back the pending edit, record nothing, and ignore the rest of the gesture. */
		private _cancelDrag = (): void => {
			if (!this._mouseDown) return;
			this._mouseDown = false;
			this._mouseDragging = false;
			// If history moved under the gesture, the pending change no longer applies to this song.
			if (this._dragChange != null && this._doc.lastChangeWas(this._dragChange)) {
				this._dragChange.undo();
				this._doc.forgetLastChange();
			}
			this._dragChange = null;
			this._dragNewNote = null;
			this._clearHold();
			this._selectionGesture = null;
			this._setNoteSelection(this._selectionBeforeDrag);
			this._stopNotePreview();
			const before = this._pinsBeforeDrag;
			const shape = before.shape ?? {pins: before.pins, drums: this._doc.song.getChannelIsDrum(before.channel), partsPerBeat: 24};
			this._copiedPins = this._copiedPinChannels[before.channel] = before.pins;
			pinClipboard.write(shape);
			this._lastPinCopy = JSON.stringify(shape);
			this._doc.notifier.notifyWatchers();
			this._documentChanged();
			this._updateCursorStatus();
			this._updatePreview();
		}
		
		private _whenCursorPressed(shift: boolean): void {
			this._mouseDown = true;
			this._mouseXStart = this._mouseX;
			this._mouseYStart = this._mouseY;
			this._mouseXPrev = this._mouseX;
			this._mouseYPrev = this._mouseY;
			this._updateCursorStatus();
			this._pinsBeforeDrag = {channel: this._doc.channel, pins: this._copiedPins, shape: pinClipboard.read()};
			this._selectionBeforeDrag = this._doc.noteSelection;
			this._selectionGesture = this._selectionEdgeAtCursor() ?? (shift && this._cursor.valid ? "shift" : this._cursorInSelection() ? "move" : null);
			if (this._selectionGesture === "shift") this._pressShiftSelection();
            this._instrumentBeforePress = {channel: this._doc.channel, viewed: this._doc.viewedInstrument[this._doc.channel], memory: this._doc.noteInstrumentMemory[this._doc.channel]};
            if(this._cursor.curNote && this._selectionGesture === null)this._copyPins(this._cursor.curNote);
            this._updatePreview();
            this._dragChange = new ChangeSequence();
			this._dragNewNote = null;
			this._doc.setProspectiveChange(this._dragChange);
			if (this._doc.enableNotePreview && !this._doc.synth.playing) this._doc.synth.maintainLiveInput();
		}
		
		private _whenMouseMoved = (event: MouseEvent): void => {
            this._freehandLength = event.ctrlKey || event.metaKey;
			const boundingRect: ClientRect = this._svg.getBoundingClientRect();
    		this._mouseX = ((event.clientX || event.pageX) - boundingRect.left) * this._editorWidth / (boundingRect.right - boundingRect.left);
		    this._mouseY = ((event.clientY || event.pageY) - boundingRect.top) * this._editorHeight / (boundingRect.bottom - boundingRect.top);
		    if (isNaN(this._mouseX)) this._mouseX = 0;
		    if (isNaN(this._mouseY)) this._mouseY = 0;
			this._usingTouch = false;
		    this._whenCursorMoved();
		}
		
		private _whenTouchMoved = (event: TouchEvent): void => {
			if (!this._mouseDown) return;
			event.preventDefault();
			const boundingRect: ClientRect = this._svg.getBoundingClientRect();
			this._mouseX = (event.touches[0].clientX - boundingRect.left) * this._editorWidth / (boundingRect.right - boundingRect.left);
			this._mouseY = (event.touches[0].clientY - boundingRect.top) * this._editorHeight / (boundingRect.bottom - boundingRect.top);
		    if (isNaN(this._mouseX)) this._mouseX = 0;
		    if (isNaN(this._mouseY)) this._mouseY = 0;
		    this._whenCursorMoved();
		}
		
		private _whenCursorMoved(): void {
			let start: number;
			let end: number;
			if (!this._canEdit()) return;
			
			// HACK: Undoable pattern changes rely on persistent instance
			// references. Loading song from hash via undo/redo breaks that,
			// so changes are no longer undoable and the cursor status may be
			// invalid. Abort further drag changes until the mouse is released.
			const continuousState: boolean = this._doc.lastChangeWas(this._dragChange);
			
			if (this._mouseDown && this._cursor.valid && continuousState) {
				if (!this._mouseDragging) {
					const dx: number = this._mouseX - this._mouseXStart;
					const dy: number = this._mouseY - this._mouseYStart;
					if (Math.sqrt(dx * dx + dy * dy) > 5) {
						this._mouseDragging = true;
						this._mouseHorizontal = Math.abs(dx) >= Math.abs(dy);
						this._clearHold();
						// Editing notes drops the note-time selection.
						if (this._selectionGesture === null) this._setNoteSelection(null);
					}
				}
				
				if (this._mouseDragging) {
					if (this._dragChange != null) {
						this._dragChange.undo();
					}
					
					// Ctrl/Cmd while drawing a new note horizontally: its length ignores the rhythm grid.
					const freehandNew = this._cursor.curNote == null && this._freehandLength && this._mouseHorizontal;
					const lengthStep = freehandNew ? 1 : this._minDivision;
					const currentPart: number = Math.floor(this._mouseX / this._partWidth / lengthStep)*lengthStep;
					const sequence: ChangeSequence = new ChangeSequence();
					this._dragChange = sequence;
					this._doc.setProspectiveChange(this._dragChange);
					
					this._dragNewNote = null;
					if (this._selectionGesture !== null) {
						this._dragSelection(sequence);
					} else if (this._cursor.curNote == null) {
						const pattern: Pattern | null = this._ensurePatternExists(sequence);
						if (pattern == null) {
							this._mouseXPrev = this._mouseX;
							this._mouseYPrev = this._mouseY;
							return;
						}
						let backwards: boolean;
						let directLength: number;
						if (currentPart < this._cursor.start) {
							backwards = true;
							directLength = this._cursor.start - currentPart;
						} else {
							backwards = false;
							directLength = currentPart - this._cursor.start + lengthStep;
						}

                        const minDivision=this._minDivision;
                        let defaultLength=freehandNew ? directLength : minDivision;
                        if(!freehandNew) for(let i=minDivision;i<=this._doc.song.beatsPerBar*24;i+=minDivision) {
                            if(minDivision===1) {
                                if(i>=5 && (i<=12 ? i%3!==0 && i%4!==0 : i<=36 ? i%6!==0 && i%8!==0 : i%24!==0))continue;
                            } else if(i>=5*minDivision && i%24!==0 && i!==18 && i!==36 && i!==32)continue;
                            if(i===directLength) {defaultLength=i;break;}
                            if(i<directLength)defaultLength=i;
                            if(i>directLength) {if(defaultLength<directLength-minDivision)defaultLength=i;break;}
                        }

						/*
						if (defaultLength < directLength) {
							// See if I can find a better match by snapping to an existing note...
							// E.G. in another channel
						}
						*/
						
						if (backwards) {
							end = this._cursor.start;
							start = end - defaultLength;
						} else {
							start = this._cursor.start;
							end = start + defaultLength;
						}
						const continuesLastPattern = start < 0;
                        if (start < 0) start = 0;
						if (end > this._doc.song.beatsPerBar * this._doc.song.partsPerBeat) end = this._doc.song.beatsPerBar * this._doc.song.partsPerBeat;
						
						sequence.append(new ChangeNoteTruncate(this._doc, pattern, start, end));
						let i: number;
						for (i = 0; i < pattern.notes.length; i++) {
							if (pattern.notes[i].start >= end) break;
						}
						const theNote: Note = makeNote(this._cursor.pitch, start, end, 15, false);
                        theNote.continuesLastPattern = continuesLastPattern || undefined;
                        if(this._doc.song.instrumentMode===4)theNote.instrument=Math.min(this._doc.noteInstrumentMemory[this._doc.channel] ?? this._doc.getCurrentInstrument(),this._doc.song.channels[this._doc.channel].instruments.length-1);
						sequence.append(new ChangeNoteAdded(this._doc, pattern, theNote, i));
						this._copyPins(theNote);
						this._dragNewNote = theNote;
						
						this._dragTime = backwards ? start : end;
						this._dragPitch = this._cursor.pitch;
						this._dragVolume = theNote.pins[backwards ? 0 : 1].volume;
						this._dragVisible = true;
					} else if (this._pattern == null) {
						// Editing an existing note requires its pattern (an empty bar has no notes to edit).
					} else if (this._mouseHorizontal) {
						const rawShift = (this._mouseX - this._mouseXStart) / this._partWidth;
                        const shift = this._freehandLength ? Math.round(rawShift) : this._snap(rawShift);
						
						const shiftedPin: NotePin = this._cursor.curNote.pins[this._cursor.nearPinIndex];
						let shiftedTime: number = this._cursor.curNote.start + shiftedPin.time + shift;
						const continuesLastPattern = shiftedTime < 0;
                        if (shiftedTime < 0) shiftedTime = 0;
						if (shiftedTime > this._doc.song.beatsPerBar * this._doc.song.partsPerBeat) shiftedTime = this._doc.song.beatsPerBar * this._doc.song.partsPerBeat;
						
						if (shiftedTime <= this._cursor.curNote.start && this._cursor.nearPinIndex == this._cursor.curNote.pins.length - 1 ||
						    shiftedTime >= this._cursor.curNote.end   && this._cursor.nearPinIndex == 0)
						{
							this._stopNotePreview();
							sequence.append(new ChangeNoteAdded(this._doc, this._pattern, this._cursor.curNote, this._cursor.curIndex, true));

							this._dragVisible = false;
						} else {
							start = Math.min(this._cursor.curNote.start, shiftedTime);
							end   = Math.max(this._cursor.curNote.end,   shiftedTime);
							
							this._dragTime = shiftedTime;
							this._dragPitch = this._cursor.curNote.pitches[this._cursor.pitchIndex == -1 ? 0 : this._cursor.pitchIndex] + this._cursor.curNote.pins[this._cursor.nearPinIndex].interval;
							this._dragVolume = this._cursor.curNote.pins[this._cursor.nearPinIndex].volume;
							this._dragVisible = true;
							
							sequence.append(new ChangeNoteTruncate(this._doc, this._pattern, start, end, this._cursor.curNote));
							sequence.append(new ChangePinTime(this._doc, this._cursor.curNote, this._cursor.nearPinIndex, shiftedTime, continuesLastPattern));
							this._copyPins(this._cursor.curNote);
						}
					} else if (this._cursor.pitchIndex == -1) {
						const bendPart: number = this._snap(Math.max(this._cursor.curNote.start, Math.min(this._cursor.curNote.end, this._mouseX / this._partWidth))) - this._cursor.curNote.start;
						
						let prevPin: NotePin;
						let nextPin: NotePin = this._cursor.curNote.pins[0];
						let bendVolume: number = 0;
						let bendInterval: number = 0;
						for (let i: number = 1; i < this._cursor.curNote.pins.length; i++) {
							prevPin = nextPin;
							nextPin = this._cursor.curNote.pins[i];
							if (bendPart > nextPin.time) continue;
							if (bendPart < prevPin.time) throw new Error();
							const volumeRatio: number = (bendPart - prevPin.time) / (nextPin.time - prevPin.time);
							const volumeDelta = (this._mouseYStart - this._mouseY) / 25.0;
							// Legacy bends round interpolation and mouse motion together, not separately.
							// Ctrl/Cmd: fine volume, one four-bit pin step per 5px instead of one coarse step per 25px.
							// The Options preference makes the fine step the default.
							bendVolume = this._freehandLength || this._doc.alwaysFineNoteVolume
								? Math.round(prevPin.volume * (1.0 - volumeRatio) + nextPin.volume * volumeRatio + volumeDelta * 5)
								: prevPin.volume % 5 === 0 && nextPin.volume % 5 === 0
								? Math.round((prevPin.volume / 5) * (1.0 - volumeRatio) + (nextPin.volume / 5) * volumeRatio + volumeDelta) * 5
								: snapPinVolume(prevPin.volume * (1.0 - volumeRatio) + nextPin.volume * volumeRatio, volumeDelta);
							if (bendVolume < 0) bendVolume = 0;
							if (bendVolume > 15) bendVolume = 15;
							// Triangle notes are on or off: any drag up turns the pin on, any drag down silences it.
							if (this._volumeOnOff(this._cursor.curNote)) {
								const steps = Math.round(volumeDelta * (this._freehandLength || this._doc.alwaysFineNoteVolume ? 5 : 1));
								bendVolume = steps > 0 ? 15 : steps < 0 ? 0 : (prevPin.volume * (1.0 - volumeRatio) + nextPin.volume * volumeRatio > 0 ? 15 : 0);
							}
							bendInterval = this._snapToPitch(prevPin.interval * (1.0 - volumeRatio) + nextPin.interval * volumeRatio + this._cursor.curNote.pitches[0], 0, Config.maxPitch) - this._cursor.curNote.pitches[0];
							break;
						}
						
						this._dragTime = this._cursor.curNote.start + bendPart;
						this._dragPitch = this._cursor.curNote.pitches[this._cursor.pitchIndex == -1 ? 0 : this._cursor.pitchIndex] + bendInterval;
						this._dragVolume = bendVolume;
						this._dragVisible = true;
						
						sequence.append(new ChangeVolumeBend(this._doc, this._cursor.curNote, bendPart, bendVolume, bendInterval));
						this._copyPins(this._cursor.curNote);
					} else {
						this._dragVolume = this._cursor.curNote.pins[this._cursor.nearPinIndex].volume;
						
						let bendStart: number;
						let bendEnd: number;
						if (this._mouseX >= this._mouseXStart) {
							bendStart = this._cursor.part;
							bendEnd   = currentPart + this._minDivision;
						} else {
							bendStart = this._cursor.part + this._minDivision;
							bendEnd   = currentPart;
						}
						if (bendEnd < 0) bendEnd = 0;
						if (bendEnd > this._doc.song.beatsPerBar * this._doc.song.partsPerBeat) bendEnd = this._doc.song.beatsPerBar * this._doc.song.partsPerBeat;
						if (bendEnd > this._cursor.curNote.end) {
							sequence.append(new ChangeNoteTruncate(this._doc, this._pattern, this._cursor.curNote.start, bendEnd, this._cursor.curNote));
						}
						if (bendEnd < this._cursor.curNote.start) {
							sequence.append(new ChangeNoteTruncate(this._doc, this._pattern, bendEnd, this._cursor.curNote.end, this._cursor.curNote));
						}
						
						let minPitch: number = Number.MAX_VALUE;
						let maxPitch: number = -Number.MAX_VALUE;
						for (const pitch of this._cursor.curNote.pitches) {
							if (minPitch > pitch) minPitch = pitch;
							if (maxPitch < pitch) maxPitch = pitch;
						}
						minPitch -= this._cursor.curNote.pitches[this._cursor.pitchIndex];
						maxPitch -= this._cursor.curNote.pitches[this._cursor.pitchIndex];
						const drumMax: number = this._getDrumPitchCount() - 1;
						const bendTo: number = this._snapToPitch(this._findMousePitch(this._mouseY), -minPitch, (this._doc.song.getChannelIsDrum(this._doc.channel) ? drumMax : Config.maxPitch) - maxPitch);
						sequence.append(new ChangePitchBend(this._doc, this._cursor.curNote, bendStart, bendEnd, bendTo, this._cursor.pitchIndex));
						this._copyPins(this._cursor.curNote);
						
						this._dragTime = bendEnd;
						this._dragPitch = bendTo;
						this._dragVisible = true;
					}
				}
				this._mouseXPrev = this._mouseX;
				this._mouseYPrev = this._mouseY;
			} else {
				this._updateCursorStatus();
				this._updatePreview();
			}
		}
		
		private _whenCursorReleased = (event: Event): void => {
			if (!this._mouseDown) return;
			this._clearHold();
            if (!this._cursor.valid || !this._canEdit()) {
				this._mouseDown = false;
				this._mouseDragging = false;
				return;
			}
			const continuousState: boolean = this._doc.lastChangeWas(this._dragChange);
			if (this._selectionGesture !== null) {
				// Only moving the contents edits the song; the selection itself stays out of history.
				if (continuousState && this._dragChange != null) {
					if (this._dragChange.isNoop()) this._doc.forgetLastChange();
					else this._doc.record(this._dragChange);
				}
				this._dragChange = null;
				this._selectionGesture = null;
			} else if (this._mouseDragging && continuousState) {
				if (this._dragChange != null) {
					this._doc.record(this._dragChange);
					this._dragChange = null;
					if (this._dragNewNote != null) {
						this._previewNotes(this._dragNewNote.pitches, this._dragNewNote.start, this._dragNewNote.end, this._dragNewNote.instrument);
					}
				}
			} else if (this._mouseDown && continuousState) {
				this._setNoteSelection(null);
				if (this._cursor.curNote == null) {
					const note: Note = makeNote(this._cursor.pitch, this._cursor.start, this._cursor.end, 15, false);
                    if(this._doc.song.instrumentMode===4)note.instrument=Math.min(this._doc.noteInstrumentMemory[this._doc.channel] ?? this._doc.getCurrentInstrument(),this._doc.song.channels[this._doc.channel].instruments.length-1);
					note.pins = [];
					for (const oldPin of this._cursor.pins) {
						note.pins.push(makeNotePin(0, oldPin.time, oldPin.volume));
					}
					const sequence: ChangeSequence = new ChangeSequence();
					const pattern: Pattern | null = this._ensurePatternExists(sequence);
					if (pattern != null) {
						sequence.append(new ChangeNoteAdded(this._doc, pattern, note, this._cursor.curIndex));
						this._doc.record(sequence);
						this._previewNotes(note.pitches, note.start, note.end, note.instrument);
					}
				} else if (this._pattern != null) {
					if (this._cursor.pitchIndex == -1) {
						const sequence: ChangeSequence = new ChangeSequence();
						if (this._cursor.curNote.pitches.length == 4) {
							sequence.append(new ChangePitchAdded(this._doc, this._cursor.curNote, this._cursor.curNote.pitches[0], 0, true));
						}
						sequence.append(new ChangePitchAdded(this._doc, this._cursor.curNote, this._cursor.pitch, this._cursor.curNote.pitches.length));
						this._doc.record(sequence);
						this._copyPins(this._cursor.curNote);
						this._previewNotes(this._cursor.curNote.pitches, this._cursor.curNote.start, this._cursor.curNote.end, this._cursor.curNote.instrument);
					} else {
						this._stopNotePreview();
						if (this._cursor.curNote.pitches.length == 1) {
							this._doc.record(new ChangeNoteAdded(this._doc, this._pattern, this._cursor.curNote, this._cursor.curIndex, true));
						} else {
							this._doc.record(new ChangePitchAdded(this._doc, this._cursor.curNote, this._cursor.pitch, this._cursor.curNote.pitches.indexOf(this._cursor.pitch), true));
						}
						this._restoreInstrumentBeforePress();
					}
				}
			}
			
			this._mouseDown = false;
			this._mouseDragging = false;
			this._updateCursorStatus();
			this._updatePreview();
		}
		
		private _updatePreview(): void {
			if (this._usingTouch) {
				if (!this._mouseDown || !this._cursor.valid  || !this._mouseDragging || !this._dragVisible || !this._canEdit() || this._selectionGesture !== null) {
					this._svgPreview.setAttribute("visibility", "hidden");
				} else {
					this._svgPreview.setAttribute("visibility", "visible");
					
					const x: number = this._partWidth * this._dragTime;
					const y: number = this._pitchToPixelHeight(this._dragPitch - this._octaveOffset);
					const radius: number = this._pitchHeight / 2;
					const width: number = 80;
					const height: number = 60;
					//this._drawNote(this._svgPreview, this._cursor.pitch, this._cursor.start, this._cursor.pins, this._pitchHeight / 2 + 1, true, this._octaveOffset);
					
					let pathString: string = "";
					
					pathString += "M " + prettyNumber(x) + " " + prettyNumber(y - radius * (this._dragVolume / 15.0)) + " ";
					pathString += "L " + prettyNumber(x) + " " + prettyNumber(y - radius * (this._dragVolume / 15.0) - height) + " ";
					pathString += "M " + prettyNumber(x) + " " + prettyNumber(y + radius * (this._dragVolume / 15.0)) + " ";
					pathString += "L " + prettyNumber(x) + " " + prettyNumber(y + radius * (this._dragVolume / 15.0) + height) + " ";
					pathString += "M " + prettyNumber(x) + " " + prettyNumber(y - radius * (this._dragVolume / 15.0)) + " ";
					pathString += "L " + prettyNumber(x + width) + " " + prettyNumber(y - radius * (this._dragVolume / 15.0)) + " ";
					pathString += "M " + prettyNumber(x) + " " + prettyNumber(y + radius * (this._dragVolume / 15.0)) + " ";
					pathString += "L " + prettyNumber(x + width) + " " + prettyNumber(y + radius * (this._dragVolume / 15.0)) + " ";
					pathString += "M " + prettyNumber(x) + " " + prettyNumber(y - radius * (this._dragVolume / 15.0)) + " ";
					pathString += "L " + prettyNumber(x - width) + " " + prettyNumber(y - radius * (this._dragVolume / 15.0)) + " ";
					pathString += "M " + prettyNumber(x) + " " + prettyNumber(y + radius * (this._dragVolume / 15.0)) + " ";
					pathString += "L " + prettyNumber(x - width) + " " + prettyNumber(y + radius * (this._dragVolume / 15.0)) + " ";
					
					this._svgPreview.setAttribute("d", pathString);
				}
			} else {
				if (!this._mouseOver || this._mouseDown || !this._cursor.valid || !this._canEdit()) {
					this._svgPreview.setAttribute("visibility", "hidden");
				} else {
					this._svgPreview.setAttribute("visibility", "visible");
					const selection = activeNoteSelection(this._doc), edge = this._selectionEdgeAtCursor();
					if (selection && (edge || this._cursorInSelection())) {
						// Outline the edge handle, or the whole selection when its contents can be dragged.
						const left = prettyNumber(edge ? this._partWidth * selection[edge] - 4 : this._partWidth * selection.start - 2);
						const right = prettyNumber(edge ? this._partWidth * selection[edge] + 4 : this._partWidth * selection.end + 2);
						this._svgPreview.setAttribute("d", `M ${left} 0 L ${left} ${this._editorHeight} L ${right} ${this._editorHeight} L ${right} 0 z`);
					} else {
						this._drawNote(this._svgPreview, this._cursor.pitch, this._cursor.start, this._cursor.pins, this._pitchHeight / 2 + 1, true, this._octaveOffset, this._volumeOnOff(this._cursor.curNote));
					}
				}
			}
		}
		
		private _documentChanged = (): void => {
			const bounds: ClientRect = this.container.getBoundingClientRect();
			const fallbackWidth: number = this._doc.showLetters ? (this._doc.showScrollBar ? 460 : 480) : (this._doc.showScrollBar ? 492 : 512);
			const fallbackHeight: number = 481;
			this._editorWidth = Math.max(1, Math.round(bounds.right - bounds.left) || fallbackWidth);
			this._editorHeight = Math.max(1, Math.round(bounds.bottom - bounds.top) || fallbackHeight);
			this._pattern = this._doc.getCurrentPattern(this._barOffset);
			this._partWidth = this._editorWidth / (this._doc.song.beatsPerBar * this._doc.song.partsPerBeat);
			this._pitchCount = this._doc.song.getChannelIsDrum(this._doc.channel) ? this._getDrumPitchCount() : this._doc.getVisiblePitchCount();
			this._pitchHeight = this._editorHeight / this._pitchCount;
			this._octaveOffset = this._doc.getBaseVisibleOctave(this._doc.channel) * 12;
			
			if (this._renderedPartsPerBeat != this._doc.song.rhythm || 
				this._renderedPitchChannelCount != this._doc.song.pitchChannelCount || 
				this._renderedDrumChannelCount != this._doc.song.drumChannelCount)
			{
				this._renderedPartsPerBeat = this._doc.song.rhythm;
				this._renderedPitchChannelCount = this._doc.song.pitchChannelCount;
				this._renderedDrumChannelCount = this._doc.song.drumChannelCount;
				this.resetCopiedPins();
			}
			
			this._copiedPins = this._copiedPinChannels[this._doc.channel];
			
			if (this._renderedWidth != this._editorWidth || this._renderedHeight != this._editorHeight) {
				this._renderedWidth = this._editorWidth;
				this._renderedHeight = this._editorHeight;
				this._svg.setAttribute("viewBox", "0 0 " + this._editorWidth + " " + this._editorHeight);
				this._svgBackground.setAttribute("width", "" + this._editorWidth);
				this._svgBackground.setAttribute("height", "" + this._editorHeight);
				this._svgPlayhead.setAttribute("height", "" + this._editorHeight);
			}
			
			const beatWidth = this._editorWidth / this._doc.song.beatsPerBar;
			if (this._renderedBeatWidth != beatWidth || this._renderedPitchHeight != this._pitchHeight) {
				this._renderedBeatWidth = beatWidth;
				this._renderedPitchHeight = this._pitchHeight;
				this._svgNoteBackground.setAttribute("width", "" + beatWidth);
				this._svgNoteBackground.setAttribute("height", "" + (this._pitchHeight * 12));
				this._svgDrumBackground.setAttribute("width", "" + beatWidth);
				this._svgDrumBackground.setAttribute("height", "" + this._pitchHeight);
				this._backgroundDrumRow.setAttribute("width", "" + (beatWidth - 2));
				this._backgroundDrumRow.setAttribute("height", "" + (this._pitchHeight - 2));
				for (let j: number = 0; j < 12; j++) {
					const rectangle: SVGRectElement = this._backgroundPitchRows[j];
					const y: number = (12 - j) % 12;
					rectangle.setAttribute("width", "" + (beatWidth - 2));
					rectangle.setAttribute("y", "" + (y * this._pitchHeight + 1));
					rectangle.setAttribute("height", "" + (this._pitchHeight - 2));
				}
			}
			
			if (!this._mouseDown) this._updateCursorStatus();
			this._updateSelectionRect();
			
			this._svgNoteContainer = <SVGSVGElement> makeEmptyReplacementElement(this._svgNoteContainer);

			
			this._updatePreview();
			
			if (this._renderedFifths != this._doc.showFifth) {
				this._renderedFifths = this._doc.showFifth;
				this._backgroundPitchRows[7].setAttribute("fill", this._doc.showFifth ? "#446688" : "#444444");
			}
			
			for (let j: number = 0; j < 12; j++) {
				this._backgroundPitchRows[j].style.visibility = Config.scaleFlags[this._doc.song.scale][j] ? "visible" : "hidden";
			}
			
			const isDrumChannel: boolean = this._doc.song.getChannelIsDrum(this._doc.channel);
			if (this._renderedDrums != isDrumChannel) {
				this._renderedDrums = isDrumChannel;
				this._svgBackground.setAttribute("fill", isDrumChannel ? "url(#patternEditorDrumBackground" + this._barOffset + ")" : "url(#patternEditorNoteBackground" + this._barOffset + ")");
			}
			
			if (this._doc.showChannels) {
				for (let channel: number = this._doc.song.getChannelCount() - 1; channel >= 0; channel--) {
					if (channel == this._doc.channel) continue;
					if (this._doc.song.getChannelIsDrum(channel) != this._doc.song.getChannelIsDrum(this._doc.channel)) continue;
					
						const ghostBar: number = this._doc.bar + this._barOffset;
						if (ghostBar < 0 || ghostBar >= this._doc.song.barCount) continue;
						const pattern2: Pattern | null = this._doc.song.getPattern(channel, ghostBar);
					if (pattern2 == null) continue;
					for (const note of pattern2.notes) {
						for (const pitch of note.pitches) {
							const notePath: SVGPathElement = <SVGPathElement> svgElement("path");
							notePath.setAttribute("fill", this._doc.song.getNoteColorDim(channel));
							notePath.setAttribute("pointer-events", "none");
                        if(this._doc.song.instrumentMode===4 && this._doc.highlightCurrentInstrumentNotes && note.instrument!==this._doc.getCurrentInstrument())notePath.setAttribute("opacity","0.4");
							this._drawNote(notePath, pitch, note.start, note.pins, this._pitchHeight * 0.19, false, this._doc.getBaseVisibleOctave(channel) * 12);
							this._svgNoteContainer.appendChild(notePath);
						}
					}
				}
			}
			
			if (this._pattern != null) {
				for (const note of this._pattern.notes) {
					for (let i: number = 0; i < note.pitches.length; i++) {
						const pitch: number = note.pitches[i];
						let notePath = <SVGPathElement> svgElement("path");
						notePath.setAttribute("fill", this._doc.song.getNoteColorDim(this._doc.channel));
						notePath.setAttribute("pointer-events", "none");
                        if(this._doc.song.instrumentMode===4 && this._doc.highlightCurrentInstrumentNotes && note.instrument!==this._doc.getCurrentInstrument())notePath.setAttribute("opacity","0.4");
						this._drawNote(notePath, pitch, note.start, note.pins, this._pitchHeight / 2 + 1, false, this._octaveOffset);
						this._svgNoteContainer.appendChild(notePath);
						notePath = <SVGPathElement> svgElement("path");
						notePath.setAttribute("fill", this._doc.song.getNoteColorBright(this._doc.channel));
						notePath.setAttribute("pointer-events", "none");
                        if(this._doc.song.instrumentMode===4 && this._doc.highlightCurrentInstrumentNotes && note.instrument!==this._doc.getCurrentInstrument())notePath.setAttribute("opacity","0.4");
						this._drawNote(notePath, pitch, note.start, note.pins, this._pitchHeight / 2 + 1, true, this._octaveOffset, this._volumeOnOff(note));
						this._svgNoteContainer.appendChild(notePath);
                        if (note.start===0 && note.continuesLastPattern) {
                            const h=Math.min(this._pitchHeight,20),x=this._partWidth*note.start+2,y=this._pitchToPixelHeight(pitch-this._octaveOffset);
                            const arrow=svgElement("path",{class:"cb-note-continuation",fill:"black","pointer-events":"none",d:`M ${x} ${y-.1*h} L ${x} ${y+.1*h} L ${x+4} ${y+.1*h} L ${x+4} ${y+.3*h} L ${x+12} ${y} L ${x+4} ${y-.3*h} L ${x+4} ${y-.1*h} Z`});
                            this._svgNoteContainer.appendChild(arrow);
                        }
						
						if (this._doc.song.instrumentMode !== 4 && note.pitches.length > 1 && !this._doc.song.getChannelIsDrum(this._doc.channel)) {
							const instrumentDevice = this._doc.song.channels[this._doc.channel].instruments[this._doc.getCurrentInstrument()].state.device;
							if (instrumentDevice === 2) {
								let oscillatorLabel = <SVGTextElement> svgElement("text");
								oscillatorLabel.setAttribute("x", "" + prettyNumber(this._partWidth * note.start + (note.start===0&&note.continuesLastPattern?14:2)));
								oscillatorLabel.setAttribute("y", "" + prettyNumber(this._pitchToPixelHeight(pitch - this._octaveOffset)));
								oscillatorLabel.setAttribute("width", "30");
								oscillatorLabel.setAttribute("fill", "black");
								oscillatorLabel.setAttribute("text-anchor", "start");
								oscillatorLabel.setAttribute("dominant-baseline", "central");
								oscillatorLabel.setAttribute("pointer-events", "none");
								oscillatorLabel.textContent = "" + (i + 1);
								this._svgNoteContainer.appendChild(oscillatorLabel);
							}
						}
					}
				}
				
			}
			if(this._pattern && this._doc.song.instrumentMode===4 && this._doc.song.channels[this._doc.channel].instruments.length>=2){
                const style=getComputedStyle(this.container), size=(key:string)=>parseFloat(style.getPropertyValue(key));
                for(const [index,note] of this._pattern.notes.entries()) {
                    const pitch=Math.max(...note.pitches), id=`note-instrument-clip-${this._barOffset}-${index}`;
                    const clip=svgElement("clipPath",{id,clipPathUnits:"userSpaceOnUse"});
                    const shape=svgElement("path") as SVGPathElement;
                    this._drawNote(shape,pitch,note.start,note.pins,this._pitchHeight/2+1,false,this._octaveOffset);
                    clip.appendChild(shape);this._svgNoteContainer.appendChild(clip);
                    const label=svgElement("text",{class:"cb-note-instrument","data-instrument":(note.instrument ?? 0)+1,
                        x:note.start*this._partWidth+size("--note-instrument-inset")+(note.start===0&&note.continuesLastPattern?14:0),
                        y:this._pitchToPixelHeight(pitch+note.pins[0].interval-this._octaveOffset),
                        "clip-path":`url(#${id})`,stroke:this._doc.song.getNoteColorBright(this._doc.channel),style:`font-size:${Math.max(size("--note-instrument-min-font"),Math.min(size("--note-instrument-max-font"),this._pitchHeight*size("--note-instrument-font-scale")))}px`});
                    label.textContent=String((note.instrument ?? 0)+1);this._svgNoteContainer.appendChild(label);
                }
            }
            this._svgBackground.style.visibility = "visible";
		}
		
		// Instruments a note plays on: its own in per-note mode, otherwise its pattern's (all of them when layered).
		private _volumeOnOff(note: Note | null | undefined): boolean {
			const song = this._doc.song, channel = song.channels[this._doc.channel], pattern = this._pattern;
			if (!channel || song.getChannelIsDrum(this._doc.channel)) return false;
			const indexes = song.instrumentMode === 4
				? [note?.instrument ?? this._doc.noteInstrumentMemory[this._doc.channel] ?? this._doc.getCurrentInstrument()]
				: pattern == null ? [this._doc.getCurrentInstrument()] : song.layeredInstruments ? pattern.instruments : [pattern.instrument];
			return indexes.length > 0 && indexes.every(i => { const ins = channel.instruments[Math.min(i, channel.instruments.length - 1)]; return !!ins && volumeIsOnOff(ins); });
		}

		// onOff: draw any audible pin at full height, since the triangle has no volume levels.
		private _drawNote(svgElement: SVGPathElement, pitch: number, start: number, pins: NotePin[], radius: number, showVolume: boolean, offset: number, onOff: boolean = false): void {
			if (showVolume && onOff) pins = pins.map(p => ({...p, volume: p.volume > 0 ? 15 : 0}));
			let nextPin: NotePin = pins[0];
			let pathString: string = "M " + prettyNumber(this._partWidth * (start + nextPin.time) + 1) + " " + prettyNumber(this._pitchToPixelHeight(pitch - offset) + radius * (showVolume ? nextPin.volume / 15.0 : 1.0)) + " ";
			for (let i: number = 1; i < pins.length; i++) {
				let prevPin: NotePin = nextPin;
				nextPin = pins[i];
				let prevSide: number = this._partWidth * (start + prevPin.time) + (i == 1 ? 1 : 0);
				let nextSide: number = this._partWidth * (start + nextPin.time) - (i == pins.length - 1 ? 1 : 0);
				let prevHeight: number = this._pitchToPixelHeight(pitch + prevPin.interval - offset);
				let nextHeight: number = this._pitchToPixelHeight(pitch + nextPin.interval - offset);
				let prevVolume: number = showVolume ? prevPin.volume / 15.0 : 1.0;
				let nextVolume: number = showVolume ? nextPin.volume / 15.0 : 1.0;
				pathString += "L " + prettyNumber(prevSide) + " " + prettyNumber(prevHeight - radius * prevVolume) + " ";
				if (prevPin.interval > nextPin.interval) pathString += "L " + prettyNumber(prevSide + 1) + " " + prettyNumber(prevHeight - radius * prevVolume) + " ";
				if (prevPin.interval < nextPin.interval) pathString += "L " + prettyNumber(nextSide - 1) + " " + prettyNumber(nextHeight - radius * nextVolume) + " ";
				pathString += "L " + prettyNumber(nextSide) + " " + prettyNumber(nextHeight - radius * nextVolume) + " ";
			}
			for (let i: number = pins.length - 2; i >= 0; i--) {
				let prevPin: NotePin = nextPin;
				nextPin = pins[i];
				let prevSide: number = this._partWidth * (start + prevPin.time) - (i == pins.length - 2 ? 1 : 0);
				let nextSide: number = this._partWidth * (start + nextPin.time) + (i == 0 ? 1 : 0);
				let prevHeight: number = this._pitchToPixelHeight(pitch + prevPin.interval - offset);
				let nextHeight: number = this._pitchToPixelHeight(pitch + nextPin.interval - offset);
				let prevVolume: number = showVolume ? prevPin.volume / 15.0 : 1.0;
				let nextVolume: number = showVolume ? nextPin.volume / 15.0 : 1.0;
				pathString += "L " + prettyNumber(prevSide) + " " + prettyNumber(prevHeight + radius * prevVolume) + " ";
				if (prevPin.interval < nextPin.interval) pathString += "L " + prettyNumber(prevSide - 1) + " " + prettyNumber(prevHeight + radius * prevVolume) + " ";
				if (prevPin.interval > nextPin.interval) pathString += "L " + prettyNumber(nextSide + 1) + " " + prettyNumber(nextHeight + radius * nextVolume) + " ";
				pathString += "L " + prettyNumber(nextSide) + " " + prettyNumber(nextHeight + radius * nextVolume) + " ";
			}
			pathString += "z";
			
			svgElement.setAttribute("d", pathString);
		}
		
		private _pitchToPixelHeight(pitch: number): number {
			return this._pitchHeight * (this._pitchCount - (pitch) - 0.5);
		}
	}
