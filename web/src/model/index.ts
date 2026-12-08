import {scaleNames, scaleFlags} from "./scales";
import {playbackParts} from "./rhythm";
import {type SampleEntry, importSampleList} from "./samples";
import { Instrument, newState, readParam } from "./instrument";
export { Instrument } from "./instrument";
import { readContainer, writeContainer, type ContainerSong } from "./container";
import {songText, linkName} from "./song-metadata";
import { decodeLegacy } from "./legacy/decode";
import { BPM_DEFAULT_CENTI } from "./song-params";
import { exportJson, importJson } from "./json";
import { descriptor } from "./devices";
import { inverseRealFourierTransform, scaleElementsByFactor } from "./FFT";
export const NEWER_LINK_NOTICE = "This link was made with a newer version of BeepBox (3.0 or later), which ChippedBox can't open yet.";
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

/// <reference path="FFT.ts" />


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
		public static readonly scaleNames: readonly string[] = scaleNames;
        public static readonly scaleFlags = scaleFlags;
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
		public static readonly partNames: ReadonlyArray<string> = ["÷3 (triplets)", "÷4 (standard)", "÷6", "÷8", "÷12", "freehand"];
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
		public static readonly transitionNames: ReadonlyArray<string> = ["seamless", "sudden", "smooth", "slide", "portamento", "continue"];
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
		public static readonly panMax: number = 100;
		public static readonly panCenter: number = 50;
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
			if (Number(readParam(instrument, "noise_type")) == NoiseType.twoA03) {
				return Config.get2A03NoiseWave(Number(readParam(instrument, "noise_mode")));
			}
			return Config.getDrumWave(Number(readParam(instrument, "wave")));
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
		public instruments: number[] = [0];
        public get instrument(): number { return this.instruments[0] ?? 0; }
        public set instrument(value: number) { this.instruments = [value]; }
		
		public cloneNotes(): Note[] {
			const result: Note[] = [];
			for (const oldNote of this.notes) {
				const newNote: Note = makeNote(-1, oldNote.start, oldNote.end, 15);
				newNote.instrument = oldNote.instrument;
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
	

	export class Channel {
        public name: string = "";
        /** A renamed channel keeps the number it had when renamed (0: numbered automatically; see channel-names.ts). */
        public number: number = 0;
		public octave: number = 0;
        public get muted(): boolean { return this.instruments.length > 0 && this.instruments.every(i => i.muted); }
        public set muted(value: boolean) { for (const instrument of this.instruments) instrument.muted = value; }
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
		
        private _name = "Untitled";
        public octave = 0;
        private _author = "Author";
        public get name(): string {return this._name;}
        public set name(value: string) {this._name=songText(value) || "Untitled";}
        public get author(): string {return this._author;}
        public set author(value: string) {this._author=songText(value) || "Author";}
		public scale!: number;
		public key!: number;
		/** Tempo in hundredths of a BPM (centi-BPM), 100..99999. */
		public bpm!: number;
        public samples: SampleEntry[] = [];
		public reverb!: number;
		public beatsPerBar!: number;
		public barCount!: number;
		public patternsPerChannel!: number;
		public partsPerBeat!: number;
        public rhythm = 4;
        public voicePartsPerBeat = 4;
		public instrumentsPerChannel!: number;
        // 4 is reserved for the later per-note mode.
        public instrumentMode: 0 | 1 | 2 | 3 | 4 = 1;
        public get layeredInstruments(): boolean { return this.instrumentMode === 2 || this.instrumentMode === 3; }
        public get patternInstruments(): boolean { return this.instrumentMode === 1 || this.instrumentMode === 2; }
        public getMaxInstrumentsPerChannel(): number { return this.instrumentMode===4 || this.patternInstruments ? 10 : this.layeredInstruments ? 4 : 1; }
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
			this.name="";this.author="";this.octave=0;
            this.instrumentMode = 1;
            this.samples = [];
            this.scale = 0;
			this.key = Config.keyNames.length - 1;
			this.loopStart = 0;
			this.loopLength = 4;
			this.bpm = BPM_DEFAULT_CENTI;
			this.reverb = 0;
			this.beatsPerBar = 8;
			this.barCount = 16;
			this.patternsPerChannel = 8;
			this.partsPerBeat = 24; this.rhythm=4; this.voicePartsPerBeat=4;
			this.instrumentsPerChannel = 1;
			
			if (andResetChannels) {
				this.pitchChannelCount = 3;
				this.drumChannelCount = 1;
				for (let channelIndex = 0; channelIndex < this.getChannelCount(); channelIndex++) {
					if (this.channels.length <= channelIndex) {
						this.channels[channelIndex] = new Channel();
					}
					const channel: Channel = this.channels[channelIndex];
					channel.name = "";
					channel.number = 0;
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
                    if (this.getChannelIsDrum(channelIndex)) for (const instrument of channel.instruments) instrument.state = newState(3);
				
					for (let bar = 0; bar < this.barCount; bar++) {
						channel.bars[bar] = 0;
					}
					channel.bars.length = this.barCount;
				}
				this.channels.length = this.getChannelCount();
			}
		}
		
        public toBase64String(): string { return writeContainer.call(this); }
        public fromBase64String(compressed: string): void {
            this.importLosses=[];this.newerLink=false;
            const parts = compressed.replace(/%7c/ig,"|").split("|");
            let source = parts[0].replace(/^[\x00-\x20]*#?/, "");
            if (source.length === 0) { this.initToDefault(true); this.scale = Config.scaleNames.indexOf("Free"); return; } // New songs (empty hash, File > New) start on the Free scale (user, 2026-12-03); links and JSON keep their own scale.
            if(source[0] === "{") { this.fromJsonObject(JSON.parse(source)); return; }
            // ChippedBox links start with "c" (2026-12-06); the rest is a v16 container ("g…") or an older ChippedBox/BeepBox version.
            const marked=source[0]==="c";
            if(marked) source=source.slice(1);
            if(marked && source.length===0) { this.initToDefault(true); this.scale = Config.scaleNames.indexOf("Free"); return; }
            const foreign=!marked && /^[jug][0-9a-zA-Z]N/.test(source);
            // Unmarked links other than BeepBox 2.x (versions 2-6) or foreign titles come from BeepBox 3.0+ (or old unmarked ChippedBox builds).
            if(!marked && !foreign && !/^[2-6]/.test(source)) {
                this.initToDefault(true); this.scale = Config.scaleNames.indexOf("Free");
                this.newerLink=true;this.newerLinkLoads++;this.importLosses.push(NEWER_LINK_NOTICE);
                return;
            }
            if(foreign) this.initToDefault(true);
            else this.loadContainer(source[0] === "g" && marked ? readContainer(source) : decodeLegacy(source), source[0] === "g" && marked);
            if(foreign){this.name=linkName(source);this.importLosses.push("Foreign link title imported; musical data requires JSON import.");}
            if(parts.length>1)this.samples=importSampleList(parts.slice(1),this.importLosses);
        }
        private loadContainer(song: ContainerSong, retainSession = false): void {
            // Mixed old instrument mute bits load as an unmuted channel.
            for (const channel of song.channels) { const muted=channel.instruments.every(i=>i.muted); for(const i of channel.instruments)i.muted=muted; }
            if (retainSession) song.channels.forEach((c, channel) => c.instruments.forEach((decoded, index) => {
                const current = this.channels[channel]?.instruments[index];
                if (!current) return;
                current.switchDevice(decoded.state.device);
                current.state = decoded.state;
                current.volume = decoded.volume; current.pan = decoded.pan; current.muted = decoded.muted;
                c.instruments[index] = current;
            }));
            // Frozen decoding resets patterns in place. Editors retain these objects during
            // prospective gestures, including when the legacy encoder rejects a transient note.
            const channels = song.channels.map((decoded, index) => {
                decoded.patterns = decoded.patterns.map(p=> {const result=new Pattern();result.notes=p.notes;result.instruments=p.instruments?.slice() ?? [p.instrument];return result;});
                const current = this.channels[index];
                if (!current) return Object.assign(new Channel(), decoded, {patterns:decoded.patterns as Pattern[]});
                current.name = decoded.name ?? "";
                current.number = decoded.number ?? 0;
                current.octave = decoded.octave;
                current.bars.splice(0, current.bars.length, ...decoded.bars);
                const patterns = decoded.patterns.map((pattern, p) => {
                    const existing = current.patterns[p];
                    if (!existing) return pattern as Pattern;
                    existing.instruments = pattern.instruments?.slice() ?? [pattern.instrument];
                    existing.notes.splice(0, existing.notes.length, ...pattern.notes);
                    return existing;
                });
                current.patterns.splice(0, current.patterns.length, ...patterns);
                current.instruments.splice(0, current.instruments.length, ...decoded.instruments);
                return current;
            });
            Object.assign(this, {octave:0,name:"",author:"",samples: [], instrumentMode: 1, ...song, channels: this.channels});
            this.channels.splice(0, this.channels.length, ...channels);
        }
        public toJsonObject(enableIntro = true, loopCount = 1, enableOutro = true): Object {
            return exportJson(this, enableIntro, loopCount, enableOutro);
        }
        public importLosses: string[] = [];
        /** True when the last link loaded was written by BeepBox 3.0+ (or an old unmarked build); the song is then blank and the editor shows a notice. */
        public newerLink = false;
        /** Counts newer-link loads, so the editor shows its pop-up once per load. */
        public newerLinkLoads = 0;
        public fromJsonObject(jsonObject: any): void { const result=importJson(jsonObject);this.loadContainer(result.song);this.importLosses=result.losses; }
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
		
        /** Voice updates retain the legacy rhythm cadence during the storage migration. */
        public get ticksPerBeat(): number { return playbackParts(this) * 4; }

		public getBeatsPerMinute(): number {
			return this.bpm / 100;
		}
		
		// TODO: The instrument itself, or maybe Synth, should determine its fingerprint, not Song. And only FM instruments even need it.
		private readonly _fingerprint: Array<string | number> = [];
		public getChannelFingerprint(instrument: Instrument, channel: number): string {
			let charCount: number = 0;
			if (channel < this.pitchChannelCount) {
				if (instrument.state.device === 1) {
					return "c"; // this._fingerprint[charCount++] = "c";
				} else if (instrument.state.device === 2) {
					this._fingerprint[charCount++] = "f"
					this._fingerprint[charCount++] = Number(readParam(instrument, "algorithm"));
					this._fingerprint[charCount++] = Number(readParam(instrument, "feedback_type"));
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
	
