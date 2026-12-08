// MIT. Frozen v2-v15 URL and legacy JSON compatibility model. No new parameters here.
import { descriptor, writeLegacyParam } from "../devices";
import { inverseRealFourierTransform, scaleElementsByFactor } from "../FFT";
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

/// <reference path="../FFT.ts" />


	// For performance debugging:
	let samplesAccumulated: number = 0;
	let samplePerformance: number = 0;
	
	interface Dictionary<T> {
		[K: string]: T;
	}
	
	const enum EnvelopeType {
		custom,
		steady,
		punch,
		flare,
		pluck,
		tremolo,
	}
	
	export const enum InstrumentType {
		chip = 0,
		fm = 1,
		noise = 2,
		pulse = 3,
		vrc6 = 4,
	}

	export const enum NoiseType {
		basic = 0,
		twoA03 = 1,
	}
	
	export class Config {
		public static readonly scaleNames: ReadonlyArray<string> = ["easy :)", "easy :(", "island :)", "island :(", "blues :)", "blues :(", "normal :)", "normal :(", "dbl harmonic :)", "dbl harmonic :(", "enigma", "expert"];
		public static readonly scaleFlags: ReadonlyArray<ReadonlyArray<boolean>> = [
			[ true, false,  true, false,  true, false, false,  true, false,  true, false, false],
			[ true, false, false,  true, false,  true, false,  true, false, false,  true, false],
			[ true, false, false, false,  true,  true, false,  true, false, false, false,  true],
			[ true,  true, false,  true, false, false, false,  true,  true, false, false, false],
			[ true, false,  true,  true,  true, false, false,  true, false,  true, false, false],
			[ true, false, false,  true, false,  true,  true,  true, false, false,  true, false],
			[ true, false,  true, false,  true,  true, false,  true, false,  true, false,  true],
			[ true, false,  true,  true, false,  true, false,  true,  true, false,  true, false],
			[ true,  true, false, false,  true,  true, false,  true,  true, false, false,  true],
			[ true, false,  true,  true, false, false,  true,  true,  true, false, false,  true],
			[ true, false,  true, false,  true, false,  true, false,  true, false,  true, false],
			[ true,  true,  true,  true,  true,  true,  true,  true,  true,  true,  true,  true],
		];
		public static readonly pianoScaleFlags: ReadonlyArray<boolean> = [ true, false,  true, false,  true,  true, false,  true, false,  true, false,  true];
		public static readonly blackKeyNameParents: ReadonlyArray<number> = [-1, 1, -1, 1, -1, 1, -1, -1, 1, -1, 1, -1];
		public static readonly pitchNames: ReadonlyArray<string | null> = ["C", null, "D", null, "E", "F", null, "G", null, "A", null, "B"];
		public static readonly keyNames: ReadonlyArray<string> = ["B", "A♯", "A", "G♯", "G", "F♯", "F", "E", "D♯", "D", "C♯", "C"];
		// C1 has index 24 on the MIDI scale. C8 is 108, and C9 is 120. C10 is barely in the audible range.
		public static readonly keyTransposes: ReadonlyArray<number> = [23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12];
		public static readonly tempoSteps: number = 15;
		public static readonly reverbRange: number = 4;
		public static readonly beatsPerBarMin: number = 1;
		public static readonly beatsPerBarMax: number = 16;
		public static readonly barCountMin: number = 1;
		public static readonly barCountMax: number = 1024;
		public static readonly patternsPerChannelMin: number = 1;
		public static readonly patternsPerChannelMax: number = 64;
		public static readonly instrumentsPerChannelMin: number = 1;
		public static readonly instrumentsPerChannelMax: number = 10;
		public static readonly partNames: ReadonlyArray<string> = ["÷3 (triplets)", "÷4 (standard)", "÷6", "÷8"];
		public static readonly partCounts: ReadonlyArray<number> = [3, 4, 6, 8, 12, 24];
		public static readonly waveNames: ReadonlyArray<string> = ["triangle", "square", "pulse wide", "pulse narrow", "sawtooth", "double saw", "double pulse", "spiky", "plateau"];
		public static readonly waveVolumes: ReadonlyArray<number> = [1.0,         0.5,       0.5,          0.5,          0.65,          0.5,          0.4,         0.4,      0.94];
		public static readonly nesTriangleWave32: Float64Array = (() => {
			// 2A03 triangle is a 32-step staircase. Common lookup table:
			// 15..0, 0..15 (double 0).
			const wave: Float64Array = new Float64Array(32);
			for (let i: number = 0; i < 16; i++) {
				wave[i] = 15 - i;
				wave[16 + i] = i;
			}
			for (let i: number = 0; i < wave.length; i++) {
				wave[i] = (wave[i] / 15.0) * 2.0 - 1.0;
			}
			return wave;
		})();
		public static readonly noiseTypeNames: ReadonlyArray<string> = ["basic noise", "2A03 noise"];
		public static readonly noiseModeNames: ReadonlyArray<string> = ["short", "long"];
		// the "clang" and "buzz" drums are inspired by similar drums in the modded beepbox! :D
		public static readonly drumNames: ReadonlyArray<string> = ["retro", "white", "clang", "buzz", "hollow" /*"tom-tom", "cymbal", "bass"*/];
		public static readonly drumVolumes: ReadonlyArray<number> = [0.25, 1.0, 0.4, 0.3, 1.5 /*1.5, 1.5, 1.5*/];
		public static readonly drumBasePitches: ReadonlyArray<number> = [69, 69, 69, 69, 96 /*96, 90, 126*/];
		public static readonly drumPitchFilterMult: ReadonlyArray<number> = [100.0, 8.0, 100.0, 100.0, 1.0 /*1.0, 1.0, 1.0*/];
		public static readonly drumWaveIsSoft: ReadonlyArray<boolean> = [false, true, false, false, true /*true, true, true*/];
		// Noise waves have too many samples to write by hand, they're generated on-demand by getDrumWave instead.
		private static readonly _drumWaves: Array<Float32Array | null> = [null, null, null, null, null /*null, null, null*/];
		private static readonly _twoA03NoiseWaves: Array<Float32Array | null> = [null, null];
		public static readonly filterNames: ReadonlyArray<string> = ["none", "bright", "medium", "soft", "decay bright", "decay medium", "decay soft"];
		public static readonly filterBases: ReadonlyArray<number> = [0.0, 2.0, 3.5, 5.0, 1.0, 2.5, 4.0];
		public static readonly filterDecays: ReadonlyArray<number> = [0.0, 0.0, 0.0, 0.0, 10.0, 7.0, 4.0];
		public static readonly filterVolumes: ReadonlyArray<number> = [0.2, 0.4, 0.7, 1.0, 0.5, 0.75, 1.0];
		public static readonly transitionNames: ReadonlyArray<string> = ["seamless", "sudden", "smooth", "slide", "portamento"];
		public static readonly effectNames: ReadonlyArray<string> = ["none", "vibrato light", "vibrato delayed", "vibrato heavy", "tremolo light", "tremolo heavy"];
		public static readonly effectVibratos: ReadonlyArray<number> = [0.0, 0.15, 0.3, 0.45, 0.0, 0.0];
		public static readonly effectTremolos: ReadonlyArray<number> = [0.0, 0.0, 0.0, 0.0, 0.25, 0.5];
		public static readonly effectVibratoDelays: ReadonlyArray<number> = [0, 0, 3, 0, 0, 0];
		public static readonly chorusNames: ReadonlyArray<string> = ["union", "shimmer", "hum", "honky tonk", "dissonant", "fifths", "octaves", "bowed", "custom harmony"];
		public static readonly chorusIntervals: ReadonlyArray<number> = [0.0, 0.02, 0.05, 0.1, 0.25, 3.5, 6, 0.02, 0.05];
		public static readonly chorusOffsets: ReadonlyArray<number> = [0.0, 0.0, 0.0, 0.0, 0.0, 3.5, 6, 0.0, 0.0];
		public static readonly chorusVolumes: ReadonlyArray<number> = [0.7, 0.8, 1.0, 1.0, 0.9, 0.9, 0.8, 1.0, 1.0];
		public static readonly chorusSigns: ReadonlyArray<number> = [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0, 1.0];
		public static readonly chorusHarmonizes: ReadonlyArray<boolean> = [false, false, false, false, false, false, false, false, true];
		public static readonly volumeNames: ReadonlyArray<string> = ["loudest", "loud", "medium", "quiet", "quietest", "mute"];
		public static readonly volumeValues: ReadonlyArray<number> = [0.0, 0.5, 1.0, 1.5, 2.0, -1.0];
		// Panning (9-step pan): 0 = hard left, panCenter = center, panMax = hard right.
		public static readonly panMax: number = 8;
		public static readonly panCenter: number = 4;
		// Legacy "Type A" mixing: noise channels use the vanilla BeepBox Type A level.
		public static readonly drumVolumeMult: number = 0.19;
		public static readonly operatorCount: number = 4;
		public static readonly operatorAlgorithmNames: ReadonlyArray<string> = [
			"1←(2 3 4)",
			"1←(2 3←4)",
			"1←2←(3 4)",
			"1←(2 3)←4",
			"1←2←3←4",
			"1←3 2←4",
			"1 2←(3 4)",
			"1 2←3←4",
			"(1 2)←3←4",
			"(1 2)←(3 4)",
			"1 2 3←4",
			"(1 2 3)←4",
			"1 2 3 4",
		];
		public static readonly midiAlgorithmNames: ReadonlyArray<string> = ["1<(2 3 4)", "1<(2 3<4)", "1<2<(3 4)", "1<(2 3)<4", "1<2<3<4", "1<3 2<4", "1 2<(3 4)", "1 2<3<4", "(1 2)<3<4", "(1 2)<(3 4)", "1 2 3<4", "(1 2 3)<4", "1 2 3 4"];
		public static readonly operatorModulatedBy: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>> = [
			[[2, 3, 4], [],     [],  []],
			[[2, 3],    [],     [4], []],
			[[2],       [3, 4], [],  []],
			[[2, 3],    [4],    [4], []],
			[[2],       [3],    [4], []],
			[[3],       [4],    [],  []],
			[[],        [3, 4], [],  []],
			[[],        [3],    [4], []],
			[[3],       [3],    [4], []],
			[[3, 4],    [3, 4], [],  []],
			[[],        [],     [4], []],
			[[4],       [4],    [4], []],
			[[],        [],     [],  []],
		];
		public static readonly operatorAssociatedCarrier: ReadonlyArray<ReadonlyArray<number>> = [
			[1, 1, 1, 1],
			[1, 1, 1, 1],
			[1, 1, 1, 1],
			[1, 1, 1, 1],
			[1, 1, 1, 1],
			[1, 2, 1, 2],
			[1, 2, 2, 2],
			[1, 2, 2, 2],
			[1, 2, 2, 2],
			[1, 2, 2, 2],
			[1, 2, 3, 3],
			[1, 2, 3, 3],
			[1, 2, 3, 4],
		];
		public static readonly operatorCarrierCounts: ReadonlyArray<number> = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 4];
		public static readonly operatorCarrierChorus: ReadonlyArray<number> = [0.0, 0.04, -0.073, 0.091];
		public static readonly operatorAmplitudeMax: number = 15;
		public static readonly operatorFrequencyNames: ReadonlyArray<string> = ["1×", "~1×", "2×", "~2×", "3×", "4×", "5×", "6×", "7×", "8×", "9×", "11×", "13×", "16×", "20×"];
		public static readonly midiFrequencyNames: ReadonlyArray<string> = ["1x", "~1x", "2x", "~2x", "3x", "4x", "5x", "6x", "7x", "8x", "9x", "11x", "13x", "16x", "20x"];
		public static readonly operatorFrequencies: ReadonlyArray<number> =    [ 1.0,   1.0,   2.0,   2.0,  3.0,  4.0,  5.0,  6.0,  7.0,  8.0,  9.0, 11.0, 13.0, 16.0, 20.0];
		public static readonly operatorHzOffsets: ReadonlyArray<number> =      [ 0.0,   1.5,   0.0,  -1.3,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0,  0.0];
		public static readonly operatorAmplitudeSigns: ReadonlyArray<number> = [ 1.0,  -1.0,   1.0,  -1.0,  1.0,  1.0,  1.0,  1.0,  1.0,  1.0,  1.0,  1.0,  1.0,  1.0,  1.0];
		public static readonly operatorEnvelopeNames: ReadonlyArray<string> = ["custom", "steady", "punch", "flare 1", "flare 2", "flare 3", "pluck 1", "pluck 2", "pluck 3", "swell 1", "swell 2", "swell 3", "tremolo1", "tremolo2", "tremolo3"];
		public static readonly operatorEnvelopeType: ReadonlyArray<EnvelopeType> = [EnvelopeType.custom, EnvelopeType.steady, EnvelopeType.punch, EnvelopeType.flare, EnvelopeType.flare, EnvelopeType.flare, EnvelopeType.pluck, EnvelopeType.pluck, EnvelopeType.pluck, EnvelopeType.pluck, EnvelopeType.pluck, EnvelopeType.pluck, EnvelopeType.tremolo, EnvelopeType.tremolo, EnvelopeType.tremolo];
		public static readonly operatorEnvelopeSpeed: ReadonlyArray<number> = [0.0, 0.0, 0.0, 32.0, 8.0, 2.0, 32.0, 8.0, 2.0, 32.0, 8.0, 2.0, 4.0, 2.0, 1.0];
		public static readonly operatorEnvelopeInverted: ReadonlyArray<boolean> = [false, false, false, false, false, false, false, false, false, true, true, true, false, false, false];
		public static readonly operatorFeedbackNames: ReadonlyArray<string> = [
			"1⟲",
			"2⟲",
			"3⟲",
			"4⟲",
			"1⟲ 2⟲",
			"3⟲ 4⟲",
			"1⟲ 2⟲ 3⟲",
			"2⟲ 3⟲ 4⟲",
			"1⟲ 2⟲ 3⟲ 4⟲",
			"1→2",
			"1→3",
			"1→4",
			"2→3",
			"2→4",
			"3→4",
			"1→3 2→4",
			"1→4 2→3",
			"1→2→3→4",
		];
		public static readonly midiFeedbackNames: ReadonlyArray<string> = [
			"1",
			"2",
			"3",
			"4",
			"1 2",
			"3 4",
			"1 2 3",
			"2 3 4",
			"1 2 3 4",
			"1>2",
			"1>3",
			"1>4",
			"2>3",
			"2>4",
			"3>4",
			"1>3 2>4",
			"1>4 2>3",
			"1>2>3>4",
		];
		public static readonly operatorFeedbackIndices: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>> = [
			[[1], [], [], []],
			[[], [2], [], []],
			[[], [], [3], []],
			[[], [], [], [4]],
			[[1], [2], [], []],
			[[], [], [3], [4]],
			[[1], [2], [3], []],
			[[], [2], [3], [4]],
			[[1], [2], [3], [4]],
			[[], [1], [], []],
			[[], [], [1], []],
			[[], [], [], [1]],
			[[], [], [2], []],
			[[], [], [], [2]],
			[[], [], [], [3]],
			[[], [], [1], [2]],
			[[], [], [2], [1]],
			[[], [1], [2], [3]],
		];
		// For pitch channels, we expose a curated set of instrument types in the editor UI.
		// These indices are not guaranteed to match the InstrumentType enum values.
		public static readonly pitchChannelTypeNames: ReadonlyArray<string> = ["chip", "2A03", "VRC6", "FM (expert)"];
		public static readonly pitchChannelTypeValues: ReadonlyArray<InstrumentType> = [InstrumentType.chip, InstrumentType.pulse, InstrumentType.vrc6, InstrumentType.fm];
		
		// For JSON import/export, these names correspond directly to InstrumentType enum values.
		public static readonly instrumentTypeNames: ReadonlyArray<string> = ["chip", "FM", "noise", "pulse", "vrc6"];
		public static readonly pitchChannelColorsDim: ReadonlyArray<string>    = ["#0099a1", "#a1a100", "#c75000", "#00a100", "#d020d0", "#7777b0", "#2b5fd0", "#00995f", "#b08a00", "#b25915", "#a1005f", "#7a3fb0"];
		public static readonly pitchChannelColorsBright: ReadonlyArray<string> = ["#25f3ff", "#ffff25", "#ff9752", "#50ff50", "#ff90ff", "#a0a0ff", "#5c8cff", "#00ff9f", "#ffbf00", "#ff7f2a", "#ff3fb8", "#c26afc"];
		public static readonly pitchNoteColorsDim: ReadonlyArray<string>       = ["#00bdc7", "#c7c700", "#ff771c", "#00c700", "#e040e0", "#8888d0", "#3b6fe0", "#00c77a", "#d6a300", "#d86a20", "#d0107f", "#9b55d6"];
		public static readonly pitchNoteColorsBright: ReadonlyArray<string>    = ["#92f9ff", "#ffff92", "#ffcdab", "#a0ffa0", "#ffc0ff", "#d0d0ff", "#a8c2ff", "#a0ffd8", "#ffe08a", "#ffc090", "#ff99d6", "#e2bfff"];
		public static readonly drumChannelColorsDim: ReadonlyArray<string>    = ["#6f6f6f", "#996633", "#991010", "#5869bd"];
		public static readonly drumChannelColorsBright: ReadonlyArray<string> = ["#aaaaaa", "#ddaa77", "#ff4040", "#8f9dff"];
		public static readonly drumNoteColorsDim: ReadonlyArray<string>       = ["#aaaaaa", "#cc9966", "#cc3333", "#7080d0"];
		public static readonly drumNoteColorsBright: ReadonlyArray<string>    = ["#eeeeee", "#f0d0bb", "#ff9a9a", "#c4cbff"];
		public static readonly midiPitchChannelNames: ReadonlyArray<string> = ["cyan channel", "yellow channel", "orange channel", "green channel", "purple channel", "blue channel", "royal blue channel", "mint channel", "amber channel", "rust channel", "magenta channel", "violet channel"];
		public static readonly midiDrumChannelNames: ReadonlyArray<string> = ["gray channel", "brown channel", "red channel", "periwinkle channel"];
		public static readonly midiSustainInstruments: number[] = [
			0x47, // triangle -> clarinet
			0x50, // square -> square wave
			0x46, // pulse wide -> bassoon
			0x44, // pulse narrow -> oboe
			0x51, // sawtooth -> sawtooth wave
			0x51, // double saw -> sawtooth wave
			0x51, // double pulse -> sawtooth wave
			0x51, // spiky -> sawtooth wave
			0x4A, // plateau -> recorder
		];
		public static readonly midiDecayInstruments: number[] = [
			0x2E, // triangle -> harp
			0x2E, // square -> harp
			0x06, // pulse wide -> harpsichord
			0x18, // pulse narrow -> nylon guitar
			0x19, // sawtooth -> steel guitar
			0x19, // double saw -> steel guitar
			0x6A, // double pulse -> shamisen
			0x6A, // spiky -> shamisen
			0x21, // plateau -> fingered bass
		];
		public static readonly drumInterval: number = 6;
		public static readonly drumCount: number = 16;
		public static readonly pitchCount: number = 37;
		public static readonly maxPitch: number = 84;
		// Number of octaves spanned by the pitch range (0..maxPitch), used by the piano roll zoom.
		public static readonly pitchOctaves: number = 7;
		public static readonly pitchChannelCountMin: number = 1;
		public static readonly pitchChannelCountMax: number = 12;
		public static readonly drumChannelCountMin: number = 0;
		public static readonly drumChannelCountMax: number = 4;
		public static readonly waves: ReadonlyArray<Float64Array> = [
			Config._centerWave([1.0/15.0, 3.0/15.0, 5.0/15.0, 7.0/15.0, 9.0/15.0, 11.0/15.0, 13.0/15.0, 15.0/15.0, 15.0/15.0, 13.0/15.0, 11.0/15.0, 9.0/15.0, 7.0/15.0, 5.0/15.0, 3.0/15.0, 1.0/15.0, -1.0/15.0, -3.0/15.0, -5.0/15.0, -7.0/15.0, -9.0/15.0, -11.0/15.0, -13.0/15.0, -15.0/15.0, -15.0/15.0, -13.0/15.0, -11.0/15.0, -9.0/15.0, -7.0/15.0, -5.0/15.0, -3.0/15.0, -1.0/15.0]),
			Config._centerWave([1.0, -1.0]),
			Config._centerWave([1.0, -1.0, -1.0, -1.0]),
			Config._centerWave([1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0]),
			Config._centerWave([1.0/31.0, 3.0/31.0, 5.0/31.0, 7.0/31.0, 9.0/31.0, 11.0/31.0, 13.0/31.0, 15.0/31.0, 17.0/31.0, 19.0/31.0, 21.0/31.0, 23.0/31.0, 25.0/31.0, 27.0/31.0, 29.0/31.0, 31.0/31.0, -31.0/31.0, -29.0/31.0, -27.0/31.0, -25.0/31.0, -23.0/31.0, -21.0/31.0, -19.0/31.0, -17.0/31.0, -15.0/31.0, -13.0/31.0, -11.0/31.0, -9.0/31.0, -7.0/31.0, -5.0/31.0, -3.0/31.0, -1.0/31.0]),
			Config._centerWave([0.0, -0.2, -0.4, -0.6, -0.8, -1.0, 1.0, -0.8, -0.6, -0.4, -0.2, 1.0, 0.8, 0.6, 0.4, 0.2]),
			Config._centerWave([1.0, 1.0, 1.0, 1.0, 1.0, -1.0, -1.0, -1.0, 1.0, 1.0, 1.0, 1.0, -1.0, -1.0, -1.0, -1.0]),
			Config._centerWave([1.0, -1.0, 1.0, -1.0, 1.0, 0.0]),
			Config._centerWave([0.0, 0.2, 0.4, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0.4, 0.2, 0.0, -0.2, -0.4, -0.5, -0.6, -0.7, -0.8, -0.85, -0.9, -0.95, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -0.95, -0.9, -0.85, -0.8, -0.7, -0.6, -0.5, -0.4, -0.2]),
		];
		
		public static readonly pulseWidthRange: number = 4;
		public static readonly vrc6PulseWidthRange: number = 8;
		public static readonly pulseVolumeRange: number = 16;
		public static readonly pulseVolumeMax: number = Config.pulseVolumeRange - 1;
		public static readonly pulsePitchRange: number = 17; // 17 levels: -1..+1 semitone in 1/8 steps.
		public static readonly pulsePitchCenter: number = 8;
		public static readonly pulseHiPitchRange: number = 25; // 25 levels: -12..+12 semitones.
		public static readonly pulseHiPitchCenter: number = 12;
		public static readonly pulseTickMsOptions: ReadonlyArray<number> = [2,3,4,5,6,7,8,9,10,12,13,14,15,16,17,18,19,20];
		public static readonly pulseTickMsDefault: number = 16;
		public static readonly pulseTickDefaultIndex: number = Config.pulseTickMsOptions.indexOf(Config.pulseTickMsDefault);
		public static readonly pulseStepRate: number = 16; // steps per beat
		public static readonly pulseStepsMax: number = 64;
		public static readonly pulseStepsMaxLegacy: number = 12;
		public static readonly pulseSequenceLengthLegacy: number = 16;
		public static readonly pulseVolumeBoost: number = 5;
		public static readonly pulseTriangleVolumeBoost: number = 0.8;
		public static readonly nesCpuFrequencyHz: number = 1789773; // NTSC 2A03 CPU clock.
		public static readonly twoA03NoisePeriods: ReadonlyArray<number> = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068];
		private static readonly _pulseWaves: Array<Float64Array | null> = (() => {
			const waves: Array<Float64Array | null> = [];
			for (let i: number = 0; i < Config.pulseWidthRange; i++) waves[i] = null;
			return waves;
		})();
		
		public static readonly vrc6SawWave: Float64Array = (() => {
			// Approximate VRC6 saw as a 14-step rising staircase, centered and normalized.
			// This focuses on waveform generation shape (not hardware clocking/volume units).
			const steps: number = 14;
			const length: number = 64;
			const samples: number[] = [];
			for (let i: number = 0; i < length; i++) {
				const step: number = Math.min(steps - 1, Math.floor(i * steps / length));
				const v: number = (step / (steps - 1)) * 2.0 - 1.0;
				samples[i] = v;
			}
			const wave: Float64Array = Config._centerWave(samples);
			let peak: number = 0.0;
			for (let i: number = 0; i < wave.length; i++) peak = Math.max(peak, Math.abs(wave[i]));
			if (peak > 0.0) {
				for (let i: number = 0; i < wave.length; i++) wave[i] /= peak;
			}
			return wave;
		})();
		private static readonly _vrc6PulseWaves: Array<Float64Array | null> = (() => {
			const waves: Array<Float64Array | null> = [];
			for (let i: number = 0; i < Config.vrc6PulseWidthRange; i++) waves[i] = null;
			return waves;
		})();
		
		public static isPulseLikeInstrumentType(type: InstrumentType): boolean {
			return type == InstrumentType.pulse || type == InstrumentType.vrc6;
		}
		
		public static getPulseWidthRangeForInstrumentType(type: InstrumentType): number {
			return (type == InstrumentType.vrc6) ? Config.vrc6PulseWidthRange : Config.pulseWidthRange;
		}
		
		public static getPulseWidthRatioForInstrumentType(type: InstrumentType, pulseWidth: number): number {
			return (type == InstrumentType.vrc6)
				? Config.getVrc6PulseWidthRatio(pulseWidth)
				: Config.getPulseWidthRatio(pulseWidth);
		}
		
		public static getPulseWaveForInstrumentType(type: InstrumentType, pulseWidth: number): Float64Array {
			return (type == InstrumentType.vrc6)
				? Config.getVrc6PulseWave(pulseWidth)
				: Config.getPulseWave(pulseWidth);
		}
		
		public static getPulseWidthRatio(pulseWidth: number): number {
			// Stepped mapping: 0..(range-1) -> duty cycle ratio.
			// (Requested steps): 12.5%, 25%, 50%, 75%.
			const index: number = Math.max(0, Math.min(Config.pulseWidthRange - 1, pulseWidth | 0));
			return [0.125, 0.25, 0.5, 0.75][index];
		}
		
		public static getVrc6PulseWidthRatio(pulseWidth: number): number {
			// VRC6 supports 8 duty cycle steps.
			// Map indices 0..7 to 1/16..8/16.
			const index: number = Math.max(0, Math.min(Config.vrc6PulseWidthRange - 1, pulseWidth | 0));
			return (index + 1) / 16;
		}
		
		public static getPulseWave(pulseWidth: number): Float64Array {
			const index: number = Math.max(0, Math.min(Config.pulseWidthRange - 1, pulseWidth | 0));
			let wave: Float64Array | null = Config._pulseWaves[index];
			if (wave == null) {
				const duty: number = Config.getPulseWidthRatio(index);
				const length: number = 64;
				const samples: number[] = [];
				for (let i: number = 0; i < length; i++) {
					samples[i] = (i / length < duty) ? 1.0 : -1.0;
				}
				wave = Config._centerWave(samples);
				
				let peak: number = 0.0;
				for (let i: number = 0; i < wave.length; i++) peak = Math.max(peak, Math.abs(wave[i]));
				if (peak > 0.0) {
					for (let i: number = 0; i < wave.length; i++) wave[i] /= peak;
				}
				
				Config._pulseWaves[index] = wave;
			}
			return wave;
		}
		
		public static getVrc6PulseWave(pulseWidth: number): Float64Array {
			const index: number = Math.max(0, Math.min(Config.vrc6PulseWidthRange - 1, pulseWidth | 0));
			let wave: Float64Array | null = Config._vrc6PulseWaves[index];
			if (wave == null) {
				const duty: number = Config.getVrc6PulseWidthRatio(index);
				const length: number = 64;
				const samples: number[] = [];
				// VRC6 pulse polarity is inverted relative to 2A03 pulse.
				for (let i: number = 0; i < length; i++) {
					samples[i] = (i / length < duty) ? -1.0 : 1.0;
				}
				wave = Config._centerWave(samples);
				
				let peak: number = 0.0;
				for (let i: number = 0; i < wave.length; i++) peak = Math.max(peak, Math.abs(wave[i]));
				if (peak > 0.0) {
					for (let i: number = 0; i < wave.length; i++) wave[i] /= peak;
				}
				
				Config._vrc6PulseWaves[index] = wave;
			}
			return wave;
		}
		public static readonly sineWaveLength: number = 1 << 8; // 256
		public static readonly sineWaveMask: number = Config.sineWaveLength - 1;
		public static readonly sineWave: Float64Array = Config.generateSineWave();
		
		private static _centerWave(wave: Array<number>): Float64Array {
			let sum: number = 0.0;
			for (let i: number = 0; i < wave.length; i++) sum += wave[i];
			const average: number = sum / wave.length;
			for (let i: number = 0; i < wave.length; i++) wave[i] -= average;
			return new Float64Array(wave);
		}
		
		public static getDrumWave(index: number): Float32Array {
			let wave: Float32Array | null = Config._drumWaves[index];
			if (wave == null) {
				wave = new Float32Array(32768);
				Config._drumWaves[index] = wave;
				
				if (index == 0) {
					// The "retro" drum uses a "Linear Feedback Shift Register" similar to the NES noise channel.
					let drumBuffer: number = 1;
					for (let i: number = 0; i < 32768; i++) {
						wave[i] = (drumBuffer & 1) * 2.0 - 1.0;
						let newBuffer: number = drumBuffer >> 1;
						if (((drumBuffer + newBuffer) & 1) == 1) {
							newBuffer += 1 << 14;
						}
						drumBuffer = newBuffer;
					}
				} else if (index == 1) {
					// White noise is just random values for each sample.
					for (let i: number = 0; i < 32768; i++) {
						wave[i] = Math.random() * 2.0 - 1.0;
					}
				} else if (index == 2) {
					// The "clang" drums are inspired by similar drums in the modded beepbox! :D
                    let drumBuffer: number = 1;
					for (let i: number = 0; i < 32768; i++) {
                        wave[i] = (drumBuffer & 1) * 2.0 - 1.0;
						let newBuffer: number = drumBuffer >> 1;
                        if (((drumBuffer + newBuffer) & 1) == 1) {
                            newBuffer += 2 << 14;
                        }
                        drumBuffer = newBuffer;
                    }
                } else if (index == 3) {
					// The "buzz" drums are inspired by similar drums in the modded beepbox! :D
                    let drumBuffer: number = 1;
					for (let i: number = 0; i < 32768; i++) {
                        wave[i] = (drumBuffer & 1) * 2.0 - 1.0;
						let newBuffer: number = drumBuffer >> 1;
                        if (((drumBuffer + newBuffer) & 1) == 1) {
                            newBuffer += 10 << 2;
                        }
                        drumBuffer = newBuffer;
                    }
				} else if (index == 4) {
					// "hollow" drums, designed in frequency space and then converted via FFT:
					Config.drawNoiseSpectrum(wave, 10, 11, 1, 1, 0);
					Config.drawNoiseSpectrum(wave, 11, 14, -2, -2, 0);
					inverseRealFourierTransform(wave);
					scaleElementsByFactor(wave, 1.0 / Math.sqrt(wave.length));
				/*
				} else if (index == 5) {
					// "tom-tom" drums, designed in frequency space and then converted via FFT:
					Config.drawNoiseSpectrum(wave, 10, 14, 0, -4, 0);
					inverseRealFourierTransform(wave);
					scaleElementsByFactor(wave, 1.0 / Math.sqrt(wave.length));
				} else if (index == 6) {
					// "cymbal" drums, designed in frequency space and then converted via FFT:
					Config.drawNoiseSpectrum(wave, 9, 9.4, -1, -1, -0.5);
					Config.drawNoiseSpectrum(wave, 9.7, 10, -1, -1, -0.5);
					Config.drawNoiseSpectrum(wave, 10.3, 10.6, -1, -1, -0.5);
					Config.drawNoiseSpectrum(wave, 10.9, 11.1, -1, -1, -0.5);
					Config.drawNoiseSpectrum(wave, 11.3, 11.4, 0, 0, -0.5);
					Config.drawNoiseSpectrum(wave, 11.5, 11.7, 1.5, 1.5, -0.5);
					Config.drawNoiseSpectrum(wave, 11.7, 12, -1, -1, -0.5);
					Config.drawNoiseSpectrum(wave, 12, 12.1, 2, 2, -0.5);
					Config.drawNoiseSpectrum(wave, 12.1, 12.6, 0, 2, -0.5);
					Config.drawNoiseSpectrum(wave, 12.6, 13, 0, 0, -0.5);
					Config.drawNoiseSpectrum(wave, 13, 14, 1, -3, -0.5);
					inverseRealFourierTransform(wave);
					scaleElementsByFactor(wave, 1.0 / Math.sqrt(wave.length));
				} else if (index == 7) {
					// "bass" drums, designed in frequency space and then converted via FFT:
					Config.drawNoiseSpectrum(wave, 7, 8, -2, 4, 0);
					Config.drawNoiseSpectrum(wave, 8, 9, 4, -2, 0);
					Config.drawNoiseSpectrum(wave, 9, 14, -2, -6, 0);
					inverseRealFourierTransform(wave);
					scaleElementsByFactor(wave, 1.0 / Math.sqrt(wave.length));
				*/
				} else {
					throw new Error("Unrecognized drum index: " + index);
				}
			}
			
			return wave;
		}

		public static getNoiseWave(instrument: Instrument): Float32Array {
			if (instrument.noiseType == NoiseType.twoA03) {
				return Config.get2A03NoiseWave(instrument.noiseMode);
			}
			return Config.getDrumWave(instrument.wave);
		}

		public static get2A03NoiseWave(mode: number): Float32Array {
			const index: number = Math.max(0, Math.min(descriptor("noise_mode").labels.length - 1, mode | 0));
			let wave: Float32Array | null = Config._twoA03NoiseWaves[index];
			if (wave == null) {
				wave = new Float32Array(32768);
				Config._twoA03NoiseWaves[index] = wave;
				const tap: number = (index == 0) ? 6 : 1;
				let shiftRegister: number = 1;
				for (let i: number = 0; i < wave.length; i++) {
					wave[i] = (shiftRegister & 1) * 2.0 - 1.0;
					const feedback: number = ((shiftRegister & 1) ^ ((shiftRegister >> tap) & 1));
					shiftRegister = (shiftRegister >> 1) | (feedback << 14);
				}
			}
			return wave;
		}

		public static get2A03NoiseHz(periodIndex: number): number {
			const index: number = Math.max(0, Math.min(Config.twoA03NoisePeriods.length - 1, periodIndex | 0));
			return Config.nesCpuFrequencyHz / Config.twoA03NoisePeriods[index];
		}
		
		private static drawNoiseSpectrum(wave: Float32Array, lowOctave: number, highOctave: number, lowPower: number, highPower: number, overalSlope: number): void {
			const referenceOctave: number = 11;
			const referenceIndex: number = 1 << referenceOctave;
			const lowIndex: number = Math.pow(2, lowOctave) | 0;
			const highIndex: number = Math.pow(2, highOctave) | 0;
			const log2: number = Math.log(2);
			for (let i: number = lowIndex; i < highIndex; i++) {
				let amplitude: number = Math.pow(2, lowPower + (highPower - lowPower) * (Math.log(i) / log2 - lowOctave) / (highOctave - lowOctave));
				amplitude *= Math.pow(i / referenceIndex, overalSlope);
				const radians: number = Math.random() * Math.PI * 2.0;
				wave[i] = Math.cos(radians) * amplitude;
				wave[32768 - i] = Math.sin(radians) * amplitude;
			}
		}
		
		private static generateSineWave(): Float64Array {
			const wave: Float64Array = new Float64Array(Config.sineWaveLength + 1);
			for (let i: number = 0; i < Config.sineWaveLength + 1; i++) {
				wave[i] = Math.sin(i * Math.PI * 2.0 / Config.sineWaveLength);
			}
			return wave;
		}
	}
	
	const enum CharCode {
		SPACE = 32,
		HASH = 35,
		PERCENT = 37,
		AMPERSAND = 38,
		PLUS = 43,
		DASH = 45,
		DOT = 46,
		NUM_0 = 48,
		NUM_1 = 49,
		NUM_2 = 50,
		NUM_3 = 51,
		NUM_4 = 52,
		NUM_5 = 53,
		NUM_6 = 54,
		NUM_7 = 55,
		NUM_8 = 56,
		NUM_9 = 57,
		EQUALS = 61,
		A =  65,
		B =  66,
		C =  67,
		D =  68,
		E =  69,
		F =  70,
		G =  71,
		H =  72,
		I =  73,
		J =  74,
		K =  75,
		L =  76,
		M =  77,
		N =  78,
		O =  79,
		P =  80,
		Q =  81,
		R =  82,
		S =  83,
		T =  84,
		U =  85,
		V =  86,
		W =  87,
		X =  88,
		Y =  89,
		Z =  90,
		UNDERSCORE = 95,
		a =  97,
		b =  98,
		c =  99,
		d = 100,
		e = 101,
		f = 102,
		g = 103,
		h = 104,
		i = 105,
		j = 106,
		k = 107,
		l = 108,
		m = 109,
		n = 110,
		o = 111,
		p = 112,
		q = 113,
		r = 114,
		s = 115,
		t = 116,
		u = 117,
		v = 118,
		w = 119,
		x = 120,
		y = 121,
		z = 122,
		LEFT_CURLY_BRACE = 123,
		RIGHT_CURLY_BRACE = 125,
	}
	
	const enum SongTagCode {
		beatCount = CharCode.a,
		bars = CharCode.b,
		effect = CharCode.c,
		transition = CharCode.d,
		loopEnd = CharCode.e,
		filter = CharCode.f,
		barCount = CharCode.g,
		chorus = CharCode.h,
		instrumentCount = CharCode.i,
		patternCount = CharCode.j,
		key = CharCode.k,
		loopStart = CharCode.l,
		reverb = CharCode.m,
		channelCount = CharCode.n,
		channelOctave = CharCode.o,
		patterns = CharCode.p,
		
		rhythm = CharCode.r,
		scale = CharCode.s,
		tempo = CharCode.t,
		
		pulseNesAccurate = CharCode.q,
		noiseType = CharCode.N,
		noiseMode = CharCode.O,
		pulseWaveform = CharCode.C,
		volume = CharCode.v,
		wave = CharCode.w,
		pulseSequence = CharCode.x,
		pulseSteps = CharCode.y,
		pulseVolumeSteps = CharCode.u,
		pulseVolumeSequence = CharCode.z,
		pulsePitchSteps = CharCode.D,
		pulsePitchSequence = CharCode.G,
		pulseDutyTick = CharCode.H,
		pulseVolumeTick = CharCode.I,
		pulsePitchTick = CharCode.J,
		pulseHiPitchSteps = CharCode.K,
		pulseHiPitchSequence = CharCode.L,
		pulseHiPitchTick = CharCode.M,
		
		algorithm = CharCode.A,
		feedbackAmplitude = CharCode.B,
		operatorEnvelopes = CharCode.E,
		feedbackType = CharCode.F,
		operatorAmplitudes = CharCode.P,
		operatorFrequencies = CharCode.Q,
		startInstrument = CharCode.T,
		feedbackEnvelope = CharCode.V,
		pan = CharCode.Y,
		mute = CharCode.U,
	}
	
	class BitFieldReader {
		private _bits: number[] = [];
		private _readIndex: number = 0;
		
		constructor(base64CharCodeToInt: ReadonlyArray<number>, source: string, startIndex: number, stopIndex: number) {
			for (let i: number = startIndex; i < stopIndex; i++) {
				const value: number = base64CharCodeToInt[source.charCodeAt(i)];
				this._bits.push((value >> 5) & 0x1);
				this._bits.push((value >> 4) & 0x1);
				this._bits.push((value >> 3) & 0x1);
				this._bits.push((value >> 2) & 0x1);
				this._bits.push((value >> 1) & 0x1);
				this._bits.push( value       & 0x1);
			}
		}
		
		public read(bitCount: number): number {
			let result: number = 0;
			while (bitCount > 0) {
				result = result << 1;
				result += this._bits[this._readIndex++];
				bitCount--;
			}
			return result;
		}
		
		public readLongTail(minValue: number, minBits: number): number {
			let result: number = minValue;
			let numBits: number = minBits;
			while (this._bits[this._readIndex++]) {
				result += 1 << numBits;
				numBits++;
			}
			while (numBits > 0) {
				numBits--;
				if (this._bits[this._readIndex++]) {
					result += 1 << numBits;
				}
			}
			return result;
		}
		
		public readPartDuration(): number {
			return this.readLongTail(1, 2);
		}
		
		public readPinCount(): number {
			return this.readLongTail(1, 0);
		}
		
		public readPitchInterval(): number {
			if (this.read(1)) {
				return -this.readLongTail(1, 3);
			} else {
				return this.readLongTail(1, 3);
			}
		}
	}
	
	class BitFieldWriter {
		private _bits: number[] = [];
		
		public write(bitCount: number, value: number): void {
			bitCount--;
			while (bitCount >= 0) {
				this._bits.push((value >>> bitCount) & 1);
				bitCount--;
			}
		}
		
		public writeLongTail(minValue: number, minBits: number, value: number): void {
			if (value < minValue) throw new Error("value out of bounds");
			value -= minValue;
			let numBits: number = minBits;
			while (value >= (1 << numBits)) {
				this._bits.push(1);
				value -= 1 << numBits;
				numBits++;
			}
			this._bits.push(0);
			while (numBits > 0) {
				numBits--;
				this._bits.push((value >>> numBits) & 1);
			}
		}
		
		public writePartDuration(value: number): void {
			this.writeLongTail(1, 2, value);
		}
		
		public writePinCount(value: number): void {
			this.writeLongTail(1, 0, value);
		}
		
		public writePitchInterval(value: number): void {
			if (value < 0) {
				this.write(1, 1); // sign
				this.writeLongTail(1, 3, -value);
			} else {
				this.write(1, 0); // sign
				this.writeLongTail(1, 3, value);
			}
		}
		
		// Appends in place: copying the whole array per call made encoding quadratic in song size.
		public concat(other: BitFieldWriter): void {
			const bits = this._bits, add = other._bits;
			for (let i = 0; i < add.length; i++) bits.push(add[i]);
		}
		
		public encodeBase64(base64IntToCharCode: ReadonlyArray<number>, buffer: number[]): number[] {
			for (let i: number = 0; i < this._bits.length; i += 6) {
				const value: number = (this._bits[i] << 5) | (this._bits[i+1] << 4) | (this._bits[i+2] << 3) | (this._bits[i+3] << 2) | (this._bits[i+4] << 1) | this._bits[i+5];
				buffer.push(base64IntToCharCode[value]);
			}
			return buffer;
		}
		
		public lengthBase64(): number {
			return Math.ceil(this._bits.length / 6);
		}
	}
	
	export interface NotePin {
		interval: number;
		time: number;
		volume: number;
	}
	
	export function makeNotePin(interval: number, time: number, volume: number): NotePin {
		return {interval: interval, time: time, volume: volume};
	}
	
	export interface Note {
        continuesLastPattern?: boolean;
        instrument?: number;
		pitches: number[];
		pins: NotePin[];
		start: number;
		end: number;
	}
	
	export function makeNote(pitch: number, start: number, end: number, volume: number, fadeout: boolean = false) {
		return {
			pitches: [pitch],
			pins: [makeNotePin(0, 0, volume), makeNotePin(0, end - start, fadeout ? 0 : volume)],
			start: start,
			end: end,
		};
	}
	
	export class Pattern {
		public notes: Note[] = [];
		public instrument: number = 0;
		
		public cloneNotes(): Note[] {
			const result: Note[] = [];
			for (const oldNote of this.notes) {
				const newNote: Note = makeNote(-1, oldNote.start, oldNote.end, 3);
				newNote.continuesLastPattern = oldNote.continuesLastPattern;
                newNote.pitches = oldNote.pitches.concat();
				newNote.pins = [];
				for (const oldPin of oldNote.pins) {
					newNote.pins.push(makeNotePin(oldPin.interval, oldPin.time, oldPin.volume));
				}
				result.push(newNote);
			}
			return result;
		}
		
		public reset(): void {
			this.notes.length = 0;
			this.instrument = 0;
		}
	}
	
	export class Operator {
		public frequency: number = 0;
		public amplitude: number = 0;
		public envelope: number = 0;
		
		constructor(index: number) {
			this.reset(index);
		}
		
		public reset(index: number): void {
			this.frequency = 0;
			this.amplitude = (index <= 1) ? Config.operatorAmplitudeMax : 0;
			this.envelope = (index == 0) ? 0 : 1;
		}
		
		public copy(other: Operator): void {
			this.frequency = other.frequency;
			this.amplitude = other.amplitude;
			this.envelope = other.envelope;
		}
	}
	
	export class Instrument {
		public type: InstrumentType = 0;
		public wave: number = 1;
		public noiseType: NoiseType = NoiseType.basic;
		public noiseMode: number = 1;
		// 0 = pulse, 1 = triangle (2A03 triangle-style 32-step staircase)
		public pulseWaveform: number = 0;
		public pulseSteps: number = Config.pulseStepsMax;
		public pulseVolumeSteps: number = Config.pulseStepsMax;
		public pulsePitchSteps: number = Config.pulseStepsMax;
		public pulseHiPitchSteps: number = Config.pulseStepsMax;
		public pulseDutyTick: number = Config.pulseTickDefaultIndex;
		public pulseVolumeTick: number = Config.pulseTickDefaultIndex;
		public pulsePitchTick: number = Config.pulseTickDefaultIndex;
		public pulseHiPitchTick: number = Config.pulseTickDefaultIndex;
		public pulseNesAccurate: boolean = false;
		public readonly pulseSequence: number[] = [];
		public readonly pulseVolumeSequence: number[] = [];
		public readonly pulsePitchSequence: number[] = [];
		public readonly pulseHiPitchSequence: number[] = [];
		public filter: number = 1;
		public transition: number = 1;
		public effect: number = 0;
		public chorus: number = 0;
		public volume: number = 0;
		public pan: number = Config.panCenter;
		// per-instrument mute (also used by "solo").
		public muted: boolean = false;
		public algorithm: number = 0;
		public feedbackType: number = 0;
		public feedbackAmplitude: number = 0;
		public feedbackEnvelope: number = 1;
		public readonly operators: Operator[] = [];
		
		private _cachedChip: { wave: number; filter: number; chorus: number; effect: number; volume: number; transition: number } | null = null;
		private _cachedPulse: { wave: number; pulseWaveform: number; pulseSteps: number; pulseVolumeSteps: number; pulsePitchSteps: number; pulseHiPitchSteps: number; pulseDutyTick: number; pulseVolumeTick: number; pulsePitchTick: number; pulseHiPitchTick: number; pulseNesAccurate: boolean; pulseSequence: number[]; pulseVolumeSequence: number[]; pulsePitchSequence: number[]; pulseHiPitchSequence: number[]; volume: number; filter: number; chorus: number; effect: number; transition: number } | null = null;
		private _cachedVrc6: { wave: number; pulseWaveform: number; pulseSteps: number; pulseVolumeSteps: number; pulsePitchSteps: number; pulseHiPitchSteps: number; pulseDutyTick: number; pulseVolumeTick: number; pulsePitchTick: number; pulseHiPitchTick: number; pulseNesAccurate: boolean; pulseSequence: number[]; pulseVolumeSequence: number[]; pulsePitchSequence: number[]; pulseHiPitchSequence: number[]; volume: number; filter: number; chorus: number; effect: number; transition: number } | null = null;
		private _cachedFm: { wave: number; transition: number; effect: number; volume: number; algorithm: number; feedbackType: number; feedbackAmplitude: number; feedbackEnvelope: number; operators: { frequency: number; amplitude: number; envelope: number }[] } | null = null;
		private _cachedNoise: { wave: number; noiseType: NoiseType; noiseMode: number; pulseNesAccurate: boolean; transition: number; effect: number; volume: number } | null = null;
		
		constructor() {
			for (let i = 0; i < Config.operatorCount; i++) {
				this.operators.push(new Operator(i));
			}
			for (let i: number = 0; i < Config.pulseStepsMax; i++) {
				this.pulseSequence[i] = Config.pulseWidthRange - 1;
				this.pulseVolumeSequence[i] = Config.pulseVolumeMax;
				this.pulsePitchSequence[i] = Config.pulsePitchCenter;
				this.pulseHiPitchSequence[i] = Config.pulseHiPitchCenter;
			}
			this.pulseVolumeSteps = Config.pulseStepsMax;
			this.pulsePitchSteps = Config.pulseStepsMax;
			this.pulseHiPitchSteps = Config.pulseStepsMax;
			this.pulseDutyTick = Config.pulseTickDefaultIndex;
			this.pulseVolumeTick = Config.pulseTickDefaultIndex;
			this.pulsePitchTick = Config.pulseTickDefaultIndex;
			this.pulseHiPitchTick = Config.pulseTickDefaultIndex;
			this.pulseNesAccurate = false;
		}
		
		public reset(): void {
			this.type = 0;
			this.wave = 1;
			this.noiseType = NoiseType.basic;
			this.noiseMode = 1;
			this.pulseWaveform = 0;
			this.pulseSteps = Config.pulseStepsMax;
			this.pulseVolumeSteps = Config.pulseStepsMax;
			this.pulsePitchSteps = Config.pulseStepsMax;
			this.pulseHiPitchSteps = Config.pulseStepsMax;
			this.pulseDutyTick = Config.pulseTickDefaultIndex;
			this.pulseVolumeTick = Config.pulseTickDefaultIndex;
			this.pulsePitchTick = Config.pulseTickDefaultIndex;
			this.pulseHiPitchTick = Config.pulseTickDefaultIndex;
			this.pulseNesAccurate = false;
			for (let i: number = 0; i < this.pulseSequence.length; i++) {
				this.pulseSequence[i] = Config.pulseWidthRange - 1;
				this.pulseVolumeSequence[i] = Config.pulseVolumeMax;
				this.pulsePitchSequence[i] = Config.pulsePitchCenter;
				this.pulseHiPitchSequence[i] = Config.pulseHiPitchCenter;
			}
			this.filter = 1;
			this.transition = 1;
			this.effect = 0;
			this.chorus = 0;
			this.volume = 0;
			this.pan = Config.panCenter;
			this.muted = false;
			this.algorithm = 0;
			this.feedbackType = 0;
			this.feedbackAmplitude = 0;
			this.feedbackEnvelope = 1;
			for (let i: number = 0; i < this.operators.length; i++) {
				this.operators[i].reset(i);
			}
			
			this._cachedChip = null;
			this._cachedPulse = null;
			this._cachedVrc6 = null;
			this._cachedFm = null;
			this._cachedNoise = null;
		}
		
		private _cacheCurrentType(): void {
			switch (this.type) {
				case InstrumentType.chip:
					this._cachedChip = {
						wave: this.wave,
						filter: this.filter,
						chorus: this.chorus,
						effect: this.effect,
						volume: this.volume,
						transition: this.transition,
					};
					break;
				case InstrumentType.pulse:
					this._cachedPulse = {
						wave: this.wave,
						pulseWaveform: this.pulseWaveform,
						pulseSteps: this.pulseSteps,
						pulseVolumeSteps: this.pulseVolumeSteps,
						pulsePitchSteps: this.pulsePitchSteps,
						pulseHiPitchSteps: this.pulseHiPitchSteps,
						pulseDutyTick: this.pulseDutyTick,
						pulseVolumeTick: this.pulseVolumeTick,
						pulsePitchTick: this.pulsePitchTick,
						pulseHiPitchTick: this.pulseHiPitchTick,
						pulseNesAccurate: this.pulseNesAccurate,
						pulseSequence: this.pulseSequence.slice(),
						pulseVolumeSequence: this.pulseVolumeSequence.slice(),
						pulsePitchSequence: this.pulsePitchSequence.slice(),
						pulseHiPitchSequence: this.pulseHiPitchSequence.slice(),
						volume: this.volume,
						filter: this.filter,
						chorus: this.chorus,
						effect: this.effect,
						transition: this.transition,
					};
					break;
				case InstrumentType.vrc6:
					this._cachedVrc6 = {
						wave: this.wave,
						pulseWaveform: this.pulseWaveform,
						pulseSteps: this.pulseSteps,
						pulseVolumeSteps: this.pulseVolumeSteps,
						pulsePitchSteps: this.pulsePitchSteps,
						pulseHiPitchSteps: this.pulseHiPitchSteps,
						pulseDutyTick: this.pulseDutyTick,
						pulseVolumeTick: this.pulseVolumeTick,
						pulsePitchTick: this.pulsePitchTick,
						pulseHiPitchTick: this.pulseHiPitchTick,
						pulseNesAccurate: this.pulseNesAccurate,
						pulseSequence: this.pulseSequence.slice(),
						pulseVolumeSequence: this.pulseVolumeSequence.slice(),
						pulsePitchSequence: this.pulsePitchSequence.slice(),
						pulseHiPitchSequence: this.pulseHiPitchSequence.slice(),
						volume: this.volume,
						filter: this.filter,
						chorus: this.chorus,
						effect: this.effect,
						transition: this.transition,
					};
					break;
				case InstrumentType.fm: {
					const ops: { frequency: number; amplitude: number; envelope: number }[] = [];
					for (let i: number = 0; i < this.operators.length; i++) {
						ops.push({frequency: this.operators[i].frequency, amplitude: this.operators[i].amplitude, envelope: this.operators[i].envelope});
					}
					this._cachedFm = {
						wave: this.wave,
						transition: this.transition,
						effect: this.effect,
						volume: this.volume,
						algorithm: this.algorithm,
						feedbackType: this.feedbackType,
						feedbackAmplitude: this.feedbackAmplitude,
						feedbackEnvelope: this.feedbackEnvelope,
						operators: ops,
					};
					break;
				}
				case InstrumentType.noise:
					this._cachedNoise = {wave: this.wave, noiseType: this.noiseType, noiseMode: this.noiseMode, pulseNesAccurate: this.pulseNesAccurate, transition: this.transition, effect: this.effect, volume: this.volume};
					break;
				default:
					break;
			}
		}
		
		private _restoreCachedType(type: InstrumentType): boolean {
			switch (type) {
				case InstrumentType.chip:
					if (this._cachedChip == null) return false;
					this.wave = this._cachedChip.wave;
					this.filter = this._cachedChip.filter;
					this.chorus = this._cachedChip.chorus;
					this.effect = this._cachedChip.effect;
					this.volume = this._cachedChip.volume;
					this.transition = this._cachedChip.transition;
					return true;
				case InstrumentType.pulse:
					if (this._cachedPulse == null) return false;
					this.wave = this._cachedPulse.wave;
					this.pulseWaveform = this._cachedPulse.pulseWaveform | 0;
					this.pulseSteps = this._cachedPulse.pulseSteps;
					this.pulseVolumeSteps = this._cachedPulse.pulseVolumeSteps;
					this.pulsePitchSteps = this._cachedPulse.pulsePitchSteps;
					this.pulseHiPitchSteps = this._cachedPulse.pulseHiPitchSteps;
					this.pulseDutyTick = this._cachedPulse.pulseDutyTick;
					this.pulseVolumeTick = this._cachedPulse.pulseVolumeTick;
					this.pulsePitchTick = this._cachedPulse.pulsePitchTick;
					this.pulseHiPitchTick = this._cachedPulse.pulseHiPitchTick;
					this.pulseNesAccurate = this._cachedPulse.pulseNesAccurate;
					for (let i: number = 0; i < this.pulseSequence.length; i++) {
						this.pulseSequence[i] = this._cachedPulse.pulseSequence[i] | 0;
						this.pulseVolumeSequence[i] = this._cachedPulse.pulseVolumeSequence[i] | 0;
						this.pulsePitchSequence[i] = this._cachedPulse.pulsePitchSequence[i] | 0;
						this.pulseHiPitchSequence[i] = this._cachedPulse.pulseHiPitchSequence[i] | 0;
					}
					this.volume = this._cachedPulse.volume;
					this.filter = this._cachedPulse.filter;
					this.chorus = this._cachedPulse.chorus;
					this.effect = this._cachedPulse.effect;
					this.transition = this._cachedPulse.transition;
					return true;
				case InstrumentType.vrc6:
					if (this._cachedVrc6 == null) return false;
					this.wave = this._cachedVrc6.wave;
					this.pulseWaveform = this._cachedVrc6.pulseWaveform | 0;
					this.pulseSteps = this._cachedVrc6.pulseSteps;
					this.pulseVolumeSteps = this._cachedVrc6.pulseVolumeSteps;
					this.pulsePitchSteps = this._cachedVrc6.pulsePitchSteps;
					this.pulseHiPitchSteps = this._cachedVrc6.pulseHiPitchSteps;
					this.pulseDutyTick = this._cachedVrc6.pulseDutyTick;
					this.pulseVolumeTick = this._cachedVrc6.pulseVolumeTick;
					this.pulsePitchTick = this._cachedVrc6.pulsePitchTick;
					this.pulseHiPitchTick = this._cachedVrc6.pulseHiPitchTick;
					this.pulseNesAccurate = this._cachedVrc6.pulseNesAccurate;
					for (let i: number = 0; i < this.pulseSequence.length; i++) {
						this.pulseSequence[i] = this._cachedVrc6.pulseSequence[i] | 0;
						this.pulseVolumeSequence[i] = this._cachedVrc6.pulseVolumeSequence[i] | 0;
						this.pulsePitchSequence[i] = this._cachedVrc6.pulsePitchSequence[i] | 0;
						this.pulseHiPitchSequence[i] = this._cachedVrc6.pulseHiPitchSequence[i] | 0;
					}
					this.volume = this._cachedVrc6.volume;
					this.filter = this._cachedVrc6.filter;
					this.chorus = this._cachedVrc6.chorus;
					this.effect = this._cachedVrc6.effect;
					this.transition = this._cachedVrc6.transition;
					return true;
				case InstrumentType.fm:
					if (this._cachedFm == null) return false;
					this.wave = this._cachedFm.wave;
					this.transition = this._cachedFm.transition;
					this.effect = this._cachedFm.effect;
					this.volume = this._cachedFm.volume;
					this.algorithm = this._cachedFm.algorithm;
					this.feedbackType = this._cachedFm.feedbackType;
					this.feedbackAmplitude = this._cachedFm.feedbackAmplitude;
					this.feedbackEnvelope = this._cachedFm.feedbackEnvelope;
					for (let i: number = 0; i < this.operators.length; i++) {
						const cached = this._cachedFm.operators[i];
						if (cached != undefined) {
							this.operators[i].frequency = cached.frequency;
							this.operators[i].amplitude = cached.amplitude;
							this.operators[i].envelope = cached.envelope;
						}
					}
					return true;
				case InstrumentType.noise:
					if (this._cachedNoise == null) return false;
					this.wave = this._cachedNoise.wave;
					this.noiseType = this._cachedNoise.noiseType;
					this.noiseMode = this._cachedNoise.noiseMode;
					this.pulseNesAccurate = this._cachedNoise.pulseNesAccurate;
					this.transition = this._cachedNoise.transition;
					this.effect = this._cachedNoise.effect;
					this.volume = this._cachedNoise.volume;
					return true;
				default:
					return false;
			}
		}
		
		public setTypeAndReset(type: InstrumentType): void {
			if (this.type == type) return;
			this._cacheCurrentType();
			this.type = type;
			if (this._restoreCachedType(type)) return;
			
			switch (type) {
				case InstrumentType.chip:
					this.wave = 1;
					this.pulseSteps = Config.pulseStepsMax;
					this.pulseVolumeSteps = Config.pulseStepsMax;
					this.pulsePitchSteps = Config.pulseStepsMax;
					this.pulseHiPitchSteps = Config.pulseStepsMax;
					this.pulseDutyTick = Config.pulseTickDefaultIndex;
					this.pulseVolumeTick = Config.pulseTickDefaultIndex;
					this.pulsePitchTick = Config.pulseTickDefaultIndex;
					this.pulseHiPitchTick = Config.pulseTickDefaultIndex;
					this.pulseNesAccurate = false;
					for (let i: number = 0; i < this.pulseSequence.length; i++) {
						this.pulseSequence[i] = Config.pulseWidthRange - 1;
						this.pulseVolumeSequence[i] = Config.pulseVolumeMax;
						this.pulsePitchSequence[i] = Config.pulsePitchCenter;
						this.pulseHiPitchSequence[i] = Config.pulseHiPitchCenter;
					}
					this.filter = 1;
					this.transition = 1;
					this.effect = 0;
					this.chorus = 0;
					this.volume = 0;
					break;
				case InstrumentType.pulse:
					// Defaults requested for Pulse:
					// - max volume (instrument.volume = 0)
					// - 1 step
					// - lowest duty setting (12.5%)
					this.wave = 0;
					this.pulseSteps = 1;
					this.pulseVolumeSteps = 1;
					this.pulsePitchSteps = 1;
					this.pulseHiPitchSteps = 1;
					this.pulseDutyTick = Config.pulseTickDefaultIndex;
					this.pulseVolumeTick = Config.pulseTickDefaultIndex;
					this.pulsePitchTick = Config.pulseTickDefaultIndex;
					this.pulseHiPitchTick = Config.pulseTickDefaultIndex;
					this.pulseNesAccurate = false;
					for (let i: number = 0; i < this.pulseSequence.length; i++) {
						this.pulseSequence[i] = this.wave;
						this.pulseVolumeSequence[i] = Config.pulseVolumeMax;
						this.pulsePitchSequence[i] = Config.pulsePitchCenter;
						this.pulseHiPitchSequence[i] = Config.pulseHiPitchCenter;
					}
					this.filter = 0;
					this.transition = 1;
					this.effect = 0;
					this.chorus = 0;
					this.volume = 0;
					break;
				case InstrumentType.vrc6:
					// Clone of 2A03 pulse instrument, but with VRC6 duty cycle range/polarity.
					this.wave = 0;
					this.pulseSteps = 1;
					this.pulseVolumeSteps = 1;
					this.pulsePitchSteps = 1;
					this.pulseHiPitchSteps = 1;
					this.pulseDutyTick = Config.pulseTickDefaultIndex;
					this.pulseVolumeTick = Config.pulseTickDefaultIndex;
					this.pulsePitchTick = Config.pulseTickDefaultIndex;
					this.pulseHiPitchTick = Config.pulseTickDefaultIndex;
					this.pulseNesAccurate = false;
					for (let i: number = 0; i < this.pulseSequence.length; i++) {
						this.pulseSequence[i] = this.wave;
						this.pulseVolumeSequence[i] = Config.pulseVolumeMax;
						this.pulsePitchSequence[i] = Config.pulsePitchCenter;
						this.pulseHiPitchSequence[i] = Config.pulseHiPitchCenter;
					}
					this.filter = 0;
					this.transition = 1;
					this.effect = 0;
					this.chorus = 0;
					this.volume = 0;
					break;
				case InstrumentType.fm:
					this.wave = 1;
					this.transition = 1;
					this.volume = 0;
					break;
				case InstrumentType.noise:
					this.wave = 1;
					this.noiseType = NoiseType.basic;
					this.noiseMode = 1;
					this.pulseNesAccurate = false;
					this.transition = 1;
					this.effect = 0;
					this.volume = 0;
					this.algorithm = 0;
					this.feedbackType = 0;
					this.feedbackAmplitude = 0;
					this.feedbackEnvelope = 1;
					for (let i: number = 0; i < this.operators.length; i++) {
						this.operators[i].reset(i);
					}
					break;
			}
		}
		
		public copy(other: Instrument): void {
			this.type = other.type;
			this.wave = other.wave;
			this.noiseType = other.noiseType;
			this.noiseMode = other.noiseMode;
			this.pulseWaveform = other.pulseWaveform;
			this.pulseSteps = other.pulseSteps;
			this.pulseVolumeSteps = other.pulseVolumeSteps;
			this.pulsePitchSteps = other.pulsePitchSteps;
			this.pulseHiPitchSteps = other.pulseHiPitchSteps;
			this.pulseDutyTick = other.pulseDutyTick;
			this.pulseVolumeTick = other.pulseVolumeTick;
			this.pulsePitchTick = other.pulsePitchTick;
			this.pulseHiPitchTick = other.pulseHiPitchTick;
			this.pulseNesAccurate = other.pulseNesAccurate;
			for (let i: number = 0; i < this.pulseSequence.length; i++) {
				this.pulseSequence[i] = other.pulseSequence[i];
				this.pulseVolumeSequence[i] = other.pulseVolumeSequence[i];
				this.pulsePitchSequence[i] = other.pulsePitchSequence[i];
				this.pulseHiPitchSequence[i] = other.pulseHiPitchSequence[i];
			}
			this.filter = other.filter;
			this.transition = other.transition;
			this.effect = other.effect;
			this.chorus = other.chorus;
			this.volume = other.volume;
			this.pan = other.pan;
			this.muted = other.muted;
			this.algorithm = other.algorithm;
			this.feedbackType = other.feedbackType;
			this.feedbackAmplitude = other.feedbackAmplitude;
			this.feedbackEnvelope = other.feedbackEnvelope;
			for (let i: number = 0; i < this.operators.length; i++) {
				this.operators[i].copy(other.operators[i]);
			}
			
			this._cachedChip = other._cachedChip == null ? null : {...other._cachedChip};
			this._cachedPulse = other._cachedPulse == null ? null : {...other._cachedPulse, pulseSequence: other._cachedPulse.pulseSequence.slice(), pulseVolumeSequence: other._cachedPulse.pulseVolumeSequence.slice(), pulsePitchSequence: other._cachedPulse.pulsePitchSequence.slice(), pulseHiPitchSequence: other._cachedPulse.pulseHiPitchSequence.slice()};
			this._cachedVrc6 = other._cachedVrc6 == null ? null : {...other._cachedVrc6, pulseSequence: other._cachedVrc6.pulseSequence.slice(), pulseVolumeSequence: other._cachedVrc6.pulseVolumeSequence.slice(), pulsePitchSequence: other._cachedVrc6.pulsePitchSequence.slice(), pulseHiPitchSequence: other._cachedVrc6.pulseHiPitchSequence.slice()};
			if (other._cachedFm == null) {
				this._cachedFm = null;
			} else {
				this._cachedFm = {
					wave: other._cachedFm.wave,
					transition: other._cachedFm.transition,
					effect: other._cachedFm.effect,
					volume: other._cachedFm.volume,
					algorithm: other._cachedFm.algorithm,
					feedbackType: other._cachedFm.feedbackType,
					feedbackAmplitude: other._cachedFm.feedbackAmplitude,
					feedbackEnvelope: other._cachedFm.feedbackEnvelope,
					operators: other._cachedFm.operators.map(op => ({frequency: op.frequency, amplitude: op.amplitude, envelope: op.envelope})),
				};
			}
			this._cachedNoise = other._cachedNoise == null ? null : {...other._cachedNoise};
		}
	}
	
	export class Channel {
		public octave: number = 0;
		public readonly instruments: Instrument[] = [];
		public readonly patterns: Pattern[] = [];
		public readonly bars: number[] = [];
	}
	
	export class Song {
		private static readonly _format: string = "BeepBox";
		private static readonly _oldestVersion: number = 2;
		private static readonly _latestVersion: number = 15;
		private static readonly _base64CharCodeToInt: ReadonlyArray<number> = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,62,62,0,0,1,2,3,4,5,6,7,8,9,0,0,0,0,0,0,0,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,0,0,0,0,63,0,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,0,0,0,0,0]; // 62 could be represented by either "-" or "." for historical reasons. New songs should use "-".
		private static readonly _base64IntToCharCode: ReadonlyArray<number> = [48,49,50,51,52,53,54,55,56,57,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,45,95];
		
		public scale!: number;
		public key!: number;
		public tempo!: number;
		public reverb!: number;
		public beatsPerBar!: number;
		public barCount!: number;
		public patternsPerChannel!: number;
		public partsPerBeat!: number;
		public instrumentsPerChannel!: number;
		public loopStart!: number;
		public loopLength!: number;
		public pitchChannelCount!: number;
		public drumChannelCount!: number;
		public readonly channels: Channel[] = [];
		
		constructor(string?: string) {
			if (string != undefined) {
				this.fromBase64String(string);
			} else {
				this.initToDefault(true);
			}
		}
		
		public getChannelCount(): number {
			return this.pitchChannelCount + this.drumChannelCount;
		}
		
		public getChannelIsDrum(channel: number): boolean {
			return (channel >= this.pitchChannelCount);
		}
		
		public getChannelColorDim(channel: number): string {
			return channel < this.pitchChannelCount ? Config.pitchChannelColorsDim[channel] : Config.drumChannelColorsDim[channel - this.pitchChannelCount];
		}
		public getChannelColorBright(channel: number): string {
			return channel < this.pitchChannelCount ? Config.pitchChannelColorsBright[channel] : Config.drumChannelColorsBright[channel - this.pitchChannelCount];
		}
		public getNoteColorDim(channel: number): string {
			return channel < this.pitchChannelCount ? Config.pitchNoteColorsDim[channel] : Config.drumNoteColorsDim[channel - this.pitchChannelCount];
		}
		public getNoteColorBright(channel: number): string {
			return channel < this.pitchChannelCount ? Config.pitchNoteColorsBright[channel] : Config.drumNoteColorsBright[channel - this.pitchChannelCount];
		}
		
		public initToDefault(andResetChannels: boolean = true): void {
			this.scale = 0;
			this.key = Config.keyNames.length - 1;
			this.loopStart = 0;
			this.loopLength = 4;
			this.tempo = 7;
			this.reverb = 0;
			this.beatsPerBar = 8;
			this.barCount = 16;
			this.patternsPerChannel = 8;
			this.partsPerBeat = 4;
			this.instrumentsPerChannel = 1;
			
			if (andResetChannels) {
				this.pitchChannelCount = 3;
				this.drumChannelCount = 1;
				for (let channelIndex = 0; channelIndex < this.getChannelCount(); channelIndex++) {
					if (this.channels.length <= channelIndex) {
						this.channels[channelIndex] = new Channel();
					}
					const channel: Channel = this.channels[channelIndex];
					channel.octave = 3 - channelIndex; // [3, 2, 1, 0]; Descending octaves with drums at zero in last channel.
				
					for (let pattern = 0; pattern < this.patternsPerChannel; pattern++) {
						if (channel.patterns.length <= pattern) {
							channel.patterns[pattern] = new Pattern();
						} else {
							channel.patterns[pattern].reset();
						}
					}
					channel.patterns.length = this.patternsPerChannel;
				
					for (let instrument = 0; instrument < this.instrumentsPerChannel; instrument++) {
						if (channel.instruments.length <= instrument) {
							channel.instruments[instrument] = new Instrument();
						} else {
							channel.instruments[instrument].reset();
						}
					}
					channel.instruments.length = this.instrumentsPerChannel;
				
					for (let bar = 0; bar < this.barCount; bar++) {
						channel.bars[bar] = 0;
					}
					channel.bars.length = this.barCount;
				}
				this.channels.length = this.getChannelCount();
			}
		}
		
		public toBase64String(): string {
			let bits: BitFieldWriter;
			let buffer: number[] = [];
			
			const base64IntToCharCode: ReadonlyArray<number> = Song._base64IntToCharCode;
			
			buffer.push(base64IntToCharCode[Song._latestVersion]);
			buffer.push(SongTagCode.channelCount, base64IntToCharCode[this.pitchChannelCount], base64IntToCharCode[this.drumChannelCount]);
			buffer.push(SongTagCode.scale, base64IntToCharCode[this.scale]);
			buffer.push(SongTagCode.key, base64IntToCharCode[this.key]);
			buffer.push(SongTagCode.loopStart, base64IntToCharCode[this.loopStart >> 6], base64IntToCharCode[this.loopStart & 0x3f]);
			buffer.push(SongTagCode.loopEnd, base64IntToCharCode[(this.loopLength - 1) >> 6], base64IntToCharCode[(this.loopLength - 1) & 0x3f]);
			buffer.push(SongTagCode.tempo, base64IntToCharCode[this.tempo]);
			buffer.push(SongTagCode.reverb, base64IntToCharCode[this.reverb]);
			buffer.push(SongTagCode.beatCount, base64IntToCharCode[this.beatsPerBar - 1]);
			buffer.push(SongTagCode.barCount, base64IntToCharCode[(this.barCount - 1) >> 6], base64IntToCharCode[(this.barCount - 1) & 0x3f]);
			buffer.push(SongTagCode.patternCount, base64IntToCharCode[this.patternsPerChannel - 1]);
			buffer.push(SongTagCode.instrumentCount, base64IntToCharCode[this.instrumentsPerChannel - 1]);
			buffer.push(SongTagCode.rhythm, base64IntToCharCode[Config.partCounts.indexOf(this.partsPerBeat)]);
			
			buffer.push(SongTagCode.channelOctave);
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) {
				buffer.push(base64IntToCharCode[this.channels[channel].octave]);
			}
			
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) {
				for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
					const instrument: Instrument = this.channels[channel].instruments[i];
					
					// The startInstrument tag is written first by each branch below; pan and mute follow it.
					const writeSharedSettings = (): void => {
						writeLegacyParam(buffer, base64IntToCharCode, instrument, "pan");
						if (instrument.muted) buffer.push(SongTagCode.mute, base64IntToCharCode[1]);
					};
					
					if (channel < this.pitchChannelCount) {
						buffer.push(SongTagCode.startInstrument, base64IntToCharCode[instrument.type]);
						writeSharedSettings();
							if (instrument.type == InstrumentType.chip || Config.isPulseLikeInstrumentType(instrument.type)) {
								// chip / pulse-like (pulse-like reuses the wave field as pulse-width)
								writeLegacyParam(buffer, base64IntToCharCode, instrument, "wave");
								if (Config.isPulseLikeInstrumentType(instrument.type)) {
									buffer.push(SongTagCode.pulseNesAccurate, base64IntToCharCode[instrument.pulseNesAccurate ? 1 : 0]);
									buffer.push(SongTagCode.pulseWaveform, base64IntToCharCode[instrument.pulseWaveform & 0x3]);
									buffer.push(SongTagCode.pulseSteps, base64IntToCharCode[instrument.pulseSteps - 1]);
									buffer.push(SongTagCode.pulseVolumeSteps, base64IntToCharCode[instrument.pulseVolumeSteps - 1]);
									buffer.push(SongTagCode.pulsePitchSteps, base64IntToCharCode[instrument.pulsePitchSteps - 1]);
									buffer.push(SongTagCode.pulseHiPitchSteps, base64IntToCharCode[instrument.pulseHiPitchSteps - 1]);
									buffer.push(SongTagCode.pulseDutyTick, base64IntToCharCode[instrument.pulseDutyTick | 0]);
									buffer.push(SongTagCode.pulseVolumeTick, base64IntToCharCode[instrument.pulseVolumeTick | 0]);
									buffer.push(SongTagCode.pulsePitchTick, base64IntToCharCode[instrument.pulsePitchTick | 0]);
									buffer.push(SongTagCode.pulseHiPitchTick, base64IntToCharCode[instrument.pulseHiPitchTick | 0]);
									buffer.push(SongTagCode.pulseSequence);
									for (let s: number = 0; s < Config.pulseStepsMax; s++) {
										buffer.push(base64IntToCharCode[instrument.pulseSequence[s]]);
									}
									buffer.push(SongTagCode.pulseVolumeSequence);
									for (let s: number = 0; s < Config.pulseStepsMax; s++) {
										buffer.push(base64IntToCharCode[instrument.pulseVolumeSequence[s]]);
									}
									buffer.push(SongTagCode.pulsePitchSequence);
									for (let s: number = 0; s < Config.pulseStepsMax; s++) {
										buffer.push(base64IntToCharCode[instrument.pulsePitchSequence[s]]);
									}
									buffer.push(SongTagCode.pulseHiPitchSequence);
									for (let s: number = 0; s < Config.pulseStepsMax; s++) {
										buffer.push(base64IntToCharCode[instrument.pulseHiPitchSequence[s]]);
									}
								}
								writeLegacyParam(buffer, base64IntToCharCode, instrument, "filter");
								writeLegacyParam(buffer, base64IntToCharCode, instrument, "transition");
								writeLegacyParam(buffer, base64IntToCharCode, instrument, "effect");
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "chorus");
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "volume");
						} else if (instrument.type == InstrumentType.fm) {
							// FM
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "transition");
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "effect");
							
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "algorithm");
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "feedback_type");
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "feedback_amplitude");
							writeLegacyParam(buffer, base64IntToCharCode, instrument, "feedback_envelope");
							
							buffer.push(SongTagCode.operatorFrequencies);
							for (let o: number = 0; o < Config.operatorCount; o++) {
								buffer.push(base64IntToCharCode[instrument.operators[o].frequency]);
							}
							buffer.push(SongTagCode.operatorAmplitudes);
							for (let o: number = 0; o < Config.operatorCount; o++) {
								buffer.push(base64IntToCharCode[instrument.operators[o].amplitude]);
							}
							buffer.push(SongTagCode.operatorEnvelopes);
							for (let o: number = 0; o < Config.operatorCount; o++) {
								buffer.push(base64IntToCharCode[instrument.operators[o].envelope]);
							}
						} else {
							throw new Error("Unknown instrument type.");
						}
					} else {
						// NOISE
						buffer.push(SongTagCode.startInstrument, base64IntToCharCode[InstrumentType.noise]);
						writeSharedSettings();
						writeLegacyParam(buffer, base64IntToCharCode, instrument, "wave");
						writeLegacyParam(buffer, base64IntToCharCode, instrument, "noise_type");
						writeLegacyParam(buffer, base64IntToCharCode, instrument, "noise_mode");
						buffer.push(SongTagCode.pulseNesAccurate, base64IntToCharCode[instrument.pulseNesAccurate ? 1 : 0]);
						writeLegacyParam(buffer, base64IntToCharCode, instrument, "transition");
						writeLegacyParam(buffer, base64IntToCharCode, instrument, "volume");
					}
				}
			}
			
			buffer.push(SongTagCode.bars);
			bits = new BitFieldWriter();
			let neededBits: number = 0;
			while ((1 << neededBits) < this.patternsPerChannel + 1) neededBits++;
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) for (let i: number = 0; i < this.barCount; i++) {
				bits.write(neededBits, this.channels[channel].bars[i]);
			}
			bits.encodeBase64(base64IntToCharCode, buffer);
			
			buffer.push(SongTagCode.patterns);
			bits = new BitFieldWriter();
			let neededInstrumentBits: number = 0;
			while ((1 << neededInstrumentBits) < this.instrumentsPerChannel) neededInstrumentBits++;
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) {
				const isDrum: boolean = this.getChannelIsDrum(channel);
				const octaveOffset: number = isDrum ? 0 : this.channels[channel].octave * 12;
				let lastPitch: number = (isDrum ? 4 : 12) + octaveOffset;
				const recentPitches: number[] = isDrum ? [4,6,7,2,3,8,0,10] : [12, 19, 24, 31, 36, 7, 0];
				const recentShapes: string[] = [];
				for (let i: number = 0; i < recentPitches.length; i++) {
					recentPitches[i] += octaveOffset;
				}
				for (const p of this.channels[channel].patterns) {
					bits.write(neededInstrumentBits, p.instrument);
					
					if (p.notes.length > 0) {
						bits.write(1, 1);
						
						let curPart: number = 0;
						for (const t of p.notes) {
							if (t.start > curPart) {
								bits.write(2, 0); // rest
								bits.writePartDuration(t.start - curPart);
							}
							
							const shapeBits: BitFieldWriter = new BitFieldWriter();
							
							// 0: 1 pitch, 10: 2 pitches, 110: 3 pitches, 111: 4 pitches
							for (let i: number = 1; i < t.pitches.length; i++) shapeBits.write(1,1);
							if (t.pitches.length < 4) shapeBits.write(1,0);
							
							shapeBits.writePinCount(t.pins.length - 1);
							
							shapeBits.write(2, t.pins[0].volume); // volume
							
							let shapePart: number = 0;
							let startPitch: number = t.pitches[0];
							let currentPitch: number = startPitch;
							const pitchBends: number[] = [];
							for (let i: number = 1; i < t.pins.length; i++) {
								const pin: NotePin = t.pins[i];
								const nextPitch: number = startPitch + pin.interval;
								if (currentPitch != nextPitch) {
									shapeBits.write(1, 1);
									pitchBends.push(nextPitch);
									currentPitch = nextPitch;
								} else {
									shapeBits.write(1, 0);
								}
								shapeBits.writePartDuration(pin.time - shapePart);
								shapePart = pin.time;
								shapeBits.write(2, pin.volume);
							}
							
							const shapeString: string = String.fromCharCode.apply(null, shapeBits.encodeBase64(base64IntToCharCode, []));
							const shapeIndex: number = recentShapes.indexOf(shapeString);
							if (shapeIndex == -1) {
								bits.write(2, 1); // new shape
								bits.concat(shapeBits);
							} else {
								bits.write(1, 1); // old shape
								bits.writeLongTail(0, 0, shapeIndex);
								recentShapes.splice(shapeIndex, 1);
							}
							recentShapes.unshift(shapeString);
							if (recentShapes.length > 10) recentShapes.pop();
							
							const allPitches: number[] = t.pitches.concat(pitchBends);
							for (let i: number = 0; i < allPitches.length; i++) {
								const pitch: number = allPitches[i];
								const pitchIndex: number = recentPitches.indexOf(pitch);
								if (pitchIndex == -1) {
									let interval: number = 0;
									let pitchIter: number = lastPitch;
									if (pitchIter < pitch) {
										while (pitchIter != pitch) {
											pitchIter++;
											if (recentPitches.indexOf(pitchIter) == -1) interval++;
										}
									} else {
										while (pitchIter != pitch) {
											pitchIter--;
											if (recentPitches.indexOf(pitchIter) == -1) interval--;
										}
									}
									bits.write(1, 0);
									bits.writePitchInterval(interval);
								} else {
									bits.write(1, 1);
									bits.write(3, pitchIndex);
									recentPitches.splice(pitchIndex, 1);
								}
								recentPitches.unshift(pitch);
								if (recentPitches.length > 8) recentPitches.pop();
								
								if (i == t.pitches.length - 1) {
									lastPitch = t.pitches[0];
								} else {
									lastPitch = pitch;
								}
							}
							curPart = t.end;
						}
						
						if (curPart < this.beatsPerBar * this.partsPerBeat) {
							bits.write(2, 0); // rest
							bits.writePartDuration(this.beatsPerBar * this.partsPerBeat - curPart);
						}
					} else {
						bits.write(1, 0);
					}
				}
			}
			let stringLength: number = bits.lengthBase64();
			let digits: number[] = [];
			while (stringLength > 0) {
				digits.unshift(base64IntToCharCode[stringLength & 0x3f]);
				stringLength = stringLength >> 6;
			}
			buffer.push(base64IntToCharCode[digits.length]);
			Array.prototype.push.apply(buffer, digits); // append digits to buffer.
			bits.encodeBase64(base64IntToCharCode, buffer);
			
			// HACK: This breaks for strings longer than 65535. 
			if (buffer.length >= 65535) throw new Error("Song hash code too long.");
			return String.fromCharCode.apply(null, buffer);
		}
		
		public fromBase64String(compressed: string, pinBits = 2): void {
			if (compressed == null || compressed == "") {
				this.initToDefault(true);
				return;
			}
			let charIndex: number = 0;
			// skip whitespace.
			while (compressed.charCodeAt(charIndex) <= CharCode.SPACE) charIndex++;
			// skip hash mark.
			if (compressed.charCodeAt(charIndex) == CharCode.HASH) charIndex++;
			// if it starts with curly brace, treat it as JSON.
			if (compressed.charCodeAt(charIndex) == CharCode.LEFT_CURLY_BRACE) {
				this.fromJsonObject(JSON.parse(charIndex == 0 ? compressed : compressed.substring(charIndex)));
				return;
			}
			
			const version: number = Song._base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
			if (version == -1 || version > Song._latestVersion || version < Song._oldestVersion) return;
			const beforeThree: boolean = version < 3;
			const beforeFour:  boolean = version < 4;
			const beforeFive:  boolean = version < 5;
			const beforeSix:   boolean = version < 6;
			const beforeSeven: boolean = version < 7;
			const beforeEight: boolean = version < 8;
			const beforeNine:  boolean = version < 9;
			const beforeTen:   boolean = version < 10;
			const beforeEleven: boolean = version < 11;
			const beforeTwelve: boolean = version < 12;
			const beforeThirteen: boolean = version < 13;
			const base64CharCodeToInt: ReadonlyArray<number> = Song._base64CharCodeToInt;
			this.initToDefault(beforeSix);
			
			if (beforeThree) {
				// Originally, the only instrument transition was "seamless" and the only drum wave was "retro".
				for (const channel of this.channels) channel.instruments[0].transition = 0;
				this.channels[3].instruments[0].wave = 0;
			}
			
			let instrumentChannelIterator: number = 0;
			let instrumentIndexIterator: number = -1;
			
			while (charIndex < compressed.length) {
				const command: number = compressed.charCodeAt(charIndex++);
				let channel: number;
				if (command == SongTagCode.channelCount) {
					this.pitchChannelCount = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					this.drumChannelCount  = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					this.pitchChannelCount = Song._clip(Config.pitchChannelCountMin, Config.pitchChannelCountMax + 1, this.pitchChannelCount);
					this.drumChannelCount = Song._clip(Config.drumChannelCountMin, Config.drumChannelCountMax + 1, this.drumChannelCount);
					for (let channelIndex = this.channels.length; channelIndex < this.getChannelCount(); channelIndex++) {
						this.channels[channelIndex] = new Channel();
					}
					this.channels.length = this.getChannelCount();
				} else if (command == SongTagCode.scale) {
					this.scale = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					if (beforeThree && this.scale == 10) this.scale = 11;
				} else if (command == SongTagCode.key) {
					this.key = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
				} else if (command == SongTagCode.loopStart) {
					if (beforeFive) {
						this.loopStart = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					} else {
						this.loopStart = (base64CharCodeToInt[compressed.charCodeAt(charIndex++)] << 6) + base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					}
				} else if (command == SongTagCode.loopEnd) {
					if (beforeFive) {
						this.loopLength = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					} else {
						this.loopLength = (base64CharCodeToInt[compressed.charCodeAt(charIndex++)] << 6) + base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1;
					}
				} else if (command == SongTagCode.tempo) {
					if (beforeFour) {
						this.tempo = [1, 4, 7, 10][base64CharCodeToInt[compressed.charCodeAt(charIndex++)]];
					} else {
						this.tempo = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					}
					this.tempo = Song._clip(0, Config.tempoSteps, this.tempo);
				} else if (command == SongTagCode.reverb) {
					this.reverb = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					this.reverb = Song._clip(0, Config.reverbRange, this.reverb);
				} else if (command == SongTagCode.beatCount) {
					if (beforeThree) {
						this.beatsPerBar = [6, 7, 8, 9, 10][base64CharCodeToInt[compressed.charCodeAt(charIndex++)]];
					} else {
						this.beatsPerBar = base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1;
					}
					this.beatsPerBar = Math.max(Config.beatsPerBarMin, Math.min(Config.beatsPerBarMax, this.beatsPerBar));
				} else if (command == SongTagCode.barCount) {
					this.barCount = (base64CharCodeToInt[compressed.charCodeAt(charIndex++)] << 6) + base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1;
					this.barCount = Math.max(Config.barCountMin, Math.min(Config.barCountMax, this.barCount));
					for (let channel = 0; channel < this.getChannelCount(); channel++) {
							for (let bar = this.channels[channel].bars.length; bar < this.barCount; bar++) {
								this.channels[channel].bars[bar] = 0;
							}
						this.channels[channel].bars.length = this.barCount;
					}
				} else if (command == SongTagCode.patternCount) {
					this.patternsPerChannel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1;
					this.patternsPerChannel = Math.max(Config.patternsPerChannelMin, Math.min(Config.patternsPerChannelMax, this.patternsPerChannel));
					for (let channel = 0; channel < this.getChannelCount(); channel++) {
						for (let pattern = this.channels[channel].patterns.length; pattern < this.patternsPerChannel; pattern++) {
							this.channels[channel].patterns[pattern] = new Pattern();
						}
						this.channels[channel].patterns.length = this.patternsPerChannel;
					}
				} else if (command == SongTagCode.instrumentCount) {
					this.instrumentsPerChannel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1;
					this.instrumentsPerChannel = Math.max(Config.instrumentsPerChannelMin, Math.min(Config.instrumentsPerChannelMax, this.instrumentsPerChannel));
					for (let channel = 0; channel < this.getChannelCount(); channel++) {
						for (let instrument = this.channels[channel].instruments.length; instrument < this.instrumentsPerChannel; instrument++) {
							this.channels[channel].instruments[instrument] = new Instrument();
						}
						this.channels[channel].instruments.length = this.instrumentsPerChannel;
					}
				} else if (command == SongTagCode.rhythm) {
					this.partsPerBeat = Config.partCounts[base64CharCodeToInt[compressed.charCodeAt(charIndex++)]];
				} else if (command == SongTagCode.channelOctave) {
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
							this.channels[channel].octave = Song._clip(0, Config.pitchOctaves, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						} else {
						for (channel = 0; channel < this.getChannelCount(); channel++) {
								this.channels[channel].octave = Song._clip(0, Config.pitchOctaves, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						}
					}
				} else if (command == SongTagCode.startInstrument) {
					instrumentIndexIterator++;
					if (instrumentIndexIterator >= this.instrumentsPerChannel) {
						instrumentChannelIterator++;
						instrumentIndexIterator = 0;
					}
					const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.setTypeAndReset(Song._clip(0, 5, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]));
						// Pan/mute are only written when present, so default them for every decoded instrument.
						instrument.pan = Config.panCenter;
						instrument.muted = false;
					} else if (command == SongTagCode.wave) {
						if (beforeThree) {
							channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
							this.channels[channel].instruments[0].wave = Song._clip(0, Config.waveNames.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						} else if (beforeSix) {
							for (channel = 0; channel < this.getChannelCount(); channel++) {
								const isDrums = (channel >= this.pitchChannelCount);
								for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
									this.channels[channel].instruments[i].wave = Song._clip(0, isDrums ? Config.drumNames.length : Config.waveNames.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
								}
							}
						} else {
							const isDrums = (instrumentChannelIterator >= this.pitchChannelCount);
							const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
							const max: number = isDrums
								? Config.drumNames.length
								: (Config.isPulseLikeInstrumentType(instrument.type) ? Config.getPulseWidthRangeForInstrumentType(instrument.type) : Config.waveNames.length);
							instrument.wave = Song._clip(0, max, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							if (!isDrums && Config.isPulseLikeInstrumentType(instrument.type)) {
								for (let s: number = 0; s < Config.pulseStepsMax; s++) instrument.pulseSequence[s] = instrument.wave;
							}
						}
					} else if (command == SongTagCode.pulseSteps) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulseSteps = Song._clip(0, Config.pulseStepsMax + 1, base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1);
						if (beforeNine) {
							instrument.pulseVolumeSteps = instrument.pulseSteps;
							for (let s: number = 0; s < instrument.pulseVolumeSequence.length; s++) instrument.pulseVolumeSequence[s] = Config.pulseVolumeMax;
						}
					} else if (command == SongTagCode.pulseNesAccurate) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulseNesAccurate = (base64CharCodeToInt[compressed.charCodeAt(charIndex++)] == 1);
					} else if (command == SongTagCode.pulseWaveform) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						// v10+ stores 0=pulse,1=triangle.
						instrument.pulseWaveform = Song._clip(0, 2, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						if (beforeTen) instrument.pulseWaveform = 0;
					} else if (command == SongTagCode.pan) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pan = Song._clip(0, Config.panMax + 1, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					} else if (command == SongTagCode.mute) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.muted = (base64CharCodeToInt[compressed.charCodeAt(charIndex++)] == 1);
					} else if (command == SongTagCode.noiseType) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.noiseType = <NoiseType> Song._clip(0, descriptor("noise_type").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					} else if (command == SongTagCode.noiseMode) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.noiseMode = Song._clip(0, descriptor("noise_mode").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					} else if (command == SongTagCode.pulseVolumeSteps) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulseVolumeSteps = Song._clip(0, Config.pulseStepsMax + 1, base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1);
					} else if (command == SongTagCode.pulsePitchSteps) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulsePitchSteps = Song._clip(0, Config.pulseStepsMax + 1, base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1);
						if (beforeEleven && instrument.pulsePitchSteps < 1) instrument.pulsePitchSteps = instrument.pulseSteps;
					} else if (command == SongTagCode.pulseHiPitchSteps) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulseHiPitchSteps = Song._clip(0, Config.pulseStepsMax + 1, base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1);
						if (beforeThirteen && instrument.pulseHiPitchSteps < 1) instrument.pulseHiPitchSteps = instrument.pulseSteps;
					} else if (command == SongTagCode.pulseDutyTick) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulseDutyTick = Song._clip(0, Config.pulseTickMsOptions.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						if (beforeTwelve) instrument.pulseDutyTick = Config.pulseTickDefaultIndex;
					} else if (command == SongTagCode.pulseVolumeTick) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulseVolumeTick = Song._clip(0, Config.pulseTickMsOptions.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						if (beforeTwelve) instrument.pulseVolumeTick = Config.pulseTickDefaultIndex;
					} else if (command == SongTagCode.pulsePitchTick) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulsePitchTick = Song._clip(0, Config.pulseTickMsOptions.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						if (beforeTwelve) instrument.pulsePitchTick = Config.pulseTickDefaultIndex;
					} else if (command == SongTagCode.pulseHiPitchTick) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						instrument.pulseHiPitchTick = Song._clip(0, Config.pulseTickMsOptions.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						if (beforeThirteen) instrument.pulseHiPitchTick = Config.pulseTickDefaultIndex;
					} else if (command == SongTagCode.pulseSequence) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						const widthRange: number = Config.getPulseWidthRangeForInstrumentType(instrument.type);
						const sequenceLength: number = beforeEight ? Config.pulseSequenceLengthLegacy : (beforeThirteen ? Config.pulseStepsMaxLegacy : Config.pulseStepsMax);
						for (let s: number = 0; s < sequenceLength; s++) {
							const value: number = Song._clip(0, widthRange, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							if (s < Config.pulseStepsMax) instrument.pulseSequence[s] = value;
						}
						if (beforeEight) {
							// Older v7 wrote 16 values; v8 uses max 12.
							instrument.pulseSteps = Config.pulseStepsMaxLegacy;
						}
						instrument.wave = instrument.pulseSequence[0];
					} else if (command == SongTagCode.pulseVolumeSequence) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						// v9+ stores pulse volume sequence (0..15) for up to Config.pulseStepsMax steps.
						const sequenceLength: number = beforeThirteen ? Config.pulseStepsMaxLegacy : Config.pulseStepsMax;
						for (let s: number = 0; s < sequenceLength; s++) {
							const value: number = Song._clip(0, Config.pulseVolumeRange, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							instrument.pulseVolumeSequence[s] = value;
						}
						if (instrument.pulseVolumeSteps < 1) instrument.pulseVolumeSteps = beforeThirteen ? Config.pulseStepsMaxLegacy : Config.pulseStepsMax;
					} else if (command == SongTagCode.pulsePitchSequence) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						const sequenceLength: number = beforeThirteen ? Config.pulseStepsMaxLegacy : Config.pulseStepsMax;
						for (let s: number = 0; s < sequenceLength; s++) {
							const value: number = Song._clip(0, Config.pulsePitchRange, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							instrument.pulsePitchSequence[s] = value;
						}
						if (instrument.pulsePitchSteps < 1) instrument.pulsePitchSteps = instrument.pulseSteps;
					} else if (command == SongTagCode.pulseHiPitchSequence) {
						const instrument: Instrument = this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator];
						const sequenceLength: number = beforeThirteen ? Config.pulseStepsMaxLegacy : Config.pulseStepsMax;
						for (let s: number = 0; s < sequenceLength; s++) {
							const value: number = Song._clip(0, Config.pulseHiPitchRange, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							instrument.pulseHiPitchSequence[s] = value;
						}
						if (instrument.pulseHiPitchSteps < 1) instrument.pulseHiPitchSteps = instrument.pulseSteps;
					} else if (command == SongTagCode.filter) {
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						this.channels[channel].instruments[0].filter = [1, 3, 4, 5][Song._clip(0, descriptor("filter").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)])];
					} else if (beforeSix) {
						for (channel = 0; channel < this.getChannelCount(); channel++) {
							for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
								this.channels[channel].instruments[i].filter = Song._clip(0, descriptor("filter").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)] + 1);
							}
						}
					} else {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].filter = Song._clip(0, descriptor("filter").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.transition) {
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						this.channels[channel].instruments[0].transition = Song._clip(0, descriptor("transition").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					} else if (beforeSix) {
						for (channel = 0; channel < this.getChannelCount(); channel++) {
							for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
								this.channels[channel].instruments[i].transition = Song._clip(0, descriptor("transition").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							}
						}
					} else {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].transition = Song._clip(0, descriptor("transition").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.effect) {
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						let effect: number = Song._clip(0, descriptor("effect").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
						if (effect == 1) effect = 3;
						else if (effect == 3) effect = 5;
						this.channels[channel].instruments[0].effect = effect;
					} else if (beforeSix) {
						for (channel = 0; channel < this.getChannelCount(); channel++) {
							for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
								this.channels[channel].instruments[i].effect = Song._clip(0, descriptor("effect").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							}
						}
					} else {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].effect = Song._clip(0, descriptor("effect").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.chorus) {
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						this.channels[channel].instruments[0].chorus = Song._clip(0, descriptor("chorus").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					} else if (beforeSix) {
						for (channel = 0; channel < this.getChannelCount(); channel++) {
							for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
								this.channels[channel].instruments[i].chorus = Song._clip(0, descriptor("chorus").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							}
						}
					} else {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].chorus = Song._clip(0, descriptor("chorus").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.volume) {
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						this.channels[channel].instruments[0].volume = Song._clip(0, Config.volumeNames.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					} else if (beforeSix) {
						for (channel = 0; channel < this.getChannelCount(); channel++) {
							for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
								this.channels[channel].instruments[i].volume = Song._clip(0, Config.volumeNames.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
							}
						}
					} else {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].volume = Song._clip(0, Config.volumeNames.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.algorithm) {
					this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].algorithm = Song._clip(0, descriptor("algorithm").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
				} else if (command == SongTagCode.feedbackType) {
					this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].feedbackType = Song._clip(0, descriptor("feedback_type").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
				} else if (command == SongTagCode.feedbackAmplitude) {
					this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].feedbackAmplitude = Song._clip(0, Config.operatorAmplitudeMax + 1, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
				} else if (command == SongTagCode.feedbackEnvelope) {
					this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].feedbackEnvelope = Song._clip(0, descriptor("feedback_envelope").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
				} else if (command == SongTagCode.operatorFrequencies) {
					for (let o: number = 0; o < Config.operatorCount; o++) {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].operators[o].frequency = Song._clip(0, Config.operatorFrequencyNames.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.operatorAmplitudes) {
					for (let o: number = 0; o < Config.operatorCount; o++) {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].operators[o].amplitude = Song._clip(0, Config.operatorAmplitudeMax + 1, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.operatorEnvelopes) {
					for (let o: number = 0; o < Config.operatorCount; o++) {
						this.channels[instrumentChannelIterator].instruments[instrumentIndexIterator].operators[o].envelope = Song._clip(0, descriptor("feedback_envelope").labels.length, base64CharCodeToInt[compressed.charCodeAt(charIndex++)]);
					}
				} else if (command == SongTagCode.bars) {
					let subStringLength: number;
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						const barCount: number = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						subStringLength = Math.ceil(barCount * 0.5);
						const bits: BitFieldReader = new BitFieldReader(base64CharCodeToInt, compressed, charIndex, charIndex + subStringLength);
						for (let i: number = 0; i < barCount; i++) {
							this.channels[channel].bars[i] = bits.read(3) + 1;
						}
					} else if (beforeFive) {
						let neededBits: number = 0;
						while ((1 << neededBits) < this.patternsPerChannel) neededBits++;
						subStringLength = Math.ceil(this.getChannelCount() * this.barCount * neededBits / 6);
						const bits: BitFieldReader = new BitFieldReader(base64CharCodeToInt, compressed, charIndex, charIndex + subStringLength);
						for (channel = 0; channel < this.getChannelCount(); channel++) {
							for (let i: number = 0; i < this.barCount; i++) {
								this.channels[channel].bars[i] = bits.read(neededBits) + 1;
							}
						}
					} else {
						let neededBits: number = 0;
						while ((1 << neededBits) < this.patternsPerChannel + 1) neededBits++;
						subStringLength = Math.ceil(this.getChannelCount() * this.barCount * neededBits / 6);
						const bits: BitFieldReader = new BitFieldReader(base64CharCodeToInt, compressed, charIndex, charIndex + subStringLength);
						for (channel = 0; channel < this.getChannelCount(); channel++) {
							for (let i: number = 0; i < this.barCount; i++) {
								this.channels[channel].bars[i] = bits.read(neededBits);
							}
						}
					}
					charIndex += subStringLength;
				} else if (command == SongTagCode.patterns) {
					let bitStringLength: number = 0;
					if (beforeThree) {
						channel = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						
						// The old format used the next character to represent the number of patterns in the channel, which is usually eight, the default. 
						charIndex++; //let patternCount: number = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						
						bitStringLength = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						bitStringLength = bitStringLength << 6;
						bitStringLength += base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
					} else {
						channel = 0;
						let bitStringLengthLength: number = base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
						while (bitStringLengthLength > 0) {
							bitStringLength = bitStringLength << 6;
							bitStringLength += base64CharCodeToInt[compressed.charCodeAt(charIndex++)];
							bitStringLengthLength--;
						}
					}
					
					const bits: BitFieldReader = new BitFieldReader(base64CharCodeToInt, compressed, charIndex, charIndex + bitStringLength);
					charIndex += bitStringLength;
					
					let neededInstrumentBits: number = 0;
					while ((1 << neededInstrumentBits) < this.instrumentsPerChannel) neededInstrumentBits++;
					while (true) {
						const isDrum: boolean = this.getChannelIsDrum(channel);
						
						const octaveOffset: number = isDrum ? 0 : this.channels[channel].octave * 12;
						let note: Note | null = null;
						let pin: NotePin | null = null;
						let lastPitch: number = (isDrum ? 4 : 12) + octaveOffset;
						const recentPitches: number[] = isDrum ? [4,6,7,2,3,8,0,10] : [12, 19, 24, 31, 36, 7, 0];
						const recentShapes: any[] = [];
						for (let i: number = 0; i < recentPitches.length; i++) {
							recentPitches[i] += octaveOffset;
						}
						for (let i: number = 0; i < this.patternsPerChannel; i++) {
							const newPattern: Pattern = this.channels[channel].patterns[i];
							newPattern.reset();
							newPattern.instrument = bits.read(neededInstrumentBits);
							
							if (!beforeThree && bits.read(1) == 0) continue;
							
							let curPart: number = 0;
							const newNotes: Note[] = newPattern.notes;
							while (curPart < this.beatsPerBar * this.partsPerBeat) {
								
								const useOldShape: boolean = bits.read(1) == 1;
								let newNote: boolean = false;
								let shapeIndex: number = 0;
								if (useOldShape) {
									shapeIndex = bits.readLongTail(0, 0);
								} else {
									newNote = bits.read(1) == 1;
								}
								
								if (!useOldShape && !newNote) {
									const restLength: number = bits.readPartDuration();
									curPart += restLength;
								} else {
									let shape: any;
									let pinObj: any;
									let pitch: number;
									if (useOldShape) {
										shape = recentShapes[shapeIndex];
										recentShapes.splice(shapeIndex, 1);
									} else {
										shape = {};
										
										shape.pitchCount = 1;
										while (shape.pitchCount < 4 && bits.read(1) == 1) shape.pitchCount++;
										
										shape.pinCount = bits.readPinCount();
										shape.initialVolume = bits.read(pinBits);
										
										shape.pins = [];
										shape.length = 0;
										shape.bendCount = 0;
										for (let j: number = 0; j < shape.pinCount; j++) {
											pinObj = {};
											pinObj.pitchBend = bits.read(1) == 1;
											if (pinObj.pitchBend) shape.bendCount++;
											shape.length += bits.readPartDuration();
											pinObj.time = shape.length;
											pinObj.volume = bits.read(pinBits);
											shape.pins.push(pinObj);
										}
									}
									recentShapes.unshift(shape);
									if (recentShapes.length > 10) recentShapes.pop();
									
									note = makeNote(0,curPart,curPart + shape.length, shape.initialVolume);
									note.pitches = [];
									note.pins.length = 1;
									const pitchBends: number[] = [];
									for (let j: number = 0; j < shape.pitchCount + shape.bendCount; j++) {
										const useOldPitch: boolean = bits.read(1) == 1;
										if (!useOldPitch) {
											const interval: number = bits.readPitchInterval();
											pitch = lastPitch;
											let intervalIter: number = interval;
											while (intervalIter > 0) {
												pitch++;
												while (recentPitches.indexOf(pitch) != -1) pitch++;
												intervalIter--;
											}
											while (intervalIter < 0) {
												pitch--;
												while (recentPitches.indexOf(pitch) != -1) pitch--;
												intervalIter++;
											}
										} else {
											const pitchIndex: number = bits.read(3);
											pitch = recentPitches[pitchIndex];
											recentPitches.splice(pitchIndex, 1);
										}
										
										recentPitches.unshift(pitch);
										if (recentPitches.length > 8) recentPitches.pop();
										
										if (j < shape.pitchCount) {
											note.pitches.push(pitch);
										} else {
											pitchBends.push(pitch);
										}
										
										if (j == shape.pitchCount - 1) {
											lastPitch = note.pitches[0];
										} else {
											lastPitch = pitch;
										}
									}
									
									pitchBends.unshift(note.pitches[0]);
									
									for (const pinObj of shape.pins) {
										if (pinObj.pitchBend) pitchBends.shift();
										pin = makeNotePin(pitchBends[0] - note.pitches[0], pinObj.time, pinObj.volume);
										note.pins.push(pin);
									}
									curPart = note.end;
									newNotes.push(note);
								}
							}
						}
						
						if (beforeThree) {
							break;
						} else {
							channel++;
							if (channel >= this.getChannelCount()) break;
						}
					} // while (true)
				}
			}
		}
		
		public toJsonObject(enableIntro: boolean = true, loopCount: number = 1, enableOutro: boolean = true): Object {
			const channelArray: Object[] = [];
			for (let channel: number = 0; channel < this.getChannelCount(); channel++) {
				const instrumentArray: Object[] = [];
				const isDrum: boolean = this.getChannelIsDrum(channel);
				for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
					const instrument: Instrument = this.channels[channel].instruments[i];
					if (isDrum) {
						const noiseName: string = instrument.noiseType == NoiseType.twoA03 ? descriptor("noise_mode").labels[instrument.noiseMode] : Config.drumNames[instrument.wave];
						instrumentArray.push({
							type: Config.instrumentTypeNames[InstrumentType.noise],
							volume: (5 - instrument.volume) * 20,
							noiseType: descriptor("noise_type").labels[instrument.noiseType],
							wave: noiseName,
							nesAccurate: instrument.pulseNesAccurate,
							transition: descriptor("transition").labels[instrument.transition],
						});
					} else {
						if (instrument.type == InstrumentType.chip) {
							instrumentArray.push({
								type: Config.instrumentTypeNames[instrument.type],
								volume: (5 - instrument.volume) * 20,
								wave: Config.waveNames[instrument.wave],
								transition: descriptor("transition").labels[instrument.transition],
								filter: descriptor("filter").labels[instrument.filter],
								chorus: descriptor("chorus").labels[instrument.chorus],
								effect: descriptor("effect").labels[instrument.effect],
							});
						} else if (Config.isPulseLikeInstrumentType(instrument.type)) {
							const dutyCycle: number[] = [];
							const volumeSequence: number[] = [];
							const pitchSequence: number[] = [];
							const hiPitchSequence: number[] = [];
							for (let s: number = 0; s < instrument.pulseSteps; s++) dutyCycle[s] = Math.round(Config.getPulseWidthRatioForInstrumentType(instrument.type, instrument.pulseSequence[s]) * 100 * 100000) / 100000;
							for (let s: number = 0; s < instrument.pulseVolumeSteps; s++) volumeSequence[s] = instrument.pulseVolumeSequence[s] | 0;
							for (let s: number = 0; s < instrument.pulsePitchSteps; s++) pitchSequence[s] = Math.round(((instrument.pulsePitchSequence[s] | 0) - Config.pulsePitchCenter) / 8 * 1000) / 1000;
							for (let s: number = 0; s < instrument.pulseHiPitchSteps; s++) hiPitchSequence[s] = (instrument.pulseHiPitchSequence[s] | 0) - Config.pulseHiPitchCenter;
								instrumentArray.push({
									type: Config.instrumentTypeNames[instrument.type],
									volume: (5 - instrument.volume) * 20,
									wave: instrument.pulseWaveform == 1 ? (instrument.type == InstrumentType.vrc6 ? "sawtooth" : "triangle") : "pulse",
									pulseWidth: dutyCycle[0],
									steps: instrument.pulseSteps,
									dutyCycle: dutyCycle,
									volumeSteps: instrument.pulseVolumeSteps,
									volumeSequence: volumeSequence,
									pitchSteps: instrument.pulsePitchSteps,
									pitchSequence: pitchSequence,
									hiPitchSteps: instrument.pulseHiPitchSteps,
									hiPitchSequence: hiPitchSequence,
									dutyTickMs: Config.pulseTickMsOptions[instrument.pulseDutyTick | 0] || Config.pulseTickMsDefault,
									volumeTickMs: Config.pulseTickMsOptions[instrument.pulseVolumeTick | 0] || Config.pulseTickMsDefault,
									pitchTickMs: Config.pulseTickMsOptions[instrument.pulsePitchTick | 0] || Config.pulseTickMsDefault,
									hiPitchTickMs: Config.pulseTickMsOptions[instrument.pulseHiPitchTick | 0] || Config.pulseTickMsDefault,
									nesAccurate: instrument.pulseNesAccurate,
									transition: descriptor("transition").labels[0],
									filter: descriptor("filter").labels[0],
									chorus: descriptor("chorus").labels[0],
									effect: descriptor("effect").labels[0],
								});
						} else if (instrument.type == InstrumentType.fm) {
							const operatorArray: Object[] = [];
							for (const operator of instrument.operators) {
								operatorArray.push({
									frequency: Config.operatorFrequencyNames[operator.frequency],
									amplitude: operator.amplitude,
									envelope: descriptor("feedback_envelope").labels[operator.envelope],
								});
							}
							instrumentArray.push({
								type: Config.instrumentTypeNames[instrument.type],
								transition: descriptor("transition").labels[instrument.transition],
								effect: descriptor("effect").labels[instrument.effect],
								algorithm: descriptor("algorithm").labels[instrument.algorithm],
								feedbackType: descriptor("feedback_type").labels[instrument.feedbackType],
								feedbackAmplitude: instrument.feedbackAmplitude,
								feedbackEnvelope: descriptor("feedback_envelope").labels[instrument.feedbackEnvelope],
								operators: operatorArray,
							});
						} else {
							throw new Error("Unrecognized instrument type");
						}
					}
					const instrumentJson: any = instrumentArray[instrumentArray.length - 1];
					instrumentJson.pan = Math.round((instrument.pan - Config.panCenter) * 100 / Config.panCenter);
					if (instrument.muted) instrumentJson.muted = true;
				}
				
				const patternArray: Object[] = [];
				for (const pattern of this.channels[channel].patterns) {
					const noteArray: Object[] = [];
					for (const note of pattern.notes) {
						const pointArray: Object[] = [];
						for (const pin of note.pins) {
							pointArray.push({
								tick: pin.time + note.start,
								pitchBend: pin.interval,
								volume: Math.round(pin.volume * 100 / 3),
							});
						}
						
						noteArray.push({
							pitches: note.pitches,
							points: pointArray,
						});
					}
					
					patternArray.push({
						instrument: pattern.instrument + 1,
						notes: noteArray, 
					});
				}
				
				const sequenceArray: number[] = [];
				if (enableIntro) for (let i: number = 0; i < this.loopStart; i++) {
					sequenceArray.push(this.channels[channel].bars[i]);
				}
				for (let l: number = 0; l < loopCount; l++) for (let i: number = this.loopStart; i < this.loopStart + this.loopLength; i++) {
					sequenceArray.push(this.channels[channel].bars[i]);
				}
				if (enableOutro) for (let i: number = this.loopStart + this.loopLength; i < this.barCount; i++) {
					sequenceArray.push(this.channels[channel].bars[i]);
				}
				
				channelArray.push({
					type: isDrum ? "drum" : "pitch",
					octaveScrollBar: this.channels[channel].octave,
					instruments: instrumentArray,
					patterns: patternArray,
					sequence: sequenceArray,
				});
			}
			
			return {
				format: Song._format,
				version: Song._latestVersion,
				scale: Config.scaleNames[this.scale],
				key: Config.keyNames[this.key],
				introBars: this.loopStart,
				loopBars: this.loopLength,
				beatsPerBar: this.beatsPerBar,
				ticksPerBeat: this.partsPerBeat,
				beatsPerMinute: this.getBeatsPerMinute(), // represents tempo
				reverb: this.reverb,
				channels: channelArray,
			};
		}
		
		public fromJsonObject(jsonObject: any): void {
			this.initToDefault(true);
			if (!jsonObject) return;
			const version: any = jsonObject.version;
			if (version > Song._format) return;
			
			this.scale = 11; // default to expert.
			if (jsonObject.scale != undefined) {
				const oldScaleNames: Dictionary<number> = {"romani :)": 8, "romani :(": 9};
				const scale: number = oldScaleNames[jsonObject.scale] != undefined ? oldScaleNames[jsonObject.scale] : Config.scaleNames.indexOf(jsonObject.scale);
				if (scale != -1) this.scale = scale;
			}
			
			if (jsonObject.key != undefined) {
				if (typeof(jsonObject.key) == "number") {
					this.key = Config.keyNames.length - 1 - (((jsonObject.key + 1200) >>> 0) % Config.keyNames.length);
				} else if (typeof(jsonObject.key) == "string") {
					const key: string = jsonObject.key;
					const letter: string = key.charAt(0).toUpperCase();
					const symbol: string = key.charAt(1).toLowerCase();
					const letterMap: Readonly<Dictionary<number>> = {"C": 11, "D": 9, "E": 7, "F": 6, "G": 4, "A": 2, "B": 0};
					const accidentalMap: Readonly<Dictionary<number>> = {"#": -1, "♯": -1, "b": 1, "♭": 1};
					let index: number | undefined = letterMap[letter];
					const offset: number | undefined = accidentalMap[symbol];
					if (index != undefined) {
						if (offset != undefined) index += offset;
						if (index < 0) index += 12;
						index = index % 12;
						this.key = index;
					}
				}
			}
			
			if (jsonObject.beatsPerMinute != undefined) {
				const bpm: number = jsonObject.beatsPerMinute | 0;
				this.tempo = Math.round(4.0 + 9.0 * Math.log(bpm / 120) / Math.LN2);
				this.tempo = Song._clip(0, Config.tempoSteps, this.tempo);
			}
			
			if (jsonObject.reverb != undefined) {
				this.reverb = Song._clip(0, Config.reverbRange, jsonObject.reverb | 0);
			}
			
			if (jsonObject.beatsPerBar != undefined) {
				this.beatsPerBar = Math.max(Config.beatsPerBarMin, Math.min(Config.beatsPerBarMax, jsonObject.beatsPerBar | 0));
			}
			
			if (jsonObject.ticksPerBeat != undefined) {
				this.partsPerBeat = jsonObject.ticksPerBeat | 0;
				if (Config.partCounts.indexOf(this.partsPerBeat) == -1) {
					this.partsPerBeat = 8;
				}
			}
			
			let maxInstruments: number = 1;
			let maxPatterns: number = 1;
			let maxBars: number = 1;
			if (jsonObject.channels) {
				for (const channelObject of jsonObject.channels) {
					if (channelObject.instruments) maxInstruments = Math.max(maxInstruments, channelObject.instruments.length | 0);
					if (channelObject.patterns) maxPatterns = Math.max(maxPatterns, channelObject.patterns.length | 0);
					if (channelObject.sequence) maxBars = Math.max(maxBars, channelObject.sequence.length | 0);
				}
			}
			
			this.instrumentsPerChannel = maxInstruments;
			this.patternsPerChannel = maxPatterns;
			this.barCount = maxBars;
			
			if (jsonObject.introBars != undefined) {
				this.loopStart = Song._clip(0, this.barCount, jsonObject.introBars | 0);
			}
			if (jsonObject.loopBars != undefined) {
				this.loopLength = Song._clip(1, this.barCount - this.loopStart + 1, jsonObject.loopBars | 0);
			}
			
			let pitchChannelCount = 0;
			let drumChannelCount = 0;
			if (jsonObject.channels) {
				for (let channel: number = 0; channel < jsonObject.channels.length; channel++) {
					let channelObject: any = jsonObject.channels[channel];
					
					if (this.channels.length <= channel) this.channels[channel] = new Channel();
					
					if (channelObject.octaveScrollBar != undefined) {
							this.channels[channel].octave = Song._clip(0, Config.pitchOctaves, channelObject.octaveScrollBar | 0);
					}
					
					for (let i: number = this.channels[channel].instruments.length; i < this.instrumentsPerChannel; i++) {
						this.channels[channel].instruments[i] = new Instrument();
					}
					this.channels[channel].instruments.length = this.instrumentsPerChannel;
					
					for (let i: number = this.channels[channel].patterns.length; i < this.patternsPerChannel; i++) {
						this.channels[channel].patterns[i] = new Pattern();
					}
					this.channels[channel].patterns.length = this.patternsPerChannel;
					
						for (let i: number = 0; i < this.barCount; i++) {
							this.channels[channel].bars[i] = 0;
						}
					this.channels[channel].bars.length = this.barCount;
					
					let isDrum: boolean = false;
					if (channelObject.type) {
						isDrum = (channelObject.type == "drum");
					} else {
						// for older files, assume drums are channel 3.
						isDrum = (channel >= 3);
					}
					if (isDrum) drumChannelCount++; else pitchChannelCount++;
					
					for (let i: number = 0; i < this.instrumentsPerChannel; i++) {
						const instrument: Instrument = this.channels[channel].instruments[i];
						let instrumentObject: any = undefined;
						if (channelObject.instruments) instrumentObject = channelObject.instruments[i];
						if (instrumentObject == undefined) instrumentObject = {};
						
						const oldTransitionNames: Dictionary<number> = {"binary": 0};
						const transitionObject = instrumentObject.transition || instrumentObject.envelope; // the transition property used to be called envelope, so try that too.
						instrument.transition = oldTransitionNames[transitionObject] != undefined ? oldTransitionNames[transitionObject] : descriptor("transition").labels.indexOf(transitionObject);
						if (instrument.transition == -1) instrument.transition = 1;
						
						if (instrumentObject.pan != undefined) {
							instrument.pan = Song._clip(0, Config.panMax + 1, Math.round(Config.panCenter + (+instrumentObject.pan) * Config.panCenter / 100));
						} else {
							instrument.pan = Config.panCenter;
						}
						instrument.muted = !!instrumentObject.muted;
						
							if (isDrum) {
								const instrumentTypeIndex: number = Config.instrumentTypeNames.indexOf(instrumentObject.type);
								instrument.type = instrumentTypeIndex == -1 ? InstrumentType.noise : <InstrumentType> instrumentTypeIndex;
								
								if (instrumentObject.volume != undefined) {
									instrument.volume = Song._clip(0, Config.volumeNames.length, Math.round(5 - (instrumentObject.volume | 0) / 20));
							} else {
								instrument.volume = 0;
							}
								const noiseTypeIndex: number = descriptor("noise_type").labels.indexOf(instrumentObject.noiseType);
								instrument.noiseType = noiseTypeIndex == -1 ? NoiseType.basic : <NoiseType> noiseTypeIndex;
								instrument.noiseMode = descriptor("noise_mode").labels.indexOf(instrumentObject.wave);
								if (instrument.noiseMode == -1 && instrumentObject.noise != undefined) instrument.noiseMode = descriptor("noise_mode").labels.indexOf(instrumentObject.noise);
								if (instrument.noiseMode == -1) instrument.noiseMode = 1;
								instrument.pulseNesAccurate = !!instrumentObject.nesAccurate;
								instrument.wave = Config.drumNames.indexOf(instrumentObject.wave);
								if (instrument.wave == -1) instrument.wave = 1;
							} else {
								const instrumentTypeIndex: number = Config.instrumentTypeNames.indexOf(instrumentObject.type);
								instrument.type = instrumentTypeIndex == -1 ? InstrumentType.chip : <InstrumentType> instrumentTypeIndex;
								
								if (instrument.type == InstrumentType.chip) {
								if (instrumentObject.volume != undefined) {
									instrument.volume = Song._clip(0, Config.volumeNames.length, Math.round(5 - (instrumentObject.volume | 0) / 20));
								} else {
									instrument.volume = 0;
								}
								instrument.wave = Config.waveNames.indexOf(instrumentObject.wave);
								if (instrument.wave == -1) instrument.wave = 1;
								
								const oldFilterNames: Dictionary<number> = {"sustain sharp": 1, "sustain medium": 2, "sustain soft": 3, "decay sharp": 4};
								instrument.filter = oldFilterNames[instrumentObject.filter] != undefined ? oldFilterNames[instrumentObject.filter] : descriptor("filter").labels.indexOf(instrumentObject.filter);
								if (instrument.filter == -1) instrument.filter = 0;
								
								instrument.chorus = descriptor("chorus").labels.indexOf(instrumentObject.chorus);
								if (instrument.chorus == -1) instrument.chorus = 0;
								instrument.effect = descriptor("effect").labels.indexOf(instrumentObject.effect);
								if (instrument.effect == -1) instrument.effect = 0;
								} else if (Config.isPulseLikeInstrumentType(instrument.type)) {
									if (instrumentObject.volume != undefined) {
										instrument.volume = Song._clip(0, Config.volumeNames.length, Math.round(5 - (instrumentObject.volume | 0) / 20));
									} else {
										instrument.volume = 0;
									}
									
									if (instrument.type == InstrumentType.vrc6) {
										if (instrumentObject.wave == "sawtooth" || instrumentObject.wave == "saw") {
											instrument.pulseWaveform = 1;
										} else {
											// Default to pulse if missing or unrecognized.
											instrument.pulseWaveform = 0;
										}
									} else {
										if (instrumentObject.wave == "triangle") {
											instrument.pulseWaveform = 1;
										} else {
											// Default to pulse if missing or unrecognized.
											instrument.pulseWaveform = 0;
										}
									}
									
									const pickPulseIndex = (ratio: number): number => {
										const widthRange: number = Config.getPulseWidthRangeForInstrumentType(instrument.type);
										// Accept either a 0..1 ratio or a 0..100 percentage.
										if (ratio > 1.0) ratio /= 100.0;
										let bestIndex: number = widthRange - 1;
										let bestError: number = Number.POSITIVE_INFINITY;
										for (let j: number = 0; j < widthRange; j++) {
											const err: number = Math.abs(Config.getPulseWidthRatioForInstrumentType(instrument.type, j) - ratio);
											if (err < bestError) { bestError = err; bestIndex = j; }
										}
										return bestIndex;
									}
									
									if (instrumentObject.steps != undefined) {
										instrument.pulseSteps = Song._clip(1, Config.pulseStepsMax + 1, instrumentObject.steps | 0);
									} else {
										instrument.pulseSteps = Config.pulseStepsMax;
									}
									
									if (instrumentObject.volumeSteps != undefined) {
										instrument.pulseVolumeSteps = Song._clip(1, Config.pulseStepsMax + 1, instrumentObject.volumeSteps | 0);
									} else {
										instrument.pulseVolumeSteps = instrument.pulseSteps;
									}

									if (instrumentObject.pitchSteps != undefined) {
										instrument.pulsePitchSteps = Song._clip(1, Config.pulseStepsMax + 1, instrumentObject.pitchSteps | 0);
									} else {
										instrument.pulsePitchSteps = instrument.pulseSteps;
									}

									if (instrumentObject.hiPitchSteps != undefined) {
										instrument.pulseHiPitchSteps = Song._clip(1, Config.pulseStepsMax + 1, instrumentObject.hiPitchSteps | 0);
									} else {
										instrument.pulseHiPitchSteps = instrument.pulseSteps;
									}
									
									instrument.pulseNesAccurate = !!instrumentObject.nesAccurate;
									
									const pickTickIndex = (ms: number): number => {
										let bestIndex: number = Config.pulseTickDefaultIndex;
										let bestError: number = Number.POSITIVE_INFINITY;
										for (let j: number = 0; j < Config.pulseTickMsOptions.length; j++) {
											const err: number = Math.abs((Config.pulseTickMsOptions[j] | 0) - ms);
											if (err < bestError) { bestError = err; bestIndex = j; }
										}
										return bestIndex;
									};
									
									instrument.pulseDutyTick = (instrumentObject.dutyTickMs != undefined) ? pickTickIndex(+instrumentObject.dutyTickMs) : Config.pulseTickDefaultIndex;
									instrument.pulseVolumeTick = (instrumentObject.volumeTickMs != undefined) ? pickTickIndex(+instrumentObject.volumeTickMs) : Config.pulseTickDefaultIndex;
									instrument.pulsePitchTick = (instrumentObject.pitchTickMs != undefined) ? pickTickIndex(+instrumentObject.pitchTickMs) : Config.pulseTickDefaultIndex;
									instrument.pulseHiPitchTick = (instrumentObject.hiPitchTickMs != undefined) ? pickTickIndex(+instrumentObject.hiPitchTickMs) : Config.pulseTickDefaultIndex;
									
									if (instrumentObject.dutyCycle != undefined && instrumentObject.dutyCycle.length != undefined) {
										for (let s: number = 0; s < instrument.pulseSequence.length; s++) {
											const ratio: number = (instrumentObject.dutyCycle[s] != undefined) ? +instrumentObject.dutyCycle[s] : 50.0;
											instrument.pulseSequence[s] = pickPulseIndex(ratio);
										}
										instrument.wave = instrument.pulseSequence[0];
									} else if (instrumentObject.pulseWidth != undefined) {
										instrument.wave = pickPulseIndex(+instrumentObject.pulseWidth);
										for (let s: number = 0; s < instrument.pulseSequence.length; s++) instrument.pulseSequence[s] = instrument.wave;
									} else {
										instrument.wave = Config.getPulseWidthRangeForInstrumentType(instrument.type) - 1;
										for (let s: number = 0; s < instrument.pulseSequence.length; s++) instrument.pulseSequence[s] = instrument.wave;
									}
									
									// Pulse step volume sequence (0..15). Default to max volume.
									if (instrumentObject.volumeSequence != undefined && instrumentObject.volumeSequence.length != undefined) {
										for (let s: number = 0; s < instrument.pulseVolumeSequence.length; s++) {
											const value: number = (instrumentObject.volumeSequence[s] != undefined) ? (instrumentObject.volumeSequence[s] | 0) : Config.pulseVolumeMax;
											instrument.pulseVolumeSequence[s] = Song._clip(0, Config.pulseVolumeRange, value);
										}
									} else {
										for (let s: number = 0; s < instrument.pulseVolumeSequence.length; s++) instrument.pulseVolumeSequence[s] = Config.pulseVolumeMax;
									}

									// Pulse pitch sequence: values in -1..+1 semitones (1/8 increments). Default to 0.
									if (instrumentObject.pitchSequence != undefined && instrumentObject.pitchSequence.length != undefined) {
										for (let s: number = 0; s < instrument.pulsePitchSequence.length; s++) {
											const offset: number = (instrumentObject.pitchSequence[s] != undefined) ? +instrumentObject.pitchSequence[s] : 0.0;
											const clamped: number = Math.max(-1.0, Math.min(1.0, offset));
											instrument.pulsePitchSequence[s] = Song._clip(0, Config.pulsePitchRange, Math.round((clamped + 1.0) * 8.0));
										}
									} else {
										for (let s: number = 0; s < instrument.pulsePitchSequence.length; s++) instrument.pulsePitchSequence[s] = Config.pulsePitchCenter;
									}

									// Pulse hi-pitch sequence: values in -12..+12 semitones. Default to 0.
									if (instrumentObject.hiPitchSequence != undefined && instrumentObject.hiPitchSequence.length != undefined) {
										for (let s: number = 0; s < instrument.pulseHiPitchSequence.length; s++) {
											const offset: number = (instrumentObject.hiPitchSequence[s] != undefined) ? (instrumentObject.hiPitchSequence[s] | 0) : 0;
											const clamped: number = Math.max(-12, Math.min(12, offset));
											instrument.pulseHiPitchSequence[s] = Song._clip(0, Config.pulseHiPitchRange, clamped + Config.pulseHiPitchCenter);
										}
									} else {
										for (let s: number = 0; s < instrument.pulseHiPitchSequence.length; s++) instrument.pulseHiPitchSequence[s] = Config.pulseHiPitchCenter;
									}
									
									const oldFilterNames: Dictionary<number> = {"sustain sharp": 1, "sustain medium": 2, "sustain soft": 3, "decay sharp": 4};
									instrument.filter = oldFilterNames[instrumentObject.filter] != undefined ? oldFilterNames[instrumentObject.filter] : descriptor("filter").labels.indexOf(instrumentObject.filter);
									if (instrument.filter == -1) instrument.filter = 0;
								
								instrument.chorus = descriptor("chorus").labels.indexOf(instrumentObject.chorus);
								if (instrument.chorus == -1) instrument.chorus = 0;
								instrument.effect = descriptor("effect").labels.indexOf(instrumentObject.effect);
								if (instrument.effect == -1) instrument.effect = 0;
								
							} else if (instrument.type == InstrumentType.fm) {
								instrument.effect = descriptor("effect").labels.indexOf(instrumentObject.effect);
								if (instrument.effect == -1) instrument.effect = 0;
								
								instrument.algorithm = descriptor("algorithm").labels.indexOf(instrumentObject.algorithm);
								if (instrument.algorithm == -1) instrument.algorithm = 0;
								instrument.feedbackType = descriptor("feedback_type").labels.indexOf(instrumentObject.feedbackType);
								if (instrument.feedbackType == -1) instrument.feedbackType = 0;
								if (instrumentObject.feedbackAmplitude != undefined) {
									instrument.feedbackAmplitude = Song._clip(0, Config.operatorAmplitudeMax + 1, instrumentObject.feedbackAmplitude | 0);
								} else {
									instrument.feedbackAmplitude = 0;
								}
								instrument.feedbackEnvelope = descriptor("feedback_envelope").labels.indexOf(instrumentObject.feedbackEnvelope);
								if (instrument.feedbackEnvelope == -1) instrument.feedbackEnvelope = 0;
								
								for (let j: number = 0; j < Config.operatorCount; j++) {
									const operator: Operator = instrument.operators[j];
									let operatorObject: any = undefined;
									if (instrumentObject.operators) operatorObject = instrumentObject.operators[j];
									if (operatorObject == undefined) operatorObject = {};
									
									operator.frequency = Config.operatorFrequencyNames.indexOf(operatorObject.frequency);
									if (operator.frequency == -1) operator.frequency = 0;
									if (operatorObject.amplitude != undefined) {
										operator.amplitude = Song._clip(0, Config.operatorAmplitudeMax + 1, operatorObject.amplitude | 0);
									} else {
										operator.amplitude = 0;
									}
									operator.envelope = descriptor("feedback_envelope").labels.indexOf(operatorObject.envelope);
									if (operator.envelope == -1) operator.envelope = 0;
								}
							} else {
								throw new Error("Unrecognized instrument type.");
							}
						}
					}
				
					for (let i: number = 0; i < this.patternsPerChannel; i++) {
						const pattern: Pattern = this.channels[channel].patterns[i];
					
						let patternObject: any = undefined;
						if (channelObject.patterns) patternObject = channelObject.patterns[i];
						if (patternObject == undefined) continue;
					
						pattern.instrument = Song._clip(0, this.instrumentsPerChannel, (patternObject.instrument | 0) - 1);
					
						if (patternObject.notes && patternObject.notes.length > 0) {
							const maxNoteCount: number = Math.min(this.beatsPerBar * this.partsPerBeat, patternObject.notes.length >>> 0);
						
							///@TODO: Consider supporting notes specified in any timing order, sorting them and truncating as necessary. 
							let tickClock: number = 0;
							for (let j: number = 0; j < patternObject.notes.length; j++) {
								if (j >= maxNoteCount) break;
							
								const noteObject = patternObject.notes[j];
								if (!noteObject || !noteObject.pitches || !(noteObject.pitches.length >= 1) || !noteObject.points || !(noteObject.points.length >= 2)) {
									continue;
								}
							
								const note: Note = makeNote(0, 0, 0, 0);
								note.pitches = [];
								note.pins = [];
							
								for (let k: number = 0; k < noteObject.pitches.length; k++) {
									const pitch: number = noteObject.pitches[k] | 0;
									if (note.pitches.indexOf(pitch) != -1) continue;
									note.pitches.push(pitch);
									if (note.pitches.length >= 4) break;
								}
								if (note.pitches.length < 1) continue;
							
								let noteClock: number = tickClock;
								let startInterval: number = 0;
								for (let k: number = 0; k < noteObject.points.length; k++) {
									const pointObject: any = noteObject.points[k];
									if (pointObject == undefined || pointObject.tick == undefined) continue;
									const interval: number = (pointObject.pitchBend == undefined) ? 0 : (pointObject.pitchBend | 0);
									const time: number = pointObject.tick | 0;
									const volume: number = (pointObject.volume == undefined) ? 3 : Math.max(0, Math.min(3, Math.round((pointObject.volume | 0) * 3 / 100)));
								
									if (time > this.beatsPerBar * this.partsPerBeat) continue;
									if (note.pins.length == 0) {
										if (time < noteClock) continue;
										note.start = time;
										startInterval = interval;
									} else {
										if (time <= noteClock) continue;
									}
									noteClock = time;
								
									note.pins.push(makeNotePin(interval - startInterval, time - note.start, volume));
								}
								if (note.pins.length < 2) continue;
							
								note.end = note.pins[note.pins.length - 1].time + note.start;
							
									const maxPitch: number = isDrum ? Config.drumCount - 1 : Config.maxPitch;
								let lowestPitch: number = maxPitch;
								let highestPitch: number = 0;
								for (let k: number = 0; k < note.pitches.length; k++) {
									note.pitches[k] += startInterval;
									if (note.pitches[k] < 0 || note.pitches[k] > maxPitch) {
										note.pitches.splice(k, 1);
										k--;
									}
									if (note.pitches[k] < lowestPitch) lowestPitch = note.pitches[k];
									if (note.pitches[k] > highestPitch) highestPitch = note.pitches[k];
								}
								if (note.pitches.length < 1) continue;
							
								for (let k: number = 0; k < note.pins.length; k++) {
									const pin: NotePin = note.pins[k];
									if (pin.interval + lowestPitch < 0) pin.interval = -lowestPitch;
									if (pin.interval + highestPitch > maxPitch) pin.interval = maxPitch - highestPitch;
									if (k >= 2) {
										if (pin.interval == note.pins[k-1].interval && 
											pin.interval == note.pins[k-2].interval && 
											pin.volume == note.pins[k-1].volume && 
											pin.volume == note.pins[k-2].volume)
										{
											note.pins.splice(k-1, 1);
											k--;
										}    
									}
								}
							
								pattern.notes.push(note);
								tickClock = note.end;
							}
						}
					}
				
					for (let i: number = 0; i < this.barCount; i++) {
						this.channels[channel].bars[i] = channelObject.sequence ? Math.min(this.patternsPerChannel, channelObject.sequence[i] >>> 0) : 0;
					}
				}
			}
			
			this.pitchChannelCount = pitchChannelCount;
			this.drumChannelCount = drumChannelCount;
			this.channels.length = this.getChannelCount();
		}
		
		private static _clip(min: number, max: number, val: number): number {
			max = max - 1;
			if (val <= max) {
				if (val >= min) return val;
				else return min;
			} else {
				return max;
			}
		}
		
		public getPattern(channel: number, bar: number): Pattern | null {
			const patternIndex: number = this.channels[channel].bars[bar];
			if (patternIndex == 0) return null;
			return this.channels[channel].patterns[patternIndex - 1];
		}
		
		public getPatternInstrument(channel: number, bar: number): number {
			const pattern: Pattern | null = this.getPattern(channel, bar);
			return pattern == null ? 0 : pattern.instrument;
		}
		
		public getBeatsPerMinute(): number {
			return Math.round(120.0 * Math.pow(2.0, (-4.0 + this.tempo) / 9.0));
		}
		
		// TODO: The instrument itself, or maybe Synth, should determine its fingerprint, not Song. And only FM instruments even need it.
		private readonly _fingerprint: Array<string | number> = [];
		public getChannelFingerprint(instrument: Instrument, channel: number): string {
			let charCount: number = 0;
			if (channel < this.pitchChannelCount) {
				if (instrument.type == InstrumentType.chip) {
					return "c"; // this._fingerprint[charCount++] = "c";
				} else if (instrument.type == InstrumentType.fm) {
					this._fingerprint[charCount++] = "f"
					this._fingerprint[charCount++] = instrument.algorithm;
					this._fingerprint[charCount++] = instrument.feedbackType;
				} else {
					throw new Error("Unknown instrument type.");
				}
			} else {
				return "d"; // this._fingerprint[charCount++] = "d";
			}
			this._fingerprint.length = charCount;
			return this._fingerprint.join("");
		}
	}
	