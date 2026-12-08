import { Checkbox } from "../ui/Checkbox";
import { exportLegacyMidi } from "../../model/legacy/midi";
import { SongDocument } from "../../document/SongDocument";
import { html } from "../shell/html";
import type { SongEditor } from "../shell/SongEditor";
import { submitOnEnter, type Prompt } from "./Prompt";
import { renderExport } from "../../audio/export";
import { encodeMp3 } from "../../audio/mp3";
import { exportSongHtml } from "../../audio/html-export";
import { soloSong, stemFileNames } from "../../audio/stems";
import { zipStore, type ZipEntry } from "../../audio/zip";
import { channelDisplayName } from "../../model/channel-names";
import { NumberBox, SelectRow, createIcon } from "../ui";
/*
Original BeepBox export code:
Copyright (C) 2018 John Nesky

Permission is hereby granted, free of charge, to any person obtaining a copy of 
this software and associated documentation files (the "Software"), to deal in 
the Software without restriction, including without limitation the rights to 
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies 
of the Software, and to permit persons to whom the Software is furnished to do 
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all 
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR 
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, 
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE 
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER 
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, 
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE 
SOFTWARE.
*/

declare global { interface ArrayBufferConstructor { transfer: (source: ArrayBuffer, length: number) => ArrayBuffer; } }

// Polyfill for ArrayBuffer.transfer (used by the legacy MIDI writer).
if (!ArrayBuffer.transfer) {
	ArrayBuffer.transfer = function(source: ArrayBuffer, length: number): ArrayBuffer {
		const dest = new ArrayBuffer(length);
		new Uint8Array(dest).set(new Uint8Array(source, 0, Math.min(source.byteLength, length)));
		return dest;
	};
}

const {button, div, input, span, text} = html;
type LegacyNavigator = Navigator & {
	msSaveOrOpenBlob?: (blob: Blob, defaultName?: string) => boolean;
};

type ExportFormat = "wav" | "mp3" | "midi" | "json" | "html";
const FORMATS: ReadonlyArray<{value: ExportFormat; label: string}> = [
	{value: "wav", label: "Export to .wav file"},
	{value: "mp3", label: "Export to .mp3 file"},
	{value: "midi", label: "Export to .midi file"},
	{value: "json", label: "Export to .json file"},
	{value: "html", label: "Export to .html file"},
];
const FORMAT_KEY = "chippedbox.exportFormat";
export const COMPACT_KEY = "chippedbox.exportCompactJson";
export function readCompact(): boolean { try { return window.localStorage.getItem(COMPACT_KEY) === "1"; } catch { return false; } }

export function save(blob: Blob, name: string): void {
	const legacyNavigator: LegacyNavigator = navigator;
	if (legacyNavigator.msSaveOrOpenBlob) {
		legacyNavigator.msSaveOrOpenBlob(blob, name);
		return;
	}

	const anchor: HTMLAnchorElement = document.createElement("a");
	if (anchor.download != undefined) {
		const url: string = URL.createObjectURL(blob);
		setTimeout(function() { URL.revokeObjectURL(url); }, 60000);
		anchor.href = url;
		anchor.download = name;
		// Chrome bug regression: We need to delay dispatching the click
		// event. Seems to be related to going back in the browser history.
		// https://bugs.chromium.org/p/chromium/issues/detail?id=825100
		setTimeout(function() { anchor.dispatchEvent(new MouseEvent("click")); }, 0);
	} else if (navigator.vendor.indexOf("Apple") > -1) {
		// Safari 10.1 doesn't need this hack, delete it later.
		const reader = new FileReader();
		reader.onloadend = function() {
			if (typeof reader.result != "string") return;
			const url = reader.result.replace(/^data:[^;]*;/, 'data:attachment/file;');
			if (!window.open(url, "_blank")) window.location.href = url;
		};
		reader.readAsDataURL(blob);
	} else {
		const url: string = URL.createObjectURL(blob);
		setTimeout(function() { URL.revokeObjectURL(url); }, 60000);
		if (!window.open(url, "_blank")) window.location.href = url;
	}
}

function encodeWav(recordedLeft: Float32Array, recordedRight: Float32Array, sampleRate: number): Blob {
	const sampleFrames = recordedLeft.length;
	const wavChannelCount = 2;
	const bytesPerSample: number = 2;
	const bitsPerSample: number = 8 * bytesPerSample;
	const sampleCount: number = wavChannelCount * sampleFrames;

	const totalFileSize: number = 44 + sampleCount * bytesPerSample;

	let index: number = 0;
	const arrayBuffer: ArrayBuffer = new ArrayBuffer(totalFileSize);
	const data: DataView = new DataView(arrayBuffer);
	data.setUint32(index, 0x52494646, false); index += 4;
	data.setUint32(index, 36 + sampleCount * bytesPerSample, true); index += 4; // size of remaining file
	data.setUint32(index, 0x57415645, false); index += 4;
	data.setUint32(index, 0x666D7420, false); index += 4;
	data.setUint32(index, 0x00000010, true); index += 4; // size of following header
	data.setUint16(index, 0x0001, true); index += 2; // not compressed
	data.setUint16(index, wavChannelCount, true); index += 2; // channel count
	data.setUint32(index, sampleRate, true); index += 4; // sample rate
	data.setUint32(index, sampleRate * bytesPerSample * wavChannelCount, true); index += 4; // bytes per second
	data.setUint16(index, bytesPerSample * wavChannelCount, true); index += 2; // block align
	data.setUint16(index, bitsPerSample, true); index += 2; // bits per sample
	data.setUint32(index, 0x64617461, false); index += 4;
	data.setUint32(index, sampleCount * bytesPerSample, true); index += 4;

	// Interleaved 16-bit stereo samples.
	const maxValue: number = (1 << (bitsPerSample - 1)) - 1;
	for (let i: number = 0; i < sampleFrames; i++) {
		const left: number = Math.max(-1.0, Math.min(1.0, recordedLeft[i]));
		const right: number = Math.max(-1.0, Math.min(1.0, recordedRight[i]));
		data.setInt16(index, Math.floor(left * maxValue), true); index += 2;
		data.setInt16(index, Math.floor(right * maxValue), true); index += 2;
	}
	return new Blob([arrayBuffer], {type: "audio/wav"});
}

function readFormat(): ExportFormat {
	try {
		const stored = window.localStorage.getItem(FORMAT_KEY);
		if (FORMATS.some(f => f.value === stored)) return stored as ExportFormat;
	} catch {}
	return "mp3";
}

export class ExportPrompt implements Prompt {
	private readonly _exportAbort = new AbortController();
	private _disposed = false;
	private _exporting = false;
	private _format: ExportFormat = readFormat();
	private readonly _fileName: HTMLInputElement = input({type: "text", className: "cb-export__name", "aria-label": "File name", value: "ChippedBox-Song", maxlength: 250});
	private readonly _lengthLabel: HTMLDivElement = div({className: "cb-export__length"}, [text("0:00")]);
	private readonly _enableIntro: HTMLInputElement = new Checkbox({ariaLabel:"Intro"}).el;
	private readonly _loopCount: NumberBox = new NumberBox({min: 1, max: 4, step: 1, value: 1, ariaLabel: "Loop count", onInput: () => this._updateLength()});
	private readonly _enableOutro: HTMLInputElement = new Checkbox({ariaLabel:"Outro"}).el;
	private readonly _compactJson: HTMLInputElement = new Checkbox({ariaLabel:"Compact JSON"}).el;
	private readonly _compactRow: HTMLDivElement = div({className: "cb-export__row"}, [div({className: "cb-export__label"}, [text("Compact JSON:")]), this._compactJson]);
	private readonly _formatSelect: SelectRow = new SelectRow({
		ariaLabel: "Export format", options: FORMATS, value: this._format, wrapClass: "cb-export__select",
		onChange: value => { this._format = value as ExportFormat; this._compactRow.hidden = this._format !== "json"; this._updateStems(); try { window.localStorage.setItem(FORMAT_KEY, this._format); } catch {} },
	});
	// Stem export: one file per ticked channel, zipped. The list and count only show while ticked.
	private readonly _separate: HTMLInputElement = new Checkbox({ariaLabel: "Separate file for each channel", onChange: () => this._updateStems()}).el;
	private readonly _separateRow: HTMLElement = html.element("label", {className: "cb-export__stems-toggle"}, [this._separate, span({}, [text("Separate file for each channel")])]);
	private readonly _allButton: HTMLButtonElement = button({variant: "link"}, [text("All")]);
	private readonly _noneButton: HTMLButtonElement = button({variant: "link"}, [text("None")]);
	private readonly _channelList: HTMLDivElement = div({className: "cb-export__stem-list cb-thin-scroll", role: "group", "aria-label": "Channels"});
	private readonly _channelChecks: HTMLInputElement[] = [];
	private readonly _fileCount: HTMLDivElement = div({className: "cb-export__stem-count", "aria-live": "polite"});
	private readonly _channelPicker: HTMLDivElement = div({className: "cb-export__stem-picker"}, [
		div({className: "cb-export__stem-header"}, [span({}, [text("Channels:")]), span({className: "cb-export__stem-links"}, [this._allButton, this._noneButton])]),
		this._channelList,
	]);
	private readonly _progressBar: HTMLDivElement = div({className: "cb-export__progress-bar"});
	private readonly _progressLabel: HTMLDivElement = div({className: "cb-export__progress-label"}, [text("0%")]);
	private readonly _progress: HTMLDivElement = div({className: "cb-export__progress"}, [this._progressBar, this._progressLabel]);
	private readonly _exportButton: HTMLButtonElement = button({className: "cb-export__button cb-ui-focus", type: "button"}, [createIcon("export", 16), text("Export")]);
	private readonly _closeButton: HTMLButtonElement = button({variant:"prompt-close",className: "cb-export__close cb-ui-focus", type: "button", "aria-label": "Close"}, [createIcon("close", 12)]);

	public readonly container: HTMLDivElement = div({className: "prompt cb-export"}, [
		this._closeButton,
		div({className: "cb-export__title"}, [text("Export Options")]),
		div({className: "cb-export__row"}, [div({className: "cb-export__label"}, [text("File name:")]), this._fileName]),
		div({className: "cb-export__row"}, [div({className: "cb-export__label"}, [text("Length:")]), this._lengthLabel]),
		div({className: "cb-export__grid"}, [
			div({}, [text("Intro:")]), div({}, [text("Loop Count:")]), div({}, [text("Outro:")]),
			div({}, [this._enableIntro]), div({}, [this._loopCount.el]), div({}, [this._enableOutro]),
		]),
		this._formatSelect.el,
		this._compactRow,
		this._separateRow,
		this._channelPicker,
		this._fileCount,
		this._progress,
		div({className: "cb-export__buttons"}, [this._exportButton]),
	]);

	private readonly _removeEnter: () => void;

	constructor(private _doc: SongDocument, private _songEditor: SongEditor) {
		this._removeEnter = submitOnEnter(this.container, () => void this._export());
		const song = this._doc.song;
		this._enableIntro.checked = song.loopStart != 0;
		this._enableIntro.disabled = song.loopStart == 0;
		const hasOutro = song.loopStart + song.loopLength != song.barCount;
		this._enableOutro.checked = hasOutro;
		this._enableOutro.disabled = !hasOutro;
		this._updateLength();
		this._compactJson.checked = readCompact();
		this._compactRow.hidden = this._format !== "json";
		this._compactJson.addEventListener("change", () => { try { window.localStorage.setItem(COMPACT_KEY, this._compactJson.checked ? "1" : "0"); } catch {} });

		song.channels.forEach((channel, index) => {
			const name = channelDisplayName(song, index);
			const check = new Checkbox({ariaLabel: name, checked: !channel.muted, onChange: () => this._updateStems()}).el;
			this._channelChecks.push(check);
			this._channelList.appendChild(html.element("label", {className: "cb-export__stem", style: "--channel-color: " + song.getChannelColorBright(index)}, [check, span({className: "cb-export__stem-name"}, [text(name)])]));
		});
		this._allButton.addEventListener("click", () => this._tickAll(true));
		this._noneButton.addEventListener("click", () => this._tickAll(false));

		this._fileName.addEventListener("input", ExportPrompt._validateFileName);
		this._fileName.addEventListener("input", this._updateStems);
		this._updateStems();
		this._enableIntro.addEventListener("change", this._updateLength);
		this._enableOutro.addEventListener("change", this._updateLength);
		this._exportButton.addEventListener("click", this._export);
		this._closeButton.addEventListener("click", this._close);
		this._fileName.autofocus=true;
	}

	private _close = (): void => {
		this._exportAbort.abort();
		this._doc.undo();
	}

	public cleanUp = (): void => {
		this._disposed = true; this._exportAbort.abort();
		this._removeEnter();
		this._fileName.removeEventListener("input", ExportPrompt._validateFileName);
		this._fileName.removeEventListener("input", this._updateStems);
		this._enableIntro.removeEventListener("change", this._updateLength);
		this._enableOutro.removeEventListener("change", this._updateLength);
		this._exportButton.removeEventListener("click", this._export);
		this._closeButton.removeEventListener("click", this._close);
	}

	private static _validateFileName(event: Event): void {
		const input: HTMLInputElement = <HTMLInputElement>event.target;
		const deleteChars = /[\+\*\$\?\|\{\}\\\/<>#%!`&'"=:@]/gi;
		if (deleteChars.test(input.value)) {
			let cursorPos: number = input.selectionStart == null ? input.value.length : input.selectionStart;
			input.value = input.value.replace(deleteChars, "");
			cursorPos--;
			input.setSelectionRange(cursorPos, cursorPos);
		}
	}

	/** Estimated length (m:ss) from bars and the song tempo; the render itself is exact. */
	private _updateLength = (): void => {
		const song = this._doc.song;
		const loops = this._loopCount.value;
		let bars = song.loopLength * loops;
		if (this._enableIntro.checked) bars += song.loopStart;
		if (this._enableOutro.checked) bars += song.barCount - song.loopStart - song.loopLength;
		const seconds = Math.round(bars * song.beatsPerBar * 60 / song.getBeatsPerMinute());
		this._lengthLabel.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
	}

	private _setProgress(fraction: number | null, label: string): void {
		this._progress.classList.toggle("cb-export__progress--busy", fraction === null);
		const percent = fraction === null ? 0 : Math.round(fraction * 100);
		this._progressBar.style.width = fraction === null ? "" : percent + "%";
		this._progressLabel.textContent = label || percent + "%";
	}

	private _setBusy(busy: boolean): void {
		this._exporting = busy;
		this._updateStems();
	}

	private _isAudio(): boolean { return this._format === "wav" || this._format === "mp3"; }

	private _tickedChannels(): number[] {
		return this._channelChecks.flatMap((check, index) => check.checked ? [index] : []);
	}

	private _tickAll(checked: boolean): void {
		for (const check of this._channelChecks) check.checked = checked;
		this._updateStems();
	}

	private _updateStems = (): void => {
		const audio = this._isAudio(), stems = audio && this._separate.checked;
		this._separateRow.hidden = !audio;
		this._channelPicker.hidden = !stems;
		this._fileCount.hidden = !stems;
		const count = this._tickedChannels().length;
		this._fileCount.textContent = count ? count + (count === 1 ? " file in " : " files in ") + this._fileName.value.trim() + ".zip" : "No channels selected";
		this._exportButton.disabled = this._exporting || (stems && count === 0);
	}

	/** One render per channel, all with the same intro, loop count and outro, so every stem has the same length. */
	private async _renderStems(channels: number[], mp3: boolean, name: string, intro: boolean, outro: boolean, loops: number): Promise<Blob> {
		const song = this._doc.song, signal = this._exportAbort.signal;
		const wire = song.toBase64String(), loopStart = song.loopStart;
		const names = stemFileNames(song, channels, name, mp3 ? ".mp3" : ".wav");
		const entries: ZipEntry[] = [];
		for (let i = 0; i < channels.length; i++) {
			// One bar for all files; an MP3 file is half rendering, half encoding.
			const progress = (fraction: number) => this._setProgress((i + fraction) / channels.length, "");
			progress(0);
			const {left, right, sampleRate} = await renderExport(soloSong(wire, channels[i]), intro, outro, loops, loopStart, signal, f => progress(mp3 ? f / 2 : f));
			const data = mp3 ? await encodeMp3(left, right, sampleRate, f => progress((1 + f) / 2), signal) : encodeWav(left, right, sampleRate);
			signal.throwIfAborted();
			entries.push({name: names[i], data});
		}
		this._setProgress(1, "Packaging...");
		return zipStore(entries);
	}

	private _export = async (): Promise<void> => {
		if (this._exporting || this._disposed || this._exportAbort.signal.aborted) return;
		const stems = this._isAudio() && this._separate.checked ? this._tickedChannels() : null;
		if (stems && stems.length === 0) return;
		this._setBusy(true);
		const name = this._fileName.value.trim();
		const intro = this._enableIntro.checked, outro = this._enableOutro.checked, loops = this._loopCount.value;
		try {
			let blob: Blob, extension: string;
			switch (this._format) {
				case "midi":
					blob = exportLegacyMidi(this._doc.song, intro, loops, outro); extension = ".midi";
					break;
				case "json":
					blob = new Blob([JSON.stringify(this._doc.song.toJsonObject(intro, loops, outro), null, this._compactJson.checked ? undefined : '\t')], {type: "application/json"}); extension = ".json";
					break;
				case "html":
					this._setProgress(null, "Packaging...");
					// A web page with its own player, which loops like the embedded player: intro/outro/loop count don't apply.
					blob = await exportSongHtml(this._doc.song, this._doc.song.name && this._doc.song.name !== "Untitled" ? this._doc.song.name : name,
						new URL("#" + this._doc.song.toBase64String(), location.href).href, this._exportAbort.signal);
					extension = ".html";
					break;
				default: {
					if (stems) {
						blob = await this._renderStems(stems, this._format === "mp3", name, intro, outro, loops); extension = ".zip";
						break;
					}
					this._setProgress(0, "");
					const {left, right, sampleRate} = await renderExport(
						this._doc.song.toBase64String(), intro, outro, loops, this._doc.song.loopStart, this._exportAbort.signal, f => this._setProgress(f, ""));
					if (this._format === "mp3") {
						this._setProgress(0, "");
						blob = await encodeMp3(left, right, sampleRate, f => this._setProgress(f, ""), this._exportAbort.signal); extension = ".mp3";
					} else {
						this._setProgress(1, "Encoding...");
						blob = encodeWav(left, right, sampleRate); extension = ".wav";
					}
				}
			}
			if (this._exportAbort.signal.aborted) return;
			save(blob, name + extension);
			this._close();
		} catch (error) {
			if (this._exportAbort.signal.aborted) return;
			this._setProgress(0, error instanceof Error ? error.message : String(error));
			this._setBusy(false);
			throw error; // surfaces in the console as before; the prompt stays open with the message
		}
		this._exporting = false;
	}
}
