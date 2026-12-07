// Decode optional titles from compatible BeepBox-based editor links.
export const SONG_TEXT_LIMIT = 64;
export const songText = (value: unknown): string => typeof value === "string" ? Array.from(value).slice(0, SONG_TEXT_LIMIT).map(c => c.length===1 && /[\uD800-\uDFFF]/.test(c) ? "\uFFFD" : c).join("") : "";
/** Compatible links use N + two base64 length digits + URI text. */
export function linkName(source: string): string {
    const alphabet="0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
    if(!/^[jug](?:[0-9a-zA-Z])N/.test(source))return "";
    const length=alphabet.indexOf(source[3])*64+alphabet.indexOf(source[4]);
    try {return songText(decodeURIComponent(source.slice(5,5+length)));}catch{return "";}
}
