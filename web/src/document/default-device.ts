import { Channel, Pattern, Instrument, type Song } from "../model";

/**
 * Alpha: chip and FM instruments are hidden from the type menu. Songs that
 * already use them keep playing and editing as before; new pitch instruments
 * start as 2A03 pulse instead.
 */
export const HIDDEN_DEVICES: ReadonlySet<string> = new Set(["chip", "fm"]);
/** Alpha: Basic noise is hidden from the drum type menu too; new drum instruments use 2A03 noise. */
export const HIDE_BASIC_NOISE = true;
/** Makes a drum instrument 2A03 noise (the noise device with noise_type 1). */
export function makeNewDrumInstrument(instrument: Instrument): void { instrument.switchDevice(3); instrument.setParam("noise_type", 1); }
/** Alpha: the per-channel instrument modes (0 one per channel, 3 several per channel) are hidden in Channel Settings. */
export const HIDDEN_INSTRUMENT_MODES: ReadonlySet<number> = new Set([0, 3]);
/** Instrument mode for new songs: one instrument per note. */
export const NEW_SONG_INSTRUMENT_MODE = 4;
/** Device key for new pitch instruments (2A03 pulse). */
export const NEW_PITCH_DEVICE = 4;

/** 2A03 Wave values, in the order of the instrument panel's Wave menu. */
const enum Wave { pulse = 0, triangle = 1, dpcm = 2 }
/** The default song is the 2A03 chip, in FamiTracker's order (drum channels always come last here). */
const DEFAULT_PITCH_WAVES: readonly Wave[] = [Wave.pulse, Wave.pulse, Wave.triangle, Wave.dpcm];

/**
 * Turns a freshly created blank song into the default 2A03 layout:
 * Pulse 1, Pulse 2, Triangle, DPCM and 2A03 Noise. Every pitch channel uses
 * octave 3 so written notes play at FamiTracker pitch, as the .ftm importer does.
 */
export function applyNewSongDevices(song: Song): void {
    song.instrumentMode = NEW_SONG_INSTRUMENT_MODE;
    while (song.pitchChannelCount < DEFAULT_PITCH_WAVES.length) {
        const channel = new Channel();
        channel.instruments.push(new Instrument());
        for (let i = 0; i < song.patternsPerChannel; i++) channel.patterns.push(new Pattern());
        channel.bars.push(...Array(song.barCount).fill(0));
        song.channels.splice(song.pitchChannelCount, 0, channel);
        song.pitchChannelCount++;
    }
    for (let c = 0; c < song.getChannelCount(); c++) {
        const channel = song.channels[c], drum = song.getChannelIsDrum(c);
        channel.octave = drum ? 0 : 3;
        for (const instrument of channel.instruments) {
            if (drum) { makeNewDrumInstrument(instrument); continue; }
            instrument.switchDevice(NEW_PITCH_DEVICE);
            instrument.setParam("pulse_waveform", DEFAULT_PITCH_WAVES[c] ?? Wave.pulse);
        }
    }
}
