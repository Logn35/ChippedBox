// MIT. Song-level params (v16 song-param chunk). Mirrors cb-devices/src/song.rs.
// Read the generated registry directly: devices.ts sits in an import cycle with container.ts.
import generated from "../generated/devices.json";

const bpmParam = generated.song_params.find(p => p.id === "bpm")!;
/** Retired v16 song key, accepted and ignored. */
export const NES_FILTER_KEY = 1;
/** BPM of each frozen legacy tempo index, hard-coded (never recomputed with pow). */
export const LEGACY_TEMPO_BPM: readonly number[] = [88, 95, 103, 111, 120, 130, 140, 151, 163, 176, 190, 206, 222, 240, 259];
/** Song BPM is stored as integer hundredths ("centi-BPM"). */
export const BPM_MIN_CENTI: number = bpmParam.min;
export const BPM_MAX_CENTI: number = bpmParam.max;
export const BPM_DEFAULT_CENTI: number = bpmParam.default;
export const BPM_KEY: number = bpmParam.key;
/** Whole-BPM range of the tempo slider; the number box reaches the full range. */
export const BPM_SLIDER_MIN = 1;
export const BPM_SLIDER_MAX = 500;

export function legacyTempoCenti(index: number): number {
    return LEGACY_TEMPO_BPM[Math.max(0, Math.min(14, index | 0))] * 100;
}
/** Nearest legacy tempo index; ties go to the lower index. */
export function nearestLegacyTempo(centi: number): number {
    let best = 0;
    for (let i = 1; i < LEGACY_TEMPO_BPM.length; i++) {
        if (Math.abs(LEGACY_TEMPO_BPM[i] * 100 - centi) < Math.abs(LEGACY_TEMPO_BPM[best] * 100 - centi)) best = i;
    }
    return best;
}
/** Round to hundredths (half away from zero, as Rust f64::round) and clamp; null for NaN/Infinity. */
export function centiFromBpm(bpm: number): number | null {
    if (!Number.isFinite(bpm)) return null;
    const scaled = bpm * 100, rounded = Math.sign(scaled) * Math.round(Math.abs(scaled));
    return Math.max(BPM_MIN_CENTI, Math.min(BPM_MAX_CENTI, rounded));
}
/** Shortest display form: 151, 232.26, 232.5. */
export function formatBpm(centi: number): string {
    return String(centi / 100);
}
