// MIT, John Nesky and contributors. Scale names and pitch flags.
export const scaleNames = ["Free", "Major", "Minor", "Mixolydian", "Lydian", "Dorian", "Phrygian", "Locrian", "Lydian Dominant", "Phrygian Dominant", "Harmonic Major", "Harmonic Minor", "Melodic Minor", "Blues", "Altered", "Major Pentatonic", "Minor Pentatonic", "Whole Tone", "Octatonic", "Hexatonic"] as const;
export const scaleFlags: ReadonlyArray<ReadonlyArray<boolean>> = [
[true, true, true, true, true, true, true, true, true, true, true, true],
[true, false, true, false, true, true, false, true, false, true, false, true],
[true, false, true, true, false, true, false, true, true, false, true, false],
[true, false, true, false, true, true, false, true, false, true, true, false],
[true, false, true, false, true, false, true, true, false, true, false, true],
[true, false, true, true, false, true, false, true, false, true, true, false],
[true, true, false, true, false, true, false, true, true, false, true, false],
[true, true, false, true, false, true, true, false, true, false, true, false],
[true, false, true, false, true, false, true, true, false, true, true, false],
[true, true, false, false, true, true, false, true, true, false, true, false],
[true, false, true, false, true, true, false, true, true, false, false, true],
[true, false, true, true, false, true, false, true, true, false, false, true],
[true, false, true, true, false, true, false, true, false, true, false, true],
[true, false, false, true, false, true, true, true, false, false, true, false],
[true, true, false, true, true, false, true, false, true, false, true, false],
[true, false, true, false, true, false, false, true, false, true, false, false],
[true, false, false, true, false, true, false, true, false, false, true, false],
[true, false, true, false, true, false, true, false, true, false, true, false],
[true, false, true, true, false, true, true, false, true, true, false, true],
[true, false, false, true, true, false, false, true, true, false, false, true]
];
export const legacyScaleMap = [15,16,0,0,0,13,1,2,0,0,17,0] as const;
export const migrateScale = (index: number): number => legacyScaleMap[index] ?? 0;
export const legacyScale = (index: number): number => {const old=legacyScaleMap.indexOf(index as never);return index===0 || old<0 ? 11 : old;};
export function jsonScale(value: unknown): number | undefined {
 const aliases: Record<string,string> = {major:"Major",minor:"Minor",chromatic:"Free"};
 const i=scaleNames.indexOf((aliases[String(value)] ?? value) as never);return i<0?undefined:i;
}
