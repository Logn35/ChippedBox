export {ChangeSnapNotesToScale, ChangeDetectKey} from "./scale-changes";
import {boxSelection, ChangeIsolateSelectedPatterns} from "./isolate-selection";
import {activeNoteSelection, ChangePatternNotes, notePiece, overlaps, splitNotes, type NoteInterval} from "./note-selection";
import { snapToGrid } from "../model/rhythm";
import { BPM_MAX_CENTI, BPM_MIN_CENTI } from "../model/song-params";
import { Config, NotePin, makeNotePin, Note, makeNote, Pattern, Instrument, Channel, Song } from "../model";
import { Change, UndoableChange, ChangeGroup, ChangeSequence } from "./Change";
import type { SongDocument } from "./SongDocument";
import { channelNumbers } from "../model/channel-names";
import { NEW_PITCH_DEVICE, makeNewDrumInstrument, applyNewSongDevices } from "./default-device";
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



	export class ChangePins extends UndoableChange {
        // Set in the constructor: a field initializer would read _note before it is assigned
        // under define-style class fields (node test loaders that skip web/tsconfig.json).
        private _oldContinuesLastPattern: boolean | undefined;
        private _newContinuesLastPattern: boolean;
		protected _oldStart!: number;
		protected _newStart!: number;
		protected _oldEnd!: number;
		protected _newEnd!: number;
		protected _oldPins: NotePin[];
		protected _newPins: NotePin[];
		protected _oldPitches: number[];
		protected _newPitches: number[];
		constructor(protected _doc: SongDocument, protected _note: Note) {
			super(false);
			this._oldContinuesLastPattern = this._note.continuesLastPattern;
			this._newContinuesLastPattern = !!this._note.continuesLastPattern;
			this._oldStart = this._note.start;
			this._oldEnd   = this._note.end;
			this._newStart = this._note.start;
			this._newEnd   = this._note.end;
			this._oldPins = this._note.pins;
			this._newPins = [];
			this._oldPitches = this._note.pitches;
			this._newPitches = [];
		}
		
		protected _finishSetup(continuesLastPattern: boolean = !!this._note.continuesLastPattern): void {
			for (let i: number = 0; i < this._newPins.length - 1; ) {
				if (this._newPins[i].time >= this._newPins[i+1].time) {
					this._newPins.splice(i, 1);
				} else {
					i++;
				}
			}
			
			for (let i: number = 1; i < this._newPins.length - 1; ) {
				if (this._newPins[i-1].interval == this._newPins[i].interval && 
				    this._newPins[i].interval == this._newPins[i+1].interval && 
				    this._newPins[i-1].volume == this._newPins[i].volume && 
				    this._newPins[i].volume == this._newPins[i+1].volume)
				{
					this._newPins.splice(i, 1);
				} else {
					i++;
				}
			}
			
			const firstInterval: number = this._newPins[0].interval;
			const firstTime: number = this._newPins[0].time;
			for (let i: number = 0; i < this._oldPitches.length; i++) {
				this._newPitches[i] = this._oldPitches[i] + firstInterval;
			}
			for (let i: number = 0; i < this._newPins.length; i++) {
				this._newPins[i].interval -= firstInterval;
				this._newPins[i].time -= firstTime;
			}
			this._newStart = this._oldStart + firstTime;
			this._newEnd   = this._newStart + this._newPins[this._newPins.length-1].time;
			
			this._newContinuesLastPattern = this._newStart === 0 && continuesLastPattern;
            this._doForwards();
			this._didSomething();
		}
		
		protected _doForwards(): void {
			this._note.continuesLastPattern = this._newContinuesLastPattern || undefined;
            this._note.pins = this._newPins;
			this._note.pitches = this._newPitches;
			this._note.start = this._newStart;
			this._note.end = this._newEnd;
			this._doc.notifier.changed();
		}
		
		protected _doBackwards(): void {
			this._note.continuesLastPattern = this._oldContinuesLastPattern;
            this._note.pins = this._oldPins;
			this._note.pitches = this._oldPitches;
			this._note.start = this._oldStart;
			this._note.end = this._oldEnd;
			this._doc.notifier.changed();
		}
	}
	
	export class ChangePattern extends Change {
		constructor(doc: SongDocument, public oldValue: number, newValue: number) {
			super();
			if (newValue > doc.song.patternsPerChannel) throw new Error("invalid pattern");
			doc.song.channels[doc.channel].bars[doc.bar] = newValue;
			doc.notifier.changed();
			if (oldValue != newValue) this._didSomething();
		}
	}
	
	// Sets the pattern of an arbitrary bar (used for multi-bar track selections).
	export class ChangeBarPattern extends UndoableChange {
		private _oldPatternIndex: number;
		constructor(private _doc: SongDocument, private _channelIndex: number, private _barIndex: number, private _newPatternIndex: number) {
			super(false);
			this._oldPatternIndex = _doc.song.channels[_channelIndex].bars[_barIndex];
			if (this._oldPatternIndex != this._newPatternIndex) {
				this._didSomething();
				this.redo();
			}
		}

		protected _doForwards(): void {
			this._doc.song.channels[this._channelIndex].bars[this._barIndex] = this._newPatternIndex;
			this._doc.notifier.changed();
		}

		protected _doBackwards(): void {
			this._doc.song.channels[this._channelIndex].bars[this._barIndex] = this._oldPatternIndex;
			this._doc.notifier.changed();
		}
	}

	// When editing a bar that uses pattern 0, assign it a fresh pattern so notes can be added.
	// Prefers an unused empty pattern, then grows the pattern count, then reuses an unused pattern.
	export class ChangeEnsurePatternExists extends UndoableChange {
		private _patternIndex: number = 0;
		private _oldPatternCount: number;
		private _newPatternCount: number;
		private _oldNotes: Note[] | null = null;
		private _oldInstrument: number[] | null = null;
		private _newInstrument: number[];

		constructor(private _doc: SongDocument, private _channelIndex: number, private _barIndex: number) {
			super(false);
			const song: Song = _doc.song;
			this._oldPatternCount = song.patternsPerChannel;
			this._newPatternCount = song.patternsPerChannel;
			this._newInstrument = song.layeredInstruments && song.patternInstruments ? (_doc.recentPatternInstruments[_channelIndex]?.slice() ?? [_doc.getCurrentInstrument()]) : [_doc.getCurrentInstrument()];
            this._newInstrument=this._newInstrument.filter(i=>i<song.channels[_channelIndex].instruments.length).slice(0,4);if(!this._newInstrument.length)this._newInstrument=[0];
			if (song.channels[_channelIndex].bars[_barIndex] != 0) return;

			let firstEmptyUnusedIndex: number | null = null;
			let firstUnusedIndex: number | null = null;
			for (let patternIndex: number = 1; patternIndex <= song.patternsPerChannel; patternIndex++) {
				let used: boolean = false;
				for (let testBar: number = 0; testBar < song.barCount; testBar++) {
					if (song.channels[_channelIndex].bars[testBar] == patternIndex) {
						used = true;
						break;
					}
				}
				if (used) continue;
				if (firstUnusedIndex == null) firstUnusedIndex = patternIndex;
				if (song.channels[_channelIndex].patterns[patternIndex - 1].notes.length == 0) {
					firstEmptyUnusedIndex = patternIndex;
					break;
				}
			}

			if (firstEmptyUnusedIndex != null) {
				this._patternIndex = firstEmptyUnusedIndex;
				this._oldInstrument = song.channels[_channelIndex].patterns[firstEmptyUnusedIndex - 1].instruments.slice();
			} else if (song.patternsPerChannel < Math.min(song.barCount, Config.patternsPerChannelMax)) {
				this._newPatternCount = song.patternsPerChannel + 1;
				this._patternIndex = this._newPatternCount;
			} else if (firstUnusedIndex != null) {
				this._patternIndex = firstUnusedIndex;
				this._oldNotes = song.channels[_channelIndex].patterns[firstUnusedIndex - 1].notes;
				this._oldInstrument = song.channels[_channelIndex].patterns[firstUnusedIndex - 1].instruments.slice();
			}

			if (this._patternIndex != 0) {
				this._didSomething();
				this.redo();
			}
		}

		protected _doForwards(): void {
			const song: Song = this._doc.song;
			for (let pattern: number = song.patternsPerChannel; pattern < this._newPatternCount; pattern++) {
				for (let channel: number = 0; channel < song.getChannelCount(); channel++) {
					song.channels[channel].patterns[pattern] = new Pattern();
				}
			}
			song.patternsPerChannel = this._newPatternCount;
			const pattern: Pattern = song.channels[this._channelIndex].patterns[this._patternIndex - 1];
			pattern.notes = [];
			pattern.instruments = this._newInstrument.slice();
			song.channels[this._channelIndex].bars[this._barIndex] = this._patternIndex;
			this._doc.notifier.changed();
		}

		protected _doBackwards(): void {
			const song: Song = this._doc.song;
			const pattern: Pattern = song.channels[this._channelIndex].patterns[this._patternIndex - 1];
			if (this._oldNotes != null) pattern.notes = this._oldNotes;
			if (this._oldInstrument != null) pattern.instruments = this._oldInstrument.slice();
			song.channels[this._channelIndex].bars[this._barIndex] = 0;
			for (let channel: number = 0; channel < song.getChannelCount(); channel++) {
				song.channels[channel].patterns.length = this._oldPatternCount;
			}
			song.patternsPerChannel = this._oldPatternCount;
			this._doc.notifier.changed();
		}
	}

	// Enter: insert an empty bar after the selected one.
	export class ChangeInsertBar extends Change {
		constructor(doc: SongDocument, insertionIndex: number, count: number = 1) {
			super();
			const song: Song = doc.song;
			count = Math.min(Math.max(1, Math.floor(count)), Config.barCountMax - song.barCount);
			if (count < 1) return;
			insertionIndex = Math.max(0, Math.min(song.barCount, insertionIndex));
			for (let channel: number = 0; channel < song.getChannelCount(); channel++) {
				const bars: number[] = song.channels[channel].bars;
				bars.splice(insertionIndex, 0, ...new Array<number>(count).fill(0));
				bars.length = song.barCount + count;
			}
			if (insertionIndex <= song.loopStart) {
				song.loopStart += count;
			} else if (insertionIndex < song.loopStart + song.loopLength) {
				song.loopLength += count;
			}
			song.barCount += count;
			doc.notifier.changed();
			this._didSomething();
		}
	}

	// Backspace: delete the selected bar.
	export class ChangeDeleteBar extends Change {
		constructor(doc: SongDocument, deletionIndex: number, count: number = 1) {
			super();
			const song: Song = doc.song;
			deletionIndex = Math.max(0, Math.min(song.barCount - 1, deletionIndex));
			count = Math.min(Math.max(1, Math.floor(count)), song.barCount - Config.barCountMin, song.barCount - deletionIndex);
			if (count < 1) return;
			for (let channel: number = 0; channel < song.getChannelCount(); channel++) {
				const bars: number[] = song.channels[channel].bars;
				bars.splice(deletionIndex, count);
				bars.length = song.barCount - count;
			}
			// Loop bounds: remove the deleted bars that fell before / inside the loop.
			const loopEnd: number = song.loopStart + song.loopLength, delEnd: number = deletionIndex + count;
			const before: number = Math.max(0, Math.min(song.loopStart, delEnd) - deletionIndex);
			const inside: number = Math.max(0, Math.min(loopEnd, delEnd) - Math.max(song.loopStart, deletionIndex));
			song.loopStart = Math.max(0, song.loopStart - before);
			song.loopLength = Math.max(1, song.loopLength - inside);
			song.barCount -= count;
			if (song.loopStart + song.loopLength > song.barCount) {
				song.loopLength = Math.max(1, Math.min(song.loopLength, song.barCount));
				song.loopStart = Math.max(0, song.barCount - song.loopLength);
			}
			doc.bar = Math.min(doc.bar, song.barCount - 1);
			doc.barScrollPos = Math.max(0, Math.min(song.barCount - doc.trackVisibleBars, doc.barScrollPos));
			doc.notifier.changed();
			this._didSomething();
		}
	}

	export class ChangePan extends Change {
		constructor(doc: SongDocument, oldValue: number, newValue: number) {
			super();
			doc.song.channels[doc.channel].instruments[doc.getCurrentInstrument()].pan = newValue;
			doc.notifier.changed();
			if (oldValue != newValue) this._didSomething();
		}
	}

	export class ChangeInstrumentMute extends Change {
		constructor(doc: SongDocument, newValue: boolean, channelIndex: number = doc.channel) {
			super();
			const channel = doc.song.channels[channelIndex];
			if (channel.muted != newValue) {
				channel.muted = newValue;
				doc.notifier.changed();
				this._didSomething();
			}
		}
	}

	// S: mute every instrument outside the given channel; pressing it again on a soloed channel unmutes everything.
	export class ChangeSoloChannel extends UndoableChange {
		private readonly _oldValues: boolean[][] = [];
		private readonly _newValues: boolean[][] = [];
		constructor(private _doc: SongDocument, soloChannel: number) {
			super(false);
			const song: Song = _doc.song;
			let alreadySoloed: boolean = true;
			for (let channel: number = 0; channel < song.getChannelCount(); channel++) {
				const shouldBeMuted: boolean = channel != soloChannel;
				for (const instrument of song.channels[channel].instruments) {
					if (instrument.muted != shouldBeMuted) alreadySoloed = false;
				}
			}
			for (let channel: number = 0; channel < song.getChannelCount(); channel++) {
				const shouldBeMuted: boolean = channel != soloChannel;
				this._oldValues[channel] = [];
				this._newValues[channel] = [];
				const instruments: Instrument[] = song.channels[channel].instruments;
				for (let i: number = 0; i < instruments.length; i++) {
					const oldValue: boolean = instruments[i].muted;
					const newValue: boolean = alreadySoloed ? false : shouldBeMuted;
					this._oldValues[channel][i] = oldValue;
					this._newValues[channel][i] = newValue;
					if (oldValue != newValue) this._didSomething();
				}
			}
			if (!this.isNoop()) this.redo();
		}

		private _apply(values: boolean[][]): void {
			const song: Song = this._doc.song;
			for (let channel: number = 0; channel < song.getChannelCount() && channel < values.length; channel++) {
				const instruments: Instrument[] = song.channels[channel].instruments;
				for (let i: number = 0; i < instruments.length && i < values[channel].length; i++) {
					instruments[i].muted = values[channel][i];
				}
			}
			this._doc.notifier.changed();
		}

		protected _doForwards(): void {
			this._apply(this._newValues);
		}

		protected _doBackwards(): void {
			this._apply(this._oldValues);
		}
	}

	export class ChangeBarCount extends Change {
		constructor(doc: SongDocument, newValue: number, atBeginning: boolean = false) {
			super();
			if (doc.song.barCount != newValue) {
				// At the beginning, the current bar, scroll position and loop move with the music.
				const shift: number = atBeginning ? newValue - doc.song.barCount : 0;
				for (let channel: number = 0; channel < doc.song.getChannelCount(); channel++) {
					const bars: number[] = doc.song.channels[channel].bars;
					if (shift > 0) bars.unshift(...new Array<number>(shift).fill(0));
					else if (shift < 0) bars.splice(0, -shift);
					for (let bar: number = bars.length; bar < newValue; bar++) {
						bars[bar] = 0;
					}
					bars.length = newValue;
				}

				let newBar: number = Math.max(0, doc.bar + shift);
				let newBarScrollPos: number = Math.max(0, doc.barScrollPos + (shift < 0 || doc.barScrollPos > 0 ? shift : 0));
				let newLoopStart: number = Math.max(0, doc.song.loopStart + shift);
				let newLoopLength: number = doc.song.loopLength;
				if (doc.song.barCount > newValue) {
					newBar = Math.min(newBar, newValue - 1);
					newBarScrollPos = Math.max(0, Math.min(newValue - doc.trackVisibleBars, newBarScrollPos));
					newLoopLength = Math.min(newValue, newLoopLength);
					newLoopStart = Math.min(newValue - newLoopLength, newLoopStart);
				}
				doc.bar = newBar;
				doc.barScrollPos = newBarScrollPos;
				doc.song.loopStart = newLoopStart;
				doc.song.loopLength = newLoopLength;
				doc.song.barCount = newValue;
				doc.notifier.changed();
				
				this._didSomething();
			}
		}
	}
	
	export class ChangeChannelCount extends Change {
		constructor(doc: SongDocument, newPitchChannelCount: number, newDrumChannelCount: number) {
			super();
			if (doc.song.pitchChannelCount != newPitchChannelCount || doc.song.drumChannelCount != newDrumChannelCount) {
				const newChannels: Channel[] = [];
				
				for (let i: number = 0; i < newPitchChannelCount; i++) {
					const channel = i;
					const oldChannel = i;
					if (i < doc.song.pitchChannelCount) {
						newChannels[channel] = doc.song.channels[oldChannel]
					} else {
						newChannels[channel] = new Channel();
						newChannels[channel].octave = 2;
						for (let j: number = 0; j < 1; j++) {newChannels[channel].instruments[j] = new Instrument();newChannels[channel].instruments[j].switchDevice(NEW_PITCH_DEVICE);}
						for (let j: number = 0; j < doc.song.patternsPerChannel; j++) newChannels[channel].patterns[j] = new Pattern();
						for (let j: number = 0; j < doc.song.barCount; j++) newChannels[channel].bars[j] = 0;
					}
				}

				for (let i: number = 0; i < newDrumChannelCount; i++) {
					const channel = i + newPitchChannelCount;
					const oldChannel = i + doc.song.pitchChannelCount;
					if (i < doc.song.drumChannelCount) {
						newChannels[channel] = doc.song.channels[oldChannel]
					} else {
						newChannels[channel] = new Channel();
						newChannels[channel].octave = 0;
						for (let j: number = 0; j < 1; j++) newChannels[channel].instruments[j] = new Instrument();
						for (const instrument of newChannels[channel].instruments) makeNewDrumInstrument(instrument);
                        for (let j: number = 0; j < doc.song.patternsPerChannel; j++) newChannels[channel].patterns[j] = new Pattern();
						for (let j: number = 0; j < doc.song.barCount; j++) newChannels[channel].bars[j] = 0;
					}
				}
				
				doc.song.pitchChannelCount = newPitchChannelCount;
				doc.song.drumChannelCount = newDrumChannelCount;
				for (let channel: number = 0; channel < doc.song.getChannelCount(); channel++) {
					doc.song.channels[channel] = newChannels[channel];
				}
				doc.song.channels.length = doc.song.getChannelCount();
				
				doc.channel = Math.min(doc.channel, newPitchChannelCount + newDrumChannelCount - 1);
				doc.notifier.changed();
				
				this._didSomething();
			}
		}
	}
	
    export class ChangeChannelName extends Change {
        constructor(doc: SongDocument, index: number, name: string) {
            super();name=Array.from(name).slice(0,15).join("");
            const channel=doc.song.channels[index];if(channel.name===name)return;
            // A renamed channel keeps the number it has now, wherever it moves; clearing the name returns it to automatic numbering.
            channel.number=name?(channel.name?channel.number||channelNumbers(doc.song)[index]:channelNumbers(doc.song)[index]):0;
            channel.name=name;doc.notifier.changed();this._didSomething();
        }
    }
    // Structural channel changes are stored atomically by SongDocument's URL history.
    export class ChangeInsertChannel extends Change {
        constructor(doc: SongDocument, after: number) {
            super();const song=doc.song,drum=after>=song.pitchChannelCount;
            const count=drum?song.drumChannelCount:song.pitchChannelCount;
            if(count>=(drum?Config.drumChannelCountMax:Config.pitchChannelCountMax))return;
            const channel=new Channel();channel.octave=drum?0:2;
            const instrument=new Instrument();if(drum)makeNewDrumInstrument(instrument);else instrument.switchDevice(NEW_PITCH_DEVICE);channel.instruments.push(instrument);
            for(let i=0;i<song.patternsPerChannel;i++)channel.patterns.push(new Pattern());
            channel.bars.push(...Array(song.barCount).fill(0));song.channels.splice(after+1,0,channel);
            if(drum)song.drumChannelCount++;else song.pitchChannelCount++;
            doc.viewedInstrument.splice(after+1,0,0);doc.recentPatternInstruments.splice(after+1,0,[0]);
            doc.channel=after+1;doc.notifier.changed();this._didSomething();
        }
    }
    export class ChangeRemoveChannel extends Change {
        constructor(doc: SongDocument, start: number, end: number) {
            super();const song=doc.song;
            for(let i=end;i>=start;i--){const drum=i>=song.pitchChannelCount;
                if(!drum&&song.pitchChannelCount<=1)continue;
                song.channels.splice(i,1);doc.viewedInstrument.splice(i,1);doc.recentPatternInstruments.splice(i,1);
                if(drum)song.drumChannelCount--;else song.pitchChannelCount--;
                this._didSomething();
            }
            song.instrumentsPerChannel=Math.max(...song.channels.map(c=>c.instruments.length));
            doc.channel=Math.min(start,song.getChannelCount()-1);doc.notifier.changed();
        }
    }
    export class ChangeChannelOrder extends Change {
        constructor(doc: SongDocument, start: number, end: number, offset: number) {
            super();const song=doc.song,first=start<song.pitchChannelCount?0:song.pitchChannelCount;
            const last=start<song.pitchChannelCount?song.pitchChannelCount-1:song.getChannelCount()-1;
            if(end>last||start+offset<first||end+offset>last)return;
            for(const list of [song.channels,doc.viewedInstrument,doc.recentPatternInstruments]) {
                const moved=(list as unknown[]).splice(start,end-start+1);(list as unknown[]).splice(start+offset,0,...moved);
            }
            doc.channel+=offset;doc.notifier.changed();this._didSomething();
        }
    }

	export class ChangeBeatsPerBar extends Change {
		constructor(doc: SongDocument, newValue: number) {
			super();
			if (doc.song.beatsPerBar != newValue) {
				if (doc.song.beatsPerBar > newValue) {
					const sequence: ChangeSequence = new ChangeSequence();
					for (let i: number = 0; i < doc.song.getChannelCount(); i++) {
						for (let j: number = 0; j < doc.song.channels[i].patterns.length; j++) {
							sequence.append(new ChangeNoteTruncate(doc, doc.song.channels[i].patterns[j], newValue * doc.song.partsPerBeat, doc.song.beatsPerBar * doc.song.partsPerBeat));
						}
					}
				}
				doc.song.beatsPerBar = newValue;
				doc.notifier.changed();
				this._didSomething();
			}
		}
	}
	
	export class ChangeChannelBar extends Change {
		constructor(doc: SongDocument, newChannel: number, newBar: number) {
			super();
			const oldChannel: number = doc.channel;
			const oldBar: number = doc.bar;
			doc.channel = newChannel;
			doc.bar = newBar;
			doc.barScrollPos = Math.min(doc.bar, Math.max(doc.bar - (doc.trackVisibleBars - 1), doc.barScrollPos));
			doc.notifier.changed();
			if (oldChannel != newChannel || oldBar != newBar) {
				this._didSomething();
			}
		}
	}
	
	export class ChangeInstrumentsPerChannel extends Change {
		constructor(doc: SongDocument, newInstrumentsPerChannel: number) {
			super();
			if (doc.song.instrumentsPerChannel != newInstrumentsPerChannel) {
				for (let channel: number = 0; channel < doc.song.getChannelCount(); channel++) {
					const sampleInstrument: Instrument = doc.song.channels[channel].instruments[doc.song.instrumentsPerChannel - 1];
					for (let j: number = doc.song.instrumentsPerChannel; j < newInstrumentsPerChannel; j++) {
						const newInstrument: Instrument = new Instrument();
						newInstrument.copy(sampleInstrument);
						doc.song.channels[channel].instruments[j] = newInstrument;
					}
					doc.song.channels[channel].instruments.length = newInstrumentsPerChannel;
					for (let j: number = 0; j < doc.song.patternsPerChannel; j++) {
						if (doc.song.channels[channel].patterns[j].instrument >= newInstrumentsPerChannel) {
							doc.song.channels[channel].patterns[j].instrument = 0;
						}
					}
				}
				doc.song.instrumentsPerChannel = newInstrumentsPerChannel;
				doc.notifier.changed();
				this._didSomething();
			}
		}
	}
	
	export class ChangeKey extends Change {
		constructor(doc: SongDocument, newValue: number) {
			super();
			if (doc.song.key != newValue) {
				doc.song.key = newValue;
				doc.notifier.changed();
				this._didSomething();
			}
		}
	}
	
	export class ChangeLoop extends Change {
		constructor(private _doc: SongDocument, public oldStart: number, public oldLength: number, public newStart: number, public newLength: number) {
			super();
			this._doc.song.loopStart = this.newStart;
			this._doc.song.loopLength = this.newLength;
			this._doc.notifier.changed();
			if (this.oldStart != this.newStart || this.oldLength != this.newLength) {
				this._didSomething();
			}
		}
	}
	
	export class ChangePitchAdded extends UndoableChange {
		private _doc: SongDocument;
		private _note: Note;
		private _pitch: number;
		private _index: number;
		constructor(doc: SongDocument, note: Note, pitch: number, index: number, deletion: boolean = false) {
			super(deletion);
			this._doc = doc;
			this._note = note;
			this._pitch = pitch;
			this._index = index;
			this._didSomething();
			this.redo();
		}
		
		protected _doForwards(): void {
			this._note.pitches.splice(this._index, 0, this._pitch);
			this._doc.notifier.changed();
		}
		
		protected _doBackwards(): void {
			this._note.pitches.splice(this._index, 1);
			this._doc.notifier.changed();
		}
	}
	
	export class ChangeOctave extends Change {
		constructor(doc: SongDocument, public oldValue: number, newValue: number) {
			super();
			doc.song.channels[doc.channel].octave = newValue;
			doc.notifier.changed();
			if (oldValue != newValue) this._didSomething();
		}
	}
	
	export class ChangePartsPerBeat extends ChangeGroup {
		constructor(doc: SongDocument, newValue: number) {
			super();
            if(doc.song.rhythm!==newValue) {
                doc.song.rhythm=newValue;
                doc.notifier.changed();this._didSomething();
            }
		}
	}
	
	export class ChangePaste extends ChangeGroup {
		constructor(doc: SongDocument, pattern: Pattern, notes: Note[], newBeatsPerBar: number, newPartsPerBeat: number, channelIndex: number = doc.channel) {
			super();
			pattern.notes = notes.map(n=>({...n,...(doc.song.instrumentMode===4?{instrument:Math.max(0,Math.min(n.instrument ?? doc.getCurrentInstrument(),doc.song.channels[channelIndex].instruments.length-1))}:{}),pitches:n.pitches.slice(),pins:n.pins.map(p=>({...p}))}));
			
			if (doc.song.partsPerBeat != newPartsPerBeat) {
				this.append(new ChangeRhythm(doc, pattern, newPartsPerBeat, doc.song.partsPerBeat));
			}
			
			if (doc.song.beatsPerBar != newBeatsPerBar) {
				this.append(new ChangeNoteTruncate(doc, pattern, doc.song.beatsPerBar * doc.song.partsPerBeat, newBeatsPerBar * doc.song.partsPerBeat));
			}
			
			doc.notifier.changed();
			this._didSomething();
		}
	}
	
	export class ChangePatternInstrument extends Change {
		constructor(doc: SongDocument, newValue: number, pattern: Pattern) {
			super();
			if (pattern.instrument != newValue) {
				pattern.instrument = newValue;
				doc.notifier.changed();
				this._didSomething();
			}
		}
	}
	
	export class ChangePatternsPerChannel extends Change {
		constructor(doc: SongDocument, newValue: number) {
			super();
			if (doc.song.patternsPerChannel != newValue) {
				for (let i: number = 0; i < doc.song.getChannelCount(); i++) {
					const channelBars: number[] = doc.song.channels[i].bars;
					const channelPatterns: Pattern[] = doc.song.channels[i].patterns;
					for (let j: number = 0; j < channelBars.length; j++) {
						if (channelBars[j] > newValue) channelBars[j] = 0;
					}
					for (let j: number = channelPatterns.length; j < newValue; j++) {
						channelPatterns[j] = new Pattern();
					}
					channelPatterns.length = newValue;
				}
				doc.song.patternsPerChannel = newValue;
				doc.notifier.changed();
				this._didSomething();
			}
		}
	}
	
	export class ChangePinTime extends ChangePins {
		constructor(doc: SongDocument, note: Note, pinIndex: number, shiftedTime: number, continuesLastPattern: boolean = !!note.continuesLastPattern) {
			super(doc, note);
			
			shiftedTime -= this._oldStart;
			const originalTime: number = this._oldPins[pinIndex].time;
			const skipStart: number = Math.min(originalTime, shiftedTime);
			const skipEnd: number = Math.max(originalTime, shiftedTime);
			let setPin: boolean = false;
			for (let i: number = 0; i < this._oldPins.length; i++) {
				const oldPin: NotePin = note.pins[i];
				const time: number = oldPin.time;
				if (time < skipStart) {
					this._newPins.push(makeNotePin(oldPin.interval, time, oldPin.volume));
				} else if (time > skipEnd) {
					if (!setPin) {
                        if (this._newPins.length > 0) continuesLastPattern = !!note.continuesLastPattern;
						this._newPins.push(makeNotePin(this._oldPins[pinIndex].interval, shiftedTime, this._oldPins[pinIndex].volume));
						setPin = true;
					}
					this._newPins.push(makeNotePin(oldPin.interval, time, oldPin.volume));
				}
			}
			if (!setPin) {
                continuesLastPattern = !!note.continuesLastPattern;
				this._newPins.push(makeNotePin(this._oldPins[pinIndex].interval, shiftedTime, this._oldPins[pinIndex].volume));
			}
			
			this._finishSetup(continuesLastPattern);
		}
	}
	
	export class ChangePitchBend extends ChangePins {
		constructor(doc: SongDocument, note: Note, bendStart: number, bendEnd: number, bendTo: number, pitchIndex: number) {
			super(doc, note);
			
			bendStart -= this._oldStart;
			bendEnd   -= this._oldStart;
			bendTo    -= note.pitches[pitchIndex];
			
			let setStart: boolean = false;
			let setEnd: boolean   = false;
			let prevInterval: number = 0;
			let prevVolume: number = 15;
			let persist: boolean = true;
			let i: number;
			let direction: number;
			let stop: number;
			let push: (item: NotePin)=>void;
			if (bendEnd > bendStart) {
				i = 0;
				direction = 1;
				stop = note.pins.length;
				push = (item: NotePin)=>{ this._newPins.push(item); };
			} else {
				i = note.pins.length - 1;
				direction = -1;
				stop = -1;
				push = (item: NotePin)=>{ this._newPins.unshift(item); };
			}
			for (; i != stop; i += direction) {
				const oldPin: NotePin = note.pins[i];
				const time: number = oldPin.time;
				for (;;) {
					if (!setStart) {
						if (time * direction <= bendStart * direction) {
							prevInterval = oldPin.interval;
							prevVolume = oldPin.volume;
						}
						if (time * direction < bendStart * direction) {
							push(makeNotePin(oldPin.interval, time, oldPin.volume));
							break;
						} else {
							push(makeNotePin(prevInterval, bendStart, prevVolume));
							setStart = true;
						}
					} else if (!setEnd) {
						if (time * direction <= bendEnd * direction) {
							prevInterval = oldPin.interval;
							prevVolume = oldPin.volume;
						}
						if (time * direction < bendEnd * direction) {
							break;
						} else {
							push(makeNotePin(bendTo, bendEnd, prevVolume));
							setEnd = true;
						}
					} else {
						if (time * direction == bendEnd * direction) {
							break;
						} else {
							if (oldPin.interval != prevInterval) persist = false;
							push(makeNotePin(persist ? bendTo : oldPin.interval, time, oldPin.volume));
							break;
						}
					}
				}
			}
			if (!setEnd) {
				push(makeNotePin(bendTo, bendEnd, prevVolume));
			}
			
			this._finishSetup();
		}
	}
	
	export class ChangeRhythm extends ChangeSequence {
		constructor(doc: SongDocument, bar: Pattern, oldPartsPerBeat: number, newPartsPerBeat: number) {
			super();
			let changeRhythm: (oldTime:number)=>number;
			
			if (oldPartsPerBeat > newPartsPerBeat) {
				changeRhythm = (oldTime: number)=> Math.ceil(oldTime * newPartsPerBeat / oldPartsPerBeat);
			} else if (oldPartsPerBeat < newPartsPerBeat) {
				changeRhythm = (oldTime: number)=> Math.floor(oldTime * newPartsPerBeat / oldPartsPerBeat);
			} else {
				throw new Error("ChangeRhythm couldn't handle rhythm change from " + oldPartsPerBeat + " to " + newPartsPerBeat + ".");
			}
			let i: number = 0;
			while (i < bar.notes.length) {
				const note: Note = bar.notes[i];
				if (changeRhythm(note.start) >= changeRhythm(note.end)) {
					this.append(new ChangeNoteAdded(doc, bar, note, i, true));
				} else {
					this.append(new ChangeRhythmNote(doc, note, changeRhythm));
					i++;
				}
			}
		}
	}
	
	export class ChangeRhythmNote extends ChangePins {
		constructor(doc: SongDocument, note: Note, changeRhythm: (oldTime:number)=>number) {
			super(doc, note);
			
			for (const oldPin of this._oldPins) {
				this._newPins.push(makeNotePin(oldPin.interval, changeRhythm(oldPin.time + this._oldStart) - this._oldStart, oldPin.volume));
			}
			
			this._finishSetup();
		}
	}
	
	export class ChangeScale extends Change {
		constructor(doc: SongDocument, newValue: number) {
			super();
			if (doc.song.scale != newValue) {
				doc.song.scale = newValue;
				doc.notifier.changed();
				this._didSomething();
			}
		}
	}
	
    class ChangeSongText extends UndoableChange {
        private readonly oldValue: string;
        private readonly newValue: string;
        constructor(private readonly doc: SongDocument, private readonly field: "name" | "author", value: string) {
            super(false);this.oldValue=doc.song[field];doc.song[field]=value;this.newValue=doc.song[field];
            if(this.oldValue!==this.newValue){this._didSomething();doc.notifier.changed();}
        }
        protected _doForwards(): void {this.doc.song[this.field]=this.newValue;this.doc.notifier.changed();}
        protected _doBackwards(): void {this.doc.song[this.field]=this.oldValue;this.doc.notifier.changed();}
    }
    export class ChangeSongName extends ChangeSongText {constructor(doc: SongDocument, value: string){super(doc,"name",value);}}
    export class ChangeSongAuthor extends ChangeSongText {constructor(doc: SongDocument, value: string){super(doc,"author",value);}}
	export class ChangeSong extends Change {
		constructor(doc: SongDocument, newHash: string) {
			super();
			doc.song.fromBase64String(newHash);
			// A link ChippedBox can't open leaves the same blank 2A03 song as File > New.
			if (doc.song.newerLink) applyNewSongDevices(doc.song);
			doc.channel = Math.min(doc.channel, doc.song.getChannelCount() - 1);
			doc.bar = Math.max(0, Math.min(doc.song.barCount - 1, doc.bar));
			doc.barScrollPos = Math.max(0, Math.min(doc.song.barCount - doc.trackVisibleBars, doc.barScrollPos));
			doc.barScrollPos = Math.min(doc.bar, Math.max(doc.bar - (doc.trackVisibleBars - 1), doc.barScrollPos));
			doc.notifier.changed();
			this._didSomething();
		}
	}
	
	/** Old/new tempo in centi-BPM (hundredths); the new value is clamped to the song range. */
	export class ChangeKeyOctave extends Change {
        constructor(doc: SongDocument, oldValue: number, newValue: number) {
            super();
            doc.song.octave = Math.max(-2, Math.min(2, Math.round(newValue)));
            doc.notifier.changed();
            if(oldValue !== doc.song.octave) this._didSomething();
        }
    }
    export class ChangeTempo extends Change {
		constructor(doc: SongDocument, oldValue: number, newValue: number) {
			super();
			newValue = Math.max(BPM_MIN_CENTI, Math.min(BPM_MAX_CENTI, Math.round(newValue)));
			doc.song.bpm = newValue;
			doc.notifier.changed();
			if (oldValue != newValue) this._didSomething();
		}
	}
	
	export class ChangeReverb extends Change {
		constructor(doc: SongDocument, oldValue: number, newValue: number) {
			super();
			doc.song.reverb = newValue;
			doc.notifier.changed();
			if (oldValue != newValue) this._didSomething();
		}
	}
	
	export class ChangeNoteAdded extends UndoableChange {
		private _doc: SongDocument;
		private _pattern: Pattern;
		private _note: Note;
		private _index: number;
		constructor(doc: SongDocument, pattern: Pattern, note: Note, index: number, deletion: boolean = false) {
			super(deletion);
			this._doc = doc;
			this._pattern = pattern;
			this._note = note;
			this._index = index;
			this._didSomething();
			this.redo();
		}
		
		protected _doForwards(): void {
			this._pattern.notes.splice(this._index, 0, this._note);
			this._doc.notifier.changed();
		}
		
		protected _doBackwards(): void {
			this._pattern.notes.splice(this._index, 1);
			this._doc.notifier.changed();
		}
	}
	
	export class ChangeNoteLength extends ChangePins {
		constructor(doc: SongDocument, note: Note, truncStart: number, truncEnd: number) {
			super(doc, note);
            const continuesLastPattern = (this._oldStart < 0 || !!note.continuesLastPattern) && truncStart === 0;
			
			truncStart -= this._oldStart;
			truncEnd   -= this._oldStart;
			let setStart: boolean = false;
			let prevVolume: number = this._oldPins[0].volume;
			let prevInterval: number = this._oldPins[0].interval;
			let pushLastPin: boolean = true;
			let i: number;
			for (i = 0; i < this._oldPins.length; i++) {
				const oldPin: NotePin = this._oldPins[i];
				if (oldPin.time < truncStart) {
					prevVolume = oldPin.volume;
					prevInterval = oldPin.interval;
				} else if (oldPin.time <= truncEnd) {
					if (oldPin.time > truncStart && !setStart) {
						this._newPins.push(makeNotePin(prevInterval, truncStart, prevVolume));
					}
					this._newPins.push(makeNotePin(oldPin.interval, oldPin.time, oldPin.volume));
					setStart = true;
					if (oldPin.time == truncEnd) {
						pushLastPin = false;
						break;
					}
				} else {
					break;
				} 
				
			}
			
			if (pushLastPin) this._newPins.push(makeNotePin(this._oldPins[i].interval, truncEnd, this._oldPins[i].volume));
			
			this._finishSetup(continuesLastPattern);
		}
	}
	
	export class ChangeNoteTruncate extends ChangeSequence {
		constructor(doc: SongDocument, pattern: Pattern, start: number, end: number, skipNote?: Note) {
			super();
			let i: number = 0;
			while (i < pattern.notes.length) {
				const note: Note = pattern.notes[i];
				if (note == skipNote && skipNote != undefined) {
					i++;
				} else if (note.end <= start) {
					i++;
				} else if (note.start >= end) {
					break;
				} else if (note.start < start) {
					this.append(new ChangeNoteLength(doc, note, note.start, start));
					i++;
				} else if (note.end > end) {
					this.append(new ChangeNoteLength(doc, note, end, note.end));
					i++;
				} else {
					this.append(new ChangeNoteAdded(doc, pattern, note, i, true));
				}
			}
		}
	}
	
	export class ChangeTransposeNote extends UndoableChange {
		protected _doc: SongDocument;
		protected _note: Note;
		protected _oldStart!: number;
		protected _newStart!: number;
		protected _oldEnd!: number;
		protected _newEnd!: number;
		protected _oldPins: NotePin[];
		protected _newPins: NotePin[];
		protected _oldPitches: number[];
		protected _newPitches: number[];
		constructor(doc: SongDocument, note: Note, upward: boolean, octave: boolean = false, channel: number = doc.channel) {
			super(false);
			this._doc = doc;
			this._note = note;
			this._oldPins = note.pins;
			this._newPins = [];
			this._oldPitches = note.pitches;
			this._newPitches = [];

			const isDrum: boolean = doc.song.getChannelIsDrum(channel);
			const maxPitch: number = (isDrum ? Config.drumCount - 1 : Config.maxPitch);
			// Octave shifting only applies to pitch channels; drums fall back to single steps.
			octave = octave && !isDrum;

			for (let i: number = 0; i < this._oldPitches.length; i++) {
				let pitch: number = this._oldPitches[i];
				if (octave) {
					pitch = upward ? Math.min(maxPitch, pitch + 12) : Math.max(0, pitch - 12);
				} else if (upward) {
					for (let j: number = pitch + 1; j <= maxPitch; j++) {
						if (doc.notesOutsideScale || doc.song.getChannelIsDrum(channel) || Config.scaleFlags[doc.song.scale][j%12]) {
							pitch = j;
							break;
						}
					}
				} else {
					for (let j: number = pitch - 1; j >= 0; j--) {
						if (doc.notesOutsideScale || doc.song.getChannelIsDrum(channel) || Config.scaleFlags[doc.song.scale][j%12]) {
							pitch = j;
							break;
						}
					}
				}
				
				let foundMatch: boolean = false;
				for (let j: number = 0; j < this._newPitches.length; j++) {
					if (this._newPitches[j] == pitch) {
						foundMatch = true;
						break;
					}
				}
				if (!foundMatch) this._newPitches.push(pitch);
			}
			
			let min: number = 0;
			let max: number = maxPitch;
			
			for (let i: number = 1; i < this._newPitches.length; i++) {
				const diff: number = this._newPitches[0] - this._newPitches[i];
				if (min < diff) min = diff;
				if (max > diff + maxPitch) max = diff + maxPitch;
			}
			
			for (const oldPin of this._oldPins) {
				let interval: number = oldPin.interval + this._oldPitches[0];
				
				if (interval < min) interval = min;
				if (interval > max) interval = max;
				if (octave) {
					interval = upward ? Math.min(max, interval + 12) : Math.max(min, interval - 12);
				} else if (upward) {
					for (let i: number = interval + 1; i <= max; i++) {
						if (doc.notesOutsideScale || doc.song.getChannelIsDrum(channel) || Config.scaleFlags[doc.song.scale][i%12]) {
							interval = i;
							break;
						}
					}
				} else {
					for (let i: number = interval - 1; i >= min; i--) {
						if (doc.notesOutsideScale || doc.song.getChannelIsDrum(channel) || Config.scaleFlags[doc.song.scale][i%12]) {
							interval = i;
							break;
						}
					}
				}
				interval -= this._newPitches[0];
				this._newPins.push(makeNotePin(interval, oldPin.time, oldPin.volume));
			}
			
			if (this._newPins[0].interval != 0) throw new Error("wrong pin start interval");
			
			for (let i: number = 1; i < this._newPins.length - 1; ) {
				if (this._newPins[i-1].interval == this._newPins[i].interval && 
				    this._newPins[i].interval == this._newPins[i+1].interval && 
				    this._newPins[i-1].volume == this._newPins[i].volume && 
				    this._newPins[i].volume == this._newPins[i+1].volume)
				{
					this._newPins.splice(i, 1);
				} else {
					i++;
				}
			}
			
			this._doForwards();
			this._didSomething();
		}
		
		protected _doForwards(): void {
			this._note.pins = this._newPins;
			this._note.pitches = this._newPitches;
			this._doc.notifier.changed();
		}
		
		protected _doBackwards(): void {
			this._note.pins = this._oldPins;
			this._note.pitches = this._oldPitches;
			this._doc.notifier.changed();
		}
	}
	
	export class ChangeTranspose extends ChangeSequence {
		constructor(doc: SongDocument, pattern: Pattern, upward: boolean, octave: boolean = false, channel: number = doc.channel) {
			super();
			// With a note-time selection only its contents move, so notes crossing an edge are cut there first.
			const interval = activeNoteSelection(doc);
			if (interval) this.append(new ChangePatternNotes(doc, pattern, splitNotes(pattern.notes, interval)));
			for (let i: number = 0; i < pattern.notes.length; i++) {
				if (interval && !overlaps(pattern.notes[i], interval)) continue;
				this.append(new ChangeTransposeNote(doc, pattern.notes[i], upward, octave, channel));
			}
		}
	}
	
	export class ChangeVolume extends Change {
		constructor(doc: SongDocument, oldValue: number, newValue: number) {
			super();
			doc.song.channels[doc.channel].instruments[doc.getCurrentInstrument()].volume = newValue;
			doc.notifier.changed();
			if (oldValue != newValue) this._didSomething();
		}
	}
	
	export class ChangeVolumeBend extends UndoableChange {
		private _doc: SongDocument;
		private _note: Note;
		private _oldPins: NotePin[];
		private _newPins: NotePin[];
		constructor(doc: SongDocument, note: Note, bendPart: number, bendVolume: number, bendInterval: number) {
			super(false);
			this._doc = doc;
			this._note = note;
			this._oldPins = note.pins;
			this._newPins = [];
			
			let inserted: boolean = false;
			
			for (const pin of note.pins) {
				if (pin.time < bendPart) {
					this._newPins.push(pin);
				} else if (pin.time == bendPart) {
					this._newPins.push(makeNotePin(bendInterval, bendPart, bendVolume));
					inserted = true;
				} else {
					if (!inserted) {
						this._newPins.push(makeNotePin(bendInterval, bendPart, bendVolume));
						inserted = true;
					}
					this._newPins.push(pin);
				}
			}
			
			for (let i: number = 1; i < this._newPins.length - 1; ) {
				if (this._newPins[i-1].interval == this._newPins[i].interval && 
				    this._newPins[i].interval == this._newPins[i+1].interval && 
				    this._newPins[i-1].volume == this._newPins[i].volume && 
				    this._newPins[i].volume == this._newPins[i+1].volume)
				{
					this._newPins.splice(i, 1);
				} else {
					i++;
				}
			}
			
			this._doForwards();
			this._didSomething();
		}
		
		protected _doForwards(): void {
			this._note.pins = this._newPins;
			this._doc.notifier.changed();
		}
		
		protected _doBackwards(): void {
			this._note.pins = this._oldPins;
			this._doc.notifier.changed();
		}
	}

// Snaps only the notes within the interval (cut at its edges), without running into their neighbours.
function snapIntervalToRhythm(doc: SongDocument, notes: Note[], interval: NoteInterval): Note[] {
    const split = splitNotes(notes, interval), snap = (time: number) => snapToGrid(time, doc.song.rhythm);
    const outside = split.filter(n => !overlaps(n, interval)), result = outside.slice();
    for (const original of split) {
        if (!overlaps(original, interval) || snap(original.start) >= snap(original.end)) continue;
        const note = notePiece(original, original.start, original.start, original.end, !!original.continuesLastPattern);
        new ChangeRhythmNote(doc, note, snap);
        const low = Math.max(note.start, ...outside.filter(n => n.end <= original.start).map(n => n.end));
        const high = Math.min(note.end, ...outside.filter(n => n.start >= original.end).map(n => n.start));
        if (high > low) result.push(notePiece(note, note.start, low, high, !!note.continuesLastPattern));
    }
    return result.sort((a, b) => a.start - b.start);
}

// MIT, John Nesky and contributors. Rhythm snapping changes.
export class ChangeSnapNotesToRhythm extends ChangeGroup {
    constructor(doc: SongDocument) {
        super();
        const box = boxSelection(doc);
        const selection = box ?? {barStart:doc.bar,barEnd:doc.bar,channelStart:doc.channel,channelEnd:doc.channel};
        // Repeats of a selected pattern outside the box keep their original rhythm.
        if (box) this.append(new ChangeIsolateSelectedPatterns(doc, box, "No unused pattern available to snap this selection."));
        const seen = new Set<Pattern>();
        for (let ci=selection.channelStart; ci<=selection.channelEnd; ci++) for (let bar=selection.barStart; bar<=selection.barEnd; bar++) {
            const pattern=doc.song.getPattern(ci,bar);
            if (!pattern || seen.has(pattern)) continue;
            seen.add(pattern);
            const interval = activeNoteSelection(doc);
            if (interval) {
                this.append(new ChangePatternNotes(doc, pattern, snapIntervalToRhythm(doc, pattern.notes, interval)));
                continue;
            }
            for (let i=0; i<pattern.notes.length;) {
                const note=pattern.notes[i];
                if (snapToGrid(note.start,doc.song.rhythm)>=snapToGrid(note.end,doc.song.rhythm)) this.append(new ChangeNoteAdded(doc,pattern,note,i,true));
                else {
                    if (note.pins.some(pin=>snapToGrid(note.start+pin.time,doc.song.rhythm)!==note.start+pin.time)) this.append(new ChangeRhythmNote(doc,note,time=>snapToGrid(time,doc.song.rhythm)));
                    i++;
                }
            }
        }
    }
}
