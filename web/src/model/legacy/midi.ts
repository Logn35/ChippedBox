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
// Frozen MIDI compatibility adapter. Preserve historical bytes and errors.
import { InstrumentType, NoiseType, Config, Note, Pattern, Operator, Instrument } from "./model";
import { toLegacySong } from "./json";
import type { ContainerSong } from "../container";
function lerp(low: number, high: number, t: number): number { return low + t * (high - low); }
export function exportLegacyMidi(source: ContainerSong, enableIntro: boolean, loopCount: number, enableOutro: boolean): Blob {
			let writeIndex: number = 0;
			let fileSize: number = 0;
			let arrayBuffer: ArrayBuffer = new ArrayBuffer(1024);
			let data: DataView = new DataView(arrayBuffer);
			
			function addBytes(numBytes: number): void {
				fileSize += numBytes;
				if (fileSize > arrayBuffer.byteLength) {
					arrayBuffer = ArrayBuffer.transfer(arrayBuffer, Math.max(arrayBuffer.byteLength * 2, fileSize));
					data = new DataView(arrayBuffer);
				}
			}
			
			function writeUint32(value: number): void {
				value = value >>> 0;
				addBytes(4);
				data.setUint32(writeIndex, value, false);
				writeIndex = fileSize;
			}
			function writeUint24(value: number): void {
				value = value >>> 0;
				addBytes(3);
				data.setUint8(writeIndex  , (value>>16)&0xff);
				data.setUint8(writeIndex+1, (value>> 8)&0xff);
				data.setUint8(writeIndex+2, (value    )&0xff);
				writeIndex = fileSize;
			}
			function writeUint16(value: number): void {
				value = value >>> 0;
				addBytes(2);
				data.setUint16(writeIndex, value, false);
				writeIndex = fileSize;
			}
			function writeUint8(value: number): void {
				value = value >>> 0;
				addBytes(1);
				data.setUint8(writeIndex, value);
				writeIndex = fileSize;
			}
			function writeFlagAnd7Bits(flag: number, value: number): void {
				value = ((value >>> 0) & 0x7f) | ((flag & 0x01) << 7);
				addBytes(1);
				data.setUint8(writeIndex, value);
				writeIndex = fileSize;
			}
			
			function writeVariableLength(value: number): void {
				value = value >>> 0;
				if (value > 0x0fffffff) throw new Error("writeVariableLength value too big.");
				let startWriting: boolean = false;
				for (let i: number = 0; i < 4; i++) {
					const shift: number = 21 - i * 7;
					const bits: number = (value >>> shift) & 0x7f;
					if (bits != 0 || i == 3) startWriting = true; // skip leading zero bytes, but always write the last byte even if it's zero. 
					if (startWriting) writeFlagAnd7Bits(i == 3 ? 0 : 1, bits);
				}
			}
			
			function writeAscii(string: string): void {
				writeVariableLength(string.length);
				for (let i: number = 0; i < string.length; i++) {
					const charCode: number = string.charCodeAt(i);
					if (charCode > 0x7f) throw new Error("Trying to write unicode character as ascii.");
					writeUint8(charCode); // technically charCodeAt returns 2 byte values, but this string should contain exclusively 1 byte values.
				}
			}
			
			const song = toLegacySong(source);
			const ticksPerBeat: number = 96;
			const ticksPerPart: number = ticksPerBeat / song.partsPerBeat;
			const ticksPerArpeggio: number = ticksPerPart / 4;
			const secondsPerMinute: number = 60;
			const microsecondsPerMinute: number = secondsPerMinute * 1000000;
			const beatsPerMinute: number = source.bpm / 100; // precise BPM (the legacy projection only holds the nearest index)
			const microsecondsPerBeat: number = Math.round(microsecondsPerMinute / beatsPerMinute);
			const secondsPerTick: number = secondsPerMinute / (ticksPerBeat * beatsPerMinute);
			const ticksPerBar: number = ticksPerBeat * song.beatsPerBar;
			
			const unrolledBars: number[] = [];
			if (enableIntro) {
				for (let bar: number = 0; bar < song.loopStart; bar++) {
					unrolledBars.push(bar);
				}
			}
			for (let loopIndex: number = 0; loopIndex < loopCount; loopIndex++) {
				for (let bar: number = song.loopStart; bar < song.loopStart + song.loopLength; bar++) {
					unrolledBars.push(bar);
				}
			}
			if (enableOutro) {
				for (let bar: number = song.loopStart + song.loopLength; bar < song.barCount; bar++) {
					unrolledBars.push(bar);
				}
			}
			
			const tracks = [{isMeta:  true, channel: -1, midiChannel: -1, isChorus: false, isDrums: false}];
			let midiChannelCounter = 0;
			// MIDI only has 16 channels (and 9 is reserved for General MIDI drums), so wrap around
			// and share channels when the song has more tracks than that (up to 12 pitch + 4 noise channels).
			const nextMidiChannel = (): number => {
				const result: number = midiChannelCounter;
				midiChannelCounter++;
				if (midiChannelCounter == 9) midiChannelCounter++; // skip midi drum channel.
				if (midiChannelCounter >= 16) midiChannelCounter = 0;
				return result;
			};
			for (let channel: number = 0; channel < song.getChannelCount(); channel++) {
				if (song.getChannelIsDrum(channel)) {
					tracks.push({isMeta: false, channel: channel, midiChannel: nextMidiChannel(), isChorus: false, isDrums: true});
				} else {
					tracks.push({isMeta: false, channel: channel, midiChannel: nextMidiChannel(), isChorus: false, isDrums: false});
					tracks.push({isMeta: false, channel: channel, midiChannel: nextMidiChannel(), isChorus:  true, isDrums: false});
				}
			}
			
			writeUint32(0x4D546864); // "MThd": Header chunk type
			writeUint32(6); // length of headers is 6 bytes
			writeUint16(1); // file format is 1, meaning multiple simultaneous tracks
			writeUint16(tracks.length);
			writeUint16(ticksPerBeat); // number of "ticks" per beat, independent of tempo
			
			for (const track of tracks) {
				writeUint32(0x4D54726B); // "MTrk": Track chunk type
				
				const {isMeta, channel, midiChannel, isChorus, isDrums} = track;
				
				// We're gonna come back here once we know how many bytes this track is.
				const trackLengthIndex: number = writeIndex;
				fileSize += 4; // placeholder for track size
				writeIndex = fileSize;
				
				let prevTime: number = 0;
				let barStartTime: number = 0;
				const writeEventTime = function(time: number): void {
					if (time < prevTime) throw new Error("Midi event time cannot go backwards.");
					writeVariableLength(time - prevTime);
					prevTime = time;
				}
				
				if (isMeta) {
					// for first midi track, include tempo, time signature, and key signature information.
					
					writeEventTime(0);
					writeUint16(0xFF01); // text meta event. 
					writeAscii("http://www.beepbox.co/#" + song.toBase64String());
					
					writeEventTime(0);
					writeUint24(0xFF5103); // tempo meta event. data is 3 bytes.
					writeUint24(microsecondsPerBeat); // Tempo in microseconds per "quarter" note, commonly known as a "beat"
					
					writeEventTime(0);
					writeUint24(0xFF5804); // time signature meta event. data is 4 bytes.
					writeUint8(song.beatsPerBar); // numerator. @TODO: turn 8/4 into 4/4? 
					writeUint8(2); // denominator exponent in 2^E. 2^2 = 4, and we will always use "quarter" notes.
					writeUint8(24); // MIDI Clocks per metronome tick (should match beats), standard is 24
					writeUint8(8); // number of 1/32 notes per 24 MIDI Clocks, standard is 8, meaning 24 clocks per "quarter" note.
					
					const isMinor: boolean = (song.scale < 10) && ((song.scale & 1) == 1);
					const key: number = 11 - song.key; // convert to scale where C=0, C#=1, counting up to B=11
					let numSharps: number = key; // For even key values in major scale, number of sharps/flats is same...
					if ((key & 1) == 1) numSharps += 6; // For odd key values (consider circle of fifths) rotate around the circle... kinda... Look conventional key signatures are just weird, okay?
					if (isMinor) numSharps += 9; // A minor A scale has zero sharps, shift it appropriately
					while (numSharps > 6) numSharps -= 12; // Range is (modulo 12) - 5. Midi supports -7 to +7, but I only have 12 options.
					
					writeEventTime(0);
					writeUint24(0xFF5902); // time signature meta event. data is 2 bytes.
					writeUint8(numSharps); // see above calculation. or don't, it doesn't actually make sense anyway. This is a really lame way to define key signature IMHO.
					writeUint8(isMinor ? 1 : 0); // 0: major, 1: minor
					
					if (enableIntro) barStartTime += ticksPerBar * song.loopStart;
					writeEventTime(barStartTime);
					writeUint16(0xFF06); // marker meta event. 
					writeAscii("Loop Start");
					
					for (let loopIndex: number = 0; loopIndex < loopCount; loopIndex++) {
						barStartTime += ticksPerBar * song.loopLength;
						writeEventTime(barStartTime);
						writeUint16(0xFF06); // marker meta event. 
						writeAscii(loopIndex < loopCount - 1 ? "Loop Repeat" : "Loop End");
					}
					
					if (enableOutro) barStartTime += ticksPerBar * (song.barCount - song.loopStart - song.loopLength);
					if (barStartTime != ticksPerBar * unrolledBars.length) throw new Error("Miscalculated number of bars.");
					
				} else {
					// For remaining tracks, set up the instruments and write the notes:
					
					let channelName: string = song.getChannelIsDrum(channel) ? Config.midiDrumChannelNames[channel - song.pitchChannelCount] : Config.midiPitchChannelNames[channel];
					if (isChorus) channelName += " chorus";
					writeEventTime(0);
					writeUint16(0xFF03); // track name meta event.
					writeAscii(channelName);
					
					writeEventTime(barStartTime);
					writeUint8(0xB0 | midiChannel); // control event for mono mode for given channel
					writeFlagAnd7Bits(0, 0x7E); // mono mode
					writeFlagAnd7Bits(0, 1); // enable for one channel. @TODO: Should I enable for multiple channels at once?
					
					writeEventTime(barStartTime);
					writeUint8(0xB0 | midiChannel); // control event for legato mode for given channel
					writeFlagAnd7Bits(0, 0x44); // legato mode
					writeFlagAnd7Bits(0, 0x7f); // enable.
					
					let prevInstrument: number = -1;
					let prevPitchBend: number = -1;
					let prevExpression: number = -1;
					const channelRoot: number = isDrums ? 33 : Config.keyTransposes[song.key];
					const intervalScale: number = isDrums ? Config.drumInterval : 1;
					
					for (const bar of unrolledBars) {
						const pattern: Pattern | null = song.getPattern(channel, bar);
						
						if (pattern != null) {
							
							const nextInstrument: number = pattern.instrument;
							
							const instrument: Instrument = song.channels[channel].instruments[nextInstrument];
							
							if (isChorus && (isDrums || instrument.type == InstrumentType.fm || instrument.chorus == 0)) {
								barStartTime += ticksPerBar;
								continue;
							}
							
							if (prevInstrument != nextInstrument) {
								prevInstrument = nextInstrument;
								
								let description: string = ""; 
								let instrumentProgram: number = 0x51; // default to sawtooth wave. 
								if (isDrums) {
									const noiseDescription: string = instrument.noiseType == NoiseType.twoA03 ? Config.noiseModeNames[instrument.noiseMode] : Config.drumNames[instrument.wave];
									description += "type: " + Config.instrumentTypeNames[InstrumentType.noise];
									description += ", noise type: " + Config.noiseTypeNames[instrument.noiseType];
									description += ", noise: " + noiseDescription;
									description += ", volume: " + Config.volumeNames[instrument.volume];
									description += ", transition: " + Config.transitionNames[instrument.transition];
									
									instrumentProgram = 0x7E; // seashore, applause
								} else {
									description += "type: " + Config.instrumentTypeNames[instrument.type];
									
									if (instrument.type == InstrumentType.chip) {
										description += ", wave: " + Config.waveNames[instrument.wave];
										description += ", volume: " + Config.volumeNames[instrument.volume];
										description += ", transition: " + Config.transitionNames[instrument.transition];
										description += ", filter: " + Config.filterNames[instrument.filter];
										description += ", chorus: " + Config.chorusNames[instrument.chorus];
										description += ", effect: " + Config.effectNames[instrument.effect];
									
										const filterInstruments: number[] = Config.filterDecays[instrument.filter] == 0 ? Config.midiSustainInstruments : Config.midiDecayInstruments;
										instrumentProgram = filterInstruments[instrument.wave];
									} else if (instrument.type == InstrumentType.fm) {
										description += ", transition: " + Config.transitionNames[instrument.transition];
										description += ", effect: " + Config.effectNames[instrument.effect];
										description += ", algorithm: " + Config.midiAlgorithmNames[instrument.algorithm];
										description += ", feedbackType: " + Config.midiFeedbackNames[instrument.feedbackType];
										description += ", feedbackAmplitude: " + instrument.feedbackAmplitude;
										description += ", feedbackEnvelope: " + Config.operatorEnvelopeNames[instrument.feedbackEnvelope];
										
										for (let i: number = 0; i < Config.operatorCount; i++) {
											const operator: Operator = instrument.operators[i];
											description += ", operator" + (i + 1) + ": {";
											description += "frequency: " + Config.midiFrequencyNames[operator.frequency];
											description += ", amplitude: " + operator.amplitude;
											description += ", envelope: " + Config.operatorEnvelopeNames[operator.envelope];
											description += "}";
										}
										
										// No convenient way to pick an appropriate midi instrument, so just use sawtooth as a default. :/
									} else if (instrument.type == InstrumentType.pulse || instrument.type == InstrumentType.vrc6) {
										// 2A03 waves: 0 pulse, 1 triangle, 2 DPCM; VRC6 waves: 0 pulse, 1 sawtooth.
										const waveName: string = (instrument.type == InstrumentType.vrc6 ? ["pulse", "sawtooth"] : ["pulse", "triangle", "dpcm"])[instrument.pulseWaveform] ?? "pulse";
										description += ", wave: " + waveName;
										description += ", volume: " + Config.volumeNames[instrument.volume];
										description += ", transition: " + Config.transitionNames[instrument.transition];
										description += ", filter: " + Config.filterNames[instrument.filter];
										description += ", chorus: " + Config.chorusNames[instrument.chorus];
										description += ", effect: " + Config.effectNames[instrument.effect];
										// Square lead for pulses, ocarina for the triangle, sawtooth lead otherwise (DPCM samples can't be carried in MIDI).
										instrumentProgram = waveName == "pulse" ? 0x50 : waveName == "triangle" ? 0x4F : 0x51;
									} else {
										throw new Error("Unrecognized instrument type.");
									}
								}
								
								writeEventTime(barStartTime);
								writeUint16(0xFF04); // instrument event.
								writeAscii(description);
								
								// Program (instrument) change event:
								writeEventTime(barStartTime);
								writeUint8(0xC0 | midiChannel); // program change event for given channel
								writeFlagAnd7Bits(0, instrumentProgram);
								
								let channelVolume: number = (5 - instrument.volume) / 5;
								if (!isDrums && instrument.type == InstrumentType.fm) channelVolume = 1.0;
								
								writeEventTime(barStartTime);
								writeUint8(0xB0 | midiChannel); // control event for channel volume for given channel
								writeFlagAnd7Bits(0, 0x07); // channel volume controller (most significant bits)
								writeFlagAnd7Bits(0, Math.round(0x7f * channelVolume)); // volume
							}
							
							const effectChoice: number = instrument.effect;
							const effectVibrato: number = Config.effectVibratos[effectChoice];
							const effectTremolo: number = Config.effectTremolos[effectChoice];
							const effectDuration: number = 0.14;
							
							let chorusOffset: number = 0.0;
							let chorusHarmonizes: boolean = false;
							let usesArpeggio: boolean = true;
							if (!isDrums) {
								if (instrument.type == InstrumentType.chip || instrument.type == InstrumentType.pulse || instrument.type == InstrumentType.vrc6) {
									chorusOffset = Config.chorusIntervals[instrument.chorus];
									if (!isChorus) chorusOffset *= -1;
									chorusOffset += Config.chorusOffsets[instrument.chorus];
									
									chorusHarmonizes = Config.chorusHarmonizes[instrument.chorus];
								} else if (instrument.type == InstrumentType.fm) {
									usesArpeggio = false;
									//polyphony = Config.operatorCarrierCounts[instrument.algorithm];
								} else {
									throw new Error("Unrecognized instrument type.");
								}
							}
							
							for (let noteIndex: number = 0; noteIndex < pattern.notes.length; noteIndex++) {
								const note: Note = pattern.notes[noteIndex];
								
								const noteStartTime: number = barStartTime + note.start * ticksPerPart;
								let pinTime: number = noteStartTime;
								let pinVolume: number = note.pins[0].volume;
								let pinInterval: number = note.pins[0].interval;
								let prevPitch: number = channelRoot + note.pitches[0] * intervalScale;
								
								for (let pinIndex: number = 1; pinIndex < note.pins.length; pinIndex++) {
									const nextPinTime: number = noteStartTime + note.pins[pinIndex].time * ticksPerPart;
									const nextPinVolume: number = note.pins[pinIndex].volume;
									const nextPinInterval: number = note.pins[pinIndex].interval;
									
									const length: number = nextPinTime - pinTime;
									for (let tick: number = 0; tick < length; tick++) {
										const tickTime: number = pinTime + tick;
										const linearVolume: number = lerp(pinVolume, nextPinVolume, tick / length);
										const linearInterval: number = lerp(pinInterval, nextPinInterval, tick / length);
										
										const arpeggio: number = Math.floor(tick / ticksPerArpeggio) % 4;
										let nextPitch: number = note.pitches[0];
										if (usesArpeggio) {
											if (chorusHarmonizes) {
												if (isChorus) {
													if (note.pitches.length == 2) {
														nextPitch = note.pitches[1];
													} else if (note.pitches.length == 3) {
														nextPitch = note.pitches[(arpeggio >> 1) + 1];
													} else if (note.pitches.length == 4) {
														nextPitch = note.pitches[(arpeggio == 3 ? 1 : arpeggio) + 1];
													}
												}
											} else {
												if (note.pitches.length == 2) {
													nextPitch = note.pitches[arpeggio >> 1];
												} else if (note.pitches.length == 3) {
													nextPitch = note.pitches[arpeggio == 3 ? 1 : arpeggio];
												} else if (note.pitches.length == 4) {
													nextPitch = note.pitches[arpeggio];
												}
											}
										}
										
										const interval: number = linearInterval * intervalScale + chorusOffset;
										const wholeInterval: number = Math.round(interval);
										const fractionalInterval: number = interval - wholeInterval;
										
										let pitchOffset: number = fractionalInterval;
										const effectCurve: number = Math.sin(Math.PI * 2.0 * (tickTime - barStartTime) * secondsPerTick / effectDuration);
										if (effectChoice != 2 || tickTime - noteStartTime >= 3 * ticksPerPart) {
											pitchOffset += effectVibrato * effectCurve;
										}
										const pitchBend: number = Math.max(0, Math.min(0x3fff, Math.round(0x2000 + 0x1000 * pitchOffset)));
										
										const volume: number = linearVolume / 3;
										const tremolo: number = 1.0 + effectTremolo * (effectCurve - 1.0);
										let expression: number = Math.round(0x7f * volume * tremolo);
										
										if (pitchBend != prevPitchBend) {
											writeEventTime(tickTime);
											writeUint8(0xE0 | midiChannel); // pitch bend event
											writeFlagAnd7Bits(0, pitchBend & 0x7f); // least significant bits
											writeFlagAnd7Bits(0, (pitchBend >> 7) & 0x7f); // most significant bits
										}
										
										if (expression != prevExpression) {
											writeEventTime(tickTime);
											writeUint8(0xB0 | midiChannel); // control event for expression for given channel
											writeFlagAnd7Bits(0, 0x0B); // expression controller (most significant bits)
											writeFlagAnd7Bits(0, expression); // pressure, most significant bits
										}
										
										nextPitch = channelRoot + nextPitch * intervalScale + wholeInterval;
										if (tickTime == noteStartTime) {
											writeEventTime(tickTime);
											writeUint8(0x90 | midiChannel); // note on event for given channel
											writeFlagAnd7Bits(0, nextPitch); // pitch
											writeFlagAnd7Bits(0, 0x40); // pressure
										} else if (nextPitch != prevPitch) {
											writeEventTime(tickTime);
											writeUint8(0x90 | midiChannel); // note on event for given channel
											writeFlagAnd7Bits(0, nextPitch); // new pitch
											writeFlagAnd7Bits(0, 0x40); // pressure
											
											writeEventTime(tickTime);
											writeUint8(0x80 | midiChannel); // note off event for given channel
											writeFlagAnd7Bits(0, prevPitch); // old pitch
											writeFlagAnd7Bits(0, 0x40); // pressure
										}
										
										prevPitchBend = pitchBend;
										prevExpression = expression;
										prevPitch = nextPitch;
									}
									
									pinTime = nextPinTime;
									pinVolume = nextPinVolume;
									pinInterval = nextPinInterval;
								}
								
								writeEventTime(barStartTime + note.end * ticksPerPart);
								writeUint8(0x80 | midiChannel); // note off event for given channel
								writeFlagAnd7Bits(0, prevPitch); // pitch
								writeFlagAnd7Bits(0, 0x40); // pressure
							}
						}
						
						barStartTime += ticksPerBar;
					}
				}
				
				writeEventTime(barStartTime);
				writeUint24(0xFF2F00); // end of track
				
				// Finally, write the length of the track in bytes at the front of the track.
				data.setUint32(trackLengthIndex, writeIndex - trackLengthIndex - 4, false);
			}
			
			// Truncate arrayBuffer
			arrayBuffer = ArrayBuffer.transfer(arrayBuffer, fileSize);
			
			const blob = new Blob([arrayBuffer], {type: "audio/midi"});
            return blob;
}
