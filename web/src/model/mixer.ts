// Mixer units; frozen codecs migrate at their boundary.
export const legacyVolumes = [0, -4, -7, -11, -14, -25] as const;
export const migrateVolume = (v: number): number => legacyVolumes[Math.max(0, Math.min(5, Math.round(v)))];
export const migratePan = (v: number): number => Math.round(Math.max(0, Math.min(8,v)) * 100 / 8);
export const volumeGain = (v: number): number => v === -25 ? 0 : Math.pow(2, 0.1428 * v);
export function panGains(value: number): [number, number] {
    if(value === 50) return [1,1]; // Preserve default-song audio exactly.
    const pan=Math.max(-1,Math.min(1,(value-50)/50));
    return [Math.cos((1+pan)*Math.PI*.25)*1.414,Math.cos((1-pan)*Math.PI*.25)*1.414];
}
export const oldVolume = (v: number): number => legacyVolumes.reduce<number>((best,x,i)=>Math.abs(x-v)<Math.abs(legacyVolumes[best]-v)?i:best,0);
