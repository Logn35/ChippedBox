/* MP3 export loads lamejs 1.2.0 (LGPL-3.0) on demand from jsDelivr.
   The encoder is never part of the app bundle. */
const LAMEJS_URL = "https://cdn.jsdelivr.net/npm/lamejs@1.2.0/lame.min.js";

interface Mp3Encoder {
	encodeBuffer(left: Int16Array, right: Int16Array): Int8Array;
	flush(): Int8Array;
}
interface Lamejs { Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => Mp3Encoder; }

let loading: Promise<Lamejs> | null = null;

function loadLamejs(): Promise<Lamejs> {
	const existing = (window as unknown as { lamejs?: Lamejs }).lamejs;
	if (existing) return Promise.resolve(existing);
	if (!loading) {
		loading = new Promise<Lamejs>((resolve, reject) => {
			const script = document.createElement("script");
			script.src = LAMEJS_URL;
			script.onload = () => {
				const lib = (window as unknown as { lamejs?: Lamejs }).lamejs;
				if (lib) resolve(lib); else { loading = null; reject(new Error("MP3 encoder failed to initialise")); }
			};
			script.onerror = () => { loading = null; script.remove(); reject(new Error("Could not load the MP3 encoder (network needed for .mp3 export)")); };
			document.head.appendChild(script);
		});
	}
	return loading;
}

export async function encodeMp3(left: Float32Array, right: Float32Array, sampleRate: number, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<Blob> {
	const lamejs = await loadLamejs();
	const kbps = 192, sampleBlockSize = 1152, range = (1 << 15) - 1;
	const encoder = new lamejs.Mp3Encoder(2, sampleRate, kbps);
	const data: Int8Array[] = [];
	const l = new Int16Array(left.length), r = new Int16Array(right.length);
	for (let i = 0; i < left.length; i++) {
		l[i] = Math.floor(Math.max(-1, Math.min(1, left[i])) * range);
		r[i] = Math.floor(Math.max(-1, Math.min(1, right[i])) * range);
	}
	for (let i = 0, blocks = 0; i < l.length; i += sampleBlockSize, blocks++) {
		const buf = encoder.encodeBuffer(l.subarray(i, i + sampleBlockSize), r.subarray(i, i + sampleBlockSize));
		if (buf.length > 0) data.push(buf);
		if (blocks % 200 === 199) {
			onProgress(i / l.length);
			await new Promise<void>(resolve => setTimeout(resolve));
			if (signal.aborted) throw new DOMException("Export cancelled", "AbortError");
		}
	}
	const last = encoder.flush();
	if (last.length > 0) data.push(last);
	return new Blob(data as BlobPart[], { type: "audio/mp3" });
}
