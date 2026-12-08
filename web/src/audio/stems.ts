// MIT. Per-channel (stem) export helpers. They work on decoded copies of the song,
// so the open document, its URL, mute state and undo history are never touched.
import {Song} from "../model";
import {channelDisplayName} from "../model/channel-names";

/** The song's wire string with only `channel` audible (also when that channel is muted in the song). */
export function soloSong(wire: string, channel: number): string {
	const copy = new Song(wire);
	copy.channels.forEach((c, index) => { c.muted = index !== channel; });
	return copy.toBase64String();
}

/** `<base> - <channel name><extension>` per channel; clashing names get the channel number. */
export function stemFileNames(song: Song, channels: ReadonlyArray<number>, base: string, extension: string): string[] {
	const names = channels.map(index => channelDisplayName(song, index).replace(/[<>:"\/\\|?*\u0000-\u001f]/g, "").replace(/[. ]+$/, "").trim() || "Channel " + (index + 1));
	// Zip extractors on Windows and macOS compare names without case.
	const keys = names.map(name => name.toLowerCase());
	const used = new Set<string>();
	return names.map((name, i) => {
		let unique = keys.indexOf(keys[i]) === keys.lastIndexOf(keys[i]) ? name : name + " " + (channels[i] + 1);
		while (used.has(unique.toLowerCase())) unique += " " + (channels[i] + 1);
		used.add(unique.toLowerCase());
		return (base ? base + " - " : "") + unique + extension;
	});
}
