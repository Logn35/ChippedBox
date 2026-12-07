// MIT. Standalone instrument JSON: BeepBox's instrument object (volume/pan in BeepBox units, or raw units for JummBox/UltraBox)
// plus the ChippedBox extension block. Reuses the song JSON instrument mapper, so field names/labels stay in one place.
import {Instrument} from "./instrument";
import {exportInstrument, importInstrument, rawVolumeFormats} from "./json";
import {oldVolume} from "./mixer";
type Obj = Record<string, any>;
export type InstrumentFlavor = "ChippedBox" | "BeepBox" | "JummBox" | "UltraBox";
export const INSTRUMENT_FLAVORS: readonly InstrumentFlavor[] = ["ChippedBox", "BeepBox", "JummBox", "UltraBox"];
const CUSTOM_HARMONY = 8;
const obj = (v: unknown): Obj => v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};

/** `reverb` is the shared song reverb, written only so other mods hear it; it is not instrument state. */
export function exportInstrumentJson(i: Instrument, drum: boolean, reverb: number, flavor: InstrumentFlavor = "ChippedBox"): Obj {
    const out = exportInstrument(i, reverb);
    const raw = flavor === "JummBox" || flavor === "UltraBox";
    out.chippedbox.mixer = {volume: i.volume, pan: i.pan};
    out.volume = raw ? i.volume : (5 - oldVolume(i.volume)) * 20;
    out.pan = (i.pan - 50) * 2;
    out.effects = out.effects.filter((e: string) => e !== "panning");
    if (i.pan !== 50) out.effects.push("panning");
    // Without the "chord type" effect the mods play chords simultaneously. FM (and custom harmony) give chord notes their
    // own voices; the rest arpeggiate. 75% duty sounds like 25%, while the mods would clamp it to 50%.
    out.chord = i.state.device === 2 || i.state.params.chorus === CUSTOM_HARMONY ? "custom interval" : "arpeggio";
    out.effects.push("chord type");
    if (out.pulseWidth > 50) out.pulseWidth = 100 - out.pulseWidth;
    return {format: flavor, version: 16, isDrum: drum, isMod: false, ...out};
}

/** A shareable preset, as BeepBox's Shift+I copies it: no mix settings (volume, pan, mute, panning effect) and no idle envelopes. */
export function presetInstrumentJson(i: Instrument, drum: boolean, reverb: number): Obj {
    const {volume, pan, chippedbox, ...out}: Obj = exportInstrumentJson(i, drum, reverb);
    const {mixer, muted, ...extension}: Obj = chippedbox;
    return {...out, chippedbox: extension, effects: out.effects.filter((e: string) => e !== "panning"),
        envelopes: out.envelopes.filter((e: Obj) => e.target !== "panning" && e.target !== "none" && e.envelope !== "none")};
}

export interface InstrumentImport { instrument?: Instrument; losses: string[]; error?: string }
/** Accepts a ChippedBox/BeepBox/JummBox/UltraBox instrument object, an array of them (first is used), or the old {instrument, drum} clipboard. */
export function importInstrumentJson(input: unknown, drum: boolean): InstrumentImport {
    const losses: string[] = [];
    let v = obj(input);
    if (Array.isArray(input)) {
        if (!input.length) return {losses, error: "The file contains no instruments."};
        v = obj(input[0]);
        if (input.length > 1) losses.push(`${input.length - 1} more instrument(s) in the file were not imported`);
    }
    if (v.instrument && typeof v.instrument === "object") v = {...obj(v.instrument), isDrum: v.drum ?? v.isDrum};
    if (typeof v.type !== "string") return {losses, error: "This is not an instrument file."};
    if (v.isMod === true || v.type === "mod") return {losses, error: "Mod channel instruments cannot be imported."};
    const isDrum = typeof v.isDrum === "boolean" ? v.isDrum : ["noise", "spectrum", "drumset"].includes(v.type) ? true : undefined;
    if (isDrum !== undefined && isDrum !== drum) return {losses, error: `This instrument is for a ${isDrum ? "drum" : "pitch"} channel; select a ${isDrum ? "drum" : "pitch"} channel first.`};
    const ext = obj(v.chippedbox), mixer = obj(ext.mixer), exact = typeof mixer.volume === "number" && typeof mixer.pan === "number";
    const fmt = String(v.format ?? "").toLowerCase();
    const rawVolume = !exact && (rawVolumeFormats.has(fmt) || (typeof v.volume === "number" && v.volume < 0));
    const source = exact ? {...v, volume: mixer.volume, pan: mixer.pan} : v;
    const instrument = importInstrument(source, drum, rawVolume, exact, losses, "instrument");
    if (!ext.type && typeof v.reverb === "number" && v.reverb > 0) losses.push("reverb is a shared song setting and was not imported");
    return {instrument, losses: [...new Set(losses)]};
}
export const instrumentJsonText = (json: Obj, compact: boolean): string => JSON.stringify(json, null, compact ? undefined : "\t");
