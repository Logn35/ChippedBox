import {legacyScale, jsonScale} from "../scales";
import {oldVolume} from "../mixer";
import {wireParts} from "../rhythm";
import { sequenceFields, sequenceValue } from "./sequence-adapter";
// MIT. Frozen JSON and MIDI compatibility boundary; public export behavior is unchanged.
import {Song, Instrument as LegacyInstrument} from "./model";
import {deviceRegistry, setInstrumentParam} from "../devices";
import {fromLegacySong} from "./decode";
import type {ContainerSong} from "../container";
import {nearestLegacyTempo} from "../song-params";
export function importLegacyJson(json: unknown): ContainerSong {
    const song = new Song(); song.fromJsonObject(json); const result=fromLegacySong(song);result.scale=jsonScale((json as {scale?:unknown}|null)?.scale) ?? result.scale;result.channels.forEach((c,ci)=>c.name=Array.from(String((json as {channels?:{name?:string}[]} | null)?.channels?.[ci]?.name ?? "")).slice(0,15).join(""));return result;
}
/** Compatibility projection through the existing, unchanged public JSON implementation. */
export function toLegacySong(source: ContainerSong): Song {
    const song=wireParts(source);
    const legacy = new Song();
    Object.assign(legacy, song, {scale:legacyScale(song.scale)});
    delete (legacy as {bpm?: number}).bpm;
    legacy.tempo = nearestLegacyTempo(song.bpm);
    const count=Math.max(...song.channels.map(c=>c.instruments.length));legacy.instrumentsPerChannel=count;
    const converted = song.channels.map(c => ({...c, patterns:c.patterns.map(p=>({...p,notes:p.notes.map(n=>({...n,pins:n.pins.map(pin=>({...pin,volume:pin.volume/5}))}))})), instruments: Array.from({length:count},(_,index)=>c.instruments[index] ?? c.instruments[0]).map(i => {
        const old = new LegacyInstrument();
        old.setTypeAndReset(deviceRegistry.devices.find(d => d.key === i.state.device)!.legacy_type);
        for (const [id, value] of Object.entries({...i.inactive, ...i.state.params})) setInstrumentParam(old, id, value);
        if (i.state.params.modulators) for (const fields of sequenceFields) for (const id of fields.slice(0,3)) setInstrumentParam(old, id as string, sequenceValue(i,id as string)!);
        old.volume = oldVolume(i.volume); old.pan = Math.round(i.pan*8/100); old.muted = i.muted;
        return old;
    })}));
    // Song exposes a readonly array identity, so assign only after the structural copy.
    Object.assign(legacy, {channels: converted});
    return legacy;
}

export function exportLegacyJson(song: ContainerSong, enableIntro = true, loopCount = 1, enableOutro = true): Object {
    return toLegacySong(song).toJsonObject(enableIntro, loopCount, enableOutro);
}
/** MIDI's historical text event is part of its byte-compatible export contract.
 * Editor/share/playback URLs always use Song.toBase64String (v16).
 */
export function exportLegacyMidiLink(song: ContainerSong): string { return toLegacySong(song).toBase64String(); }
