import { legacySequenceModulators } from "./decode";
import type { Instrument as LegacyInstrument } from "./model";
import retired from "./sequence-descriptors.json";
// MIT. Frozen flat-layout adapter for legacy codecs and compatibility tooling.
import { descriptor as activeDescriptor, paramDescriptors, type ParamDescriptor, type ParamValue } from "../devices";
const descriptor = (id: string, params: readonly ParamDescriptor[] = paramDescriptors): ParamDescriptor => (retired.find(p => p.id === id) as ParamDescriptor | undefined) ?? activeDescriptor(id, params);
function binding(container: object, param: ParamDescriptor): [Record<string, unknown>, string] {
    const keys = param.legacy.field.split(".");
    let target = container as Record<string, unknown>;
    for (const key of keys.slice(0, -1)) target = target[key] as Record<string, unknown>;
    return [target, keys[keys.length - 1]];
}
export function getInstrumentParam(container: object, id: string, params = paramDescriptors): ParamValue {
    if (id === "modulators") return legacySequenceModulators(container as LegacyInstrument);
    const p = descriptor(id, params);
    if (!p.legacy.field) return Array.isArray(p.default) ? p.default.slice() : p.default;
    const [target, key] = binding(container, p);
    const value = target[key] as ParamValue;
    return Array.isArray(value) ? value.slice() : value;
}
export function setInstrumentParam(container: object, id: string, value: ParamValue, params = paramDescriptors): void {
    if (!descriptor(id, params).legacy.field) return;
    const [target, key] = binding(container, descriptor(id, params));
    // Preserve readonly sequence identity used by prospective canvas edits.
    if (Array.isArray(target[key]) && Array.isArray(value)) (target[key] as number[]).splice(0, (target[key] as number[]).length, ...value as number[]);
    else target[key] = value;
}
/** Test/container JSON. This is deliberately separate from the historical song JSON. */
export function paramsToJson(container: object, params = paramDescriptors): Record<string, ParamValue> {
    return Object.fromEntries(params.map(p => [p.id, getInstrumentParam(container, p.id, params)]));
}
export function paramsFromJson(container: object, json: Record<string, ParamValue>, params = paramDescriptors): void {
    for (const p of params) if (p.id in json) setInstrumentParam(container, p.id, json[p.id], params);
}

/** Emit one existing legacy tag. Call order and historical version handling stay with the song adapter. */
export function writeLegacyParam(buffer: number[], alphabet: readonly number[], container: object, id: string): void {
    const p = descriptor(id), value = getInstrumentParam(container, id);
    buffer.push(p.legacy.url_tag.charCodeAt(0));
    if (Array.isArray(value)) for (const entry of (value as number[]).slice(0, p.length ?? value.length)) buffer.push(alphabet[entry]);
    else buffer.push(alphabet[(typeof value === "boolean" ? Number(value) : value) + p.legacy.offset]);
}
