// MIT. Rust-generated device metadata and parameter types.
import generated from "../generated/devices.json";
export type ModClock = { tick: number } | { us: number };
export interface Modulator { target: number; clock: ModClock; values: number[]; loop?: number; release?: number; preset?: number }
export type ParamValue = number | boolean | number[] | Modulator[] | import("./dpcm").DpcmKit;
export interface JsonBinding {
    key: string; labels: string[]; import_aliases: Record<string,number | undefined>; read_keys: string[];
    transform: string; default_on_unknown: number; portable: JsonBinding | null;
    effect: string | null; envelope_target: string | null; index: number | null;
}
export interface ParamDescriptor {
    id: string; key: number; name: string; kind: string; labels: string[]; min: number; max: number;
    length: number | null; default: ParamValue; modulatable: boolean; advanced: boolean; widget: string;
    sanitize: {kind: string; mask?: number; len_param?: string; hook?: string};
    visible_when: {param: string; values: number[]} | null; group: string | null;
    json: JsonBinding;
    legacy: {field: string; url_tag: string; offset: number; write_mask: number;
        since_version: number; until_version: number; payload_index: number | null;
        json_name: string | null; json_transform: string | null; note: string};
}
export const deviceRegistry = generated;
export const paramDescriptors: readonly ParamDescriptor[] = generated.params;
export function descriptor(id: string, params = paramDescriptors): ParamDescriptor {
    const result = params.find(p => p.id === id);
    if (!result) throw new Error(`Unknown instrument parameter: ${id}`);
    return result;
}
export { getInstrumentParam, setInstrumentParam, paramsToJson, paramsFromJson, writeLegacyParam } from "./legacy/bindings";
