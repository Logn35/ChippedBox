import type {SampleReference} from "./samples";
export interface DpcmKey {sound: SampleReference; pitch: number; quality: number; gain: number; loop: boolean; start: number | null; trim_start: number; trim_end: number | null}
export type DpcmKit = (DpcmKey | null)[];
export function validateDpcmKit(value: unknown): DpcmKit {
    if (!Array.isArray(value) || value.length > 85) throw Error("Invalid DPCM kit");
    const int = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
    return Array.from(value, k => {
        if (k == null) return null;
        const s=k?.sound;
        if (!s || !int(s.entry,0,0xffffffff) || !("sound" in s ? int(s.sound,0,0xffffffff) : int(s.preset,0,0xffffffff))) throw Error("Invalid DPCM reference");
        const n={sound:"sound" in s?{entry:s.entry,sound:s.sound}:{entry:s.entry,preset:s.preset}, pitch:k.pitch??15,quality:k.quality??15,gain:k.gain??0,loop:k.loop??false,start:k.start??null,trim_start:k.trim_start??0,trim_end:k.trim_end??null};
        if (!int(n.pitch,0,15)||!int(n.quality,0,15)||!int(n.gain,-1200,1200)||typeof n.loop!=="boolean"||(n.start!==null&&!int(n.start,0,127))||!int(n.trim_start,0,0xffffffff)||(n.trim_end!==null&&(!int(n.trim_end,0,0xffffffff)||n.trim_end<=n.trim_start))) throw Error("Invalid DPCM key");
        return n;
    });
}
/** A kit key with this sample entry plays nothing: it loads the DAC counter with its start level. */
export const DAC_LOAD_ENTRY = 0xffffffff;
