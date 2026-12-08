// MIT. Channel names follow the channel's icon: "2A03 1", "VRC6 2", "Noise 1", "Layered 1".
// Automatic numbers count channels of the same kind from the top, skipping numbers held by renamed
// channels. A renamed channel keeps its name and the number it had when renamed (Channel.number).
import type {Channel, Song} from "./index";
import {deviceRegistry} from "./devices";

export type ChannelKind = "2a03" | "vrc6" | "noise-2a03" | "noise" | "fm" | "chip" | "layers";

const LABELS: Record<ChannelKind, string> = {"2a03": "2A03", vrc6: "VRC6", "noise-2a03": "Noise", noise: "Noise", fm: "FM", chip: "Chip", layers: "Layered"};

/** The channel's icon kind: its instruments' device, or "layers" when they differ. */
export function channelKind(channel: Channel): ChannelKind {
    let first: ChannelKind | null = null;
    for (const inst of channel.instruments) {
        const dev = deviceRegistry.devices.find(d => d.key === inst.state.device)?.id;
        const kind: ChannelKind = dev === "fm" ? "fm" : dev === "2a03_pulse" ? "2a03" : dev === "vrc6" ? "vrc6"
            : dev === "noise" ? (inst.state.params.noise_type === 1 ? "noise-2a03" : "noise") : "chip";
        if (first === null) first = kind;
        else if (first !== kind) return "layers";
    }
    return first ?? "chip";
}

export function channelKindLabel(channel: Channel): string { return LABELS[channelKind(channel)]; }

/** Every channel's number, in channel order. */
export function channelNumbers(song: Song): number[] {
    const labels = song.channels.map(channelKindLabel);
    const frozen = (c: Channel) => c.name !== "" && c.number > 0;
    const taken = new Map<string, Set<number>>();
    song.channels.forEach((c, i) => { if (frozen(c)) { const set = taken.get(labels[i]) ?? new Set<number>(); set.add(c.number); taken.set(labels[i], set); } });
    const next = new Map<string, number>();
    return song.channels.map((c, i) => {
        if (frozen(c)) return c.number;
        const set = taken.get(labels[i]) ?? new Set<number>();
        let n = next.get(labels[i]) ?? 1;
        while (set.has(n)) n++;
        next.set(labels[i], n + 1);
        return n;
    });
}

/** The name the editor shows: the custom name, or kind and number ("2A03 2"). */
export function channelDisplayName(song: Song, index: number): string {
    const channel = song.channels[index];
    return channel.name || `${channelKindLabel(channel)} ${channelNumbers(song)[index]}`;
}
