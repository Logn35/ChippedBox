// MIT. Instrument clipboard, selective paste and instrument file import (behaviour after Slarmoo's Box selective paste / UltraBox instrument import).
import {Instrument, cloneValue} from "../model/instrument";
import {exportInstrumentJson, importInstrumentJson, instrumentJsonText, presetInstrumentJson, type InstrumentImport} from "../model/instrument-json";
import {instrumentClipboard} from "./clipboard";
import {UndoableChange} from "./Change";
import type {SongDocument} from "./SongDocument";

const SELECTIVE_KEY = "chippedbox.selectivePaste";

export class PasteInstrument extends UndoableChange {
    private readonly channel; private readonly index: number; private readonly previous: Instrument;
    constructor(private readonly doc: SongDocument, private readonly next: Instrument) {
        super(false); this.channel = doc.song.channels[doc.channel]; this.index = doc.getCurrentInstrument(); this.previous = this.channel.instruments[this.index];
        this._doForwards(); this._didSomething();
    }
    protected _doForwards(): void { this.channel.instruments[this.index] = this.next; this.doc.notifier.changed(); }
    protected _doBackwards(): void { this.channel.instruments[this.index] = this.previous; this.doc.notifier.changed(); }
}

export interface SelectiveSettings { type: boolean; typeSettings: boolean; filter: boolean; effects: boolean; envelopes: boolean; modulators: boolean }
export const SELECTIVE_FIELDS: ReadonlyArray<{key: keyof SelectiveSettings; label: string}> = [
    {key: "type", label: "Instrument Type"}, {key: "typeSettings", label: "Instrument Type Settings"}, {key: "filter", label: "Filter"},
    {key: "effects", label: "Effects"}, {key: "envelopes", label: "Envelopes"}, {key: "modulators", label: "Sequences and Modulators"},
];
// Slarmoo's defaults: everything but the instrument type.
const DEFAULT_SELECTIVE: SelectiveSettings = {type: false, typeSettings: true, filter: true, effects: true, envelopes: true, modulators: true};
export function loadSelective(): SelectiveSettings {
    try {
        const saved = JSON.parse(localStorage.getItem(SELECTIVE_KEY) ?? "{}");
        return Object.fromEntries(Object.entries(DEFAULT_SELECTIVE).map(([k, v]) => [k, typeof saved?.[k] === "boolean" ? saved[k] : v])) as unknown as SelectiveSettings;
    } catch { return {...DEFAULT_SELECTIVE}; }
}
export function saveSelective(s: SelectiveSettings): void { try { localStorage.setItem(SELECTIVE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } }

function category(id: string): keyof SelectiveSettings {
    if (id === "filter") return "filter";
    if (["effect", "chorus", "transition", "pitch_shift", "detune"].includes(id)) return "effects";
    if (id.endsWith("envelope")) return "envelopes";
    if (id === "modulators") return "modulators";
    return "typeSettings";
}
/** The current instrument with only the chosen parts of `source` applied. Settings of another instrument type are never mixed in. */
export function applySelective(target: Instrument, source: Instrument, s: SelectiveSettings): Instrument {
    const next = new Instrument(); next.copy(target);
    if (s.type && source.state.device !== next.state.device) next.switchDevice(source.state.device);
    const same = source.state.device === next.state.device;
    for (const id of Object.keys(source.state.params)) {
        if (!(id in next.state.params)) continue;
        const c = category(id);
        if (!s[c] || (c === "typeSettings" && !same)) continue;
        next.setParam(id, cloneValue(source.state.params[id]));
    }
    return next;
}

export const notice = {title: "", lines: [] as string[]};
const currentDrum = (doc: SongDocument): boolean => doc.song.getChannelIsDrum(doc.channel);
const current = (doc: SongDocument): Instrument => doc.song.channels[doc.channel].instruments[doc.getCurrentInstrument()];

export function instrumentJson(doc: SongDocument, flavor: Parameters<typeof exportInstrumentJson>[3] = "ChippedBox"): Record<string, unknown> {
    return exportInstrumentJson(current(doc), currentDrum(doc), doc.song.reverb, flavor);
}
/** Compact text for sharing the current instrument as a preset. */
export function presetText(doc: SongDocument): string {
    return instrumentJsonText(presetInstrumentJson(current(doc), currentDrum(doc), doc.song.reverb), true);
}
/** Shift+C: the clipboard holds the same JSON the Export Instrument file does. */
export function copyInstrument(doc: SongDocument): void {
    const json = instrumentJson(doc), text = instrumentJsonText(json, false);
    instrumentClipboard.write(json);
    try { void navigator.clipboard?.writeText(text).catch(() => {}); } catch { /* clipboard unavailable */ }
}
/** Pastes instrument JSON text (or the Shift+C clipboard) over the current instrument; one undo step. */
export function pasteInstrument(doc: SongDocument, text?: string | null, selective?: SelectiveSettings, replaceState = false): InstrumentImport {
    if (text == null) {
        const json = instrumentClipboard.read();
        if (json) text = JSON.stringify(json);
    }
    if (!text) return {losses: [], error: "There is no instrument to paste."};
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return {losses: [], error: "That is not valid JSON."}; }
    let result: InstrumentImport;
    try { result = importInstrumentJson(parsed, currentDrum(doc)); }
    catch { return {losses: [], error: "That is not a valid instrument."}; }
    if (!result.instrument) return result;
    try { doc.record(new PasteInstrument(doc, selective ? applySelective(current(doc), result.instrument, selective) : result.instrument), replaceState); }
    catch (e) { return {losses: result.losses, error: e instanceof Error ? e.message : String(e)}; }
    return result;
}
/** Opens the shared notice dialog after the pending history entry for the paste is written. */
export function showNotice(doc: SongDocument, title: string, lines: string[]): void {
    notice.title = title; notice.lines = lines;
    requestAnimationFrame(() => { doc.openPrompt("instrumentNotice"); doc.notifier.changed(); doc.notifier.notifyWatchers(); });
}
