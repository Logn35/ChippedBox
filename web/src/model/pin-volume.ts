// Four-step dragging; fine values remain available through URL/JSON.
export function snapPinVolume(volume: number, delta: number): number {
    const steps = Math.round(delta);
    if (!steps) return volume;
    return Math.max(0, Math.min(15, (steps > 0 ? Math.floor(volume / 5) + steps : Math.ceil(volume / 5) + steps) * 5));
}
