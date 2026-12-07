// MIT. Scale preference for new blank songs; loaded songs and URLs are never altered.
import { Config } from "../model";
const KEY = "defaultScale";
export function loadDefaultScale(): number | null {
    try {
        const raw = localStorage.getItem(KEY);
        if (raw === null) return null;
        const value = Number(raw);
        return Number.isInteger(value) && value >= 0 && value < Config.scaleNames.length ? value : null;
    } catch { return null; }
}
export function saveDefaultScale(scale: number): void {
    try { localStorage.setItem(KEY, String(scale)); } catch { /* Preference stays unsaved. */ }
}
