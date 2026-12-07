import {migrateScale} from "../scales";
import {migrateVolume,migratePan} from "../mixer";
import {fixedParts} from "../rhythm";
import { sequenceDescriptors } from "./sequence-adapter";
// MIT. Transitional frozen-format boundary. No new params belong in this path.
import {Song, Config, Instrument as LegacyInstrument} from "./model";
import {getInstrumentParam, paramDescriptors} from "../devices";
import {deviceRegistry, type Modulator} from "../devices";
import {Instrument, isMixer} from "../instrument";
import type {ContainerSong} from "../container";
import {legacyTempoCenti} from "../song-params";
export function fromLegacySong(song: Song): ContainerSong {
    const {tempo, ...rest} = song;
    for(const c of song.channels)for(const p of c.patterns)for(const n of p.notes)for(const pin of n.pins)pin.volume *= 5;
    return fixedParts({...rest, scale:migrateScale(song.scale), bpm: legacyTempoCenti(tempo), channels: song.channels.map(c => ({...c, instruments: c.instruments.map(old => {
        const d = deviceRegistry.devices.find(d => d.legacy_type === old.type)!;
        const instrument = new Instrument();
        instrument.inactive = Object.fromEntries([...paramDescriptors, ...sequenceDescriptors].filter(p => !isMixer(p.id)).map(p => [p.id,getInstrumentParam(old,p.id)]));
        instrument.state = {device: d.key, params: Object.fromEntries(d.params.filter(u => !isMixer(u.param)).map(u => [u.param, getInstrumentParam(old, u.param)]))};
        if (d.params.some(u => u.param === "modulators")) instrument.state.params.modulators = legacySequenceModulators(old);
        instrument.volume = migrateVolume(old.volume); instrument.pan = migratePan(old.pan); instrument.muted = old.muted;
        return instrument;
    })})), getChannelCount() { return this.pitchChannelCount + this.drumChannelCount; },
        getChannelIsDrum(channel: number) { return channel >= this.pitchChannelCount; }});
}
export function decodeLegacy(input: string): ContainerSong { return fromLegacySong(new Song(input)); }

/** Shared by URL and JSON import, after legacy defaults have been applied. */
export function legacySequenceModulators(old: LegacyInstrument): Modulator[] {
    if (old.type !== 3 && old.type !== 4) return [];
    return [
        [old.pulseSequence, old.pulseSteps, old.pulseDutyTick, 0, old.type === 4 ? 0 : 3],
        [old.pulseVolumeSequence, old.pulseVolumeSteps, old.pulseVolumeTick, 0, 15],
        [old.pulsePitchSequence, old.pulsePitchSteps, old.pulsePitchTick, 8, 0],
        [old.pulseHiPitchSequence, old.pulseHiPitchSteps, old.pulseHiPitchTick, 12, 0],
    ].flatMap(([seq, len, rate, centre, neutral], index) => {
        const values = (seq as number[]).slice(0, len as number).map(v => v - (centre as number));
        return values.every(v => v === neutral) ? [] : [{target:index+1, clock:{us:Config.pulseTickMsOptions[rate as number]*1000}, values}];
    });
}
