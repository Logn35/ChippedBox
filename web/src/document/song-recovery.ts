import type { Song } from "../model";

export interface RecentSong { name: string; time: number; hash: string; }
const key = "cbRecentSongs";
/**
 * Songs ChippedBox itself stored (recent songs, session undo history) are always
 * ChippedBox links; ones saved before the "c" link marker (2026-12-06) get it added.
 */
export function markStoredLink(hash: string): string {
    const body = hash.replace(/^#/, "");
    return body === "" || body[0] === "c" || body[0] === "{" ? hash : (hash.startsWith("#") ? "#c" : "c") + body;
}
/** Bounded local versions; denied storage and malformed entries never affect editing. */
export function recentSongs(): RecentSong[] {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        return Array.isArray(value) ? value.filter((v): v is RecentSong => v && typeof v.name === "string" && typeof v.hash === "string" && Number.isFinite(v.time)).slice(0,100).map(v => ({...v, hash: markStoredLink(v.hash)})) : [];
    } catch { return []; }
}
export function saveRecentSong(song: Song): void {
    try {
        const hash = song.toBase64String(), versions = recentSongs();
        if (versions[0]?.hash === hash) return;
        versions.unshift({name:song.name || "Untitled song",time:Date.now(),hash});
        localStorage.setItem(key, JSON.stringify(versions.slice(0,100)));
    } catch { /* Recovery is best effort, including storage quota and private browsing. */ }
}
