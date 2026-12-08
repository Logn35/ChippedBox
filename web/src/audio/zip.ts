// MIT. Minimal store-only (uncompressed) zip writer: local headers, central directory, UTF-8 names.
// Blobs only, so it also works from file:// in the offline build. No zip64: the archive must stay under 4 GiB.
export interface ZipEntry { name: string; data: Blob; }

const CRC_TABLE: Uint32Array = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(bytes: Uint8Array): number {
	let c = 0xFFFFFFFF;
	for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
	return (c ^ 0xFFFFFFFF) >>> 0;
}

/** Little-endian record: [byte size, value] pairs followed by the file name. */
function record(fields: ReadonlyArray<readonly [2 | 4, number]>, name: Uint8Array): Uint8Array<ArrayBuffer> {
	const size = fields.reduce((sum, field) => sum + field[0], 0);
	const bytes = new Uint8Array(size + name.length), view = new DataView(bytes.buffer);
	let offset = 0;
	for (const [width, value] of fields) {
		if (width === 2) view.setUint16(offset, value, true); else view.setUint32(offset, value, true);
		offset += width;
	}
	bytes.set(name, size);
	return bytes;
}

export async function zipStore(entries: ReadonlyArray<ZipEntry>, date: Date = new Date()): Promise<Blob> {
	const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
	const day = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
	const UTF8 = 0x0800, VERSION = 20;
	const parts: BlobPart[] = [], directory: Uint8Array<ArrayBuffer>[] = [];
	let offset = 0, directorySize = 0;
	for (const entry of entries) {
		const name = new TextEncoder().encode(entry.name);
		const crc = crc32(new Uint8Array(await entry.data.arrayBuffer())), size = entry.data.size;
		const local = record([[4, 0x04034B50], [2, VERSION], [2, UTF8], [2, 0], [2, time], [2, day], [4, crc], [4, size], [4, size], [2, name.length], [2, 0]], name);
		const central = record([[4, 0x02014B50], [2, VERSION], [2, VERSION], [2, UTF8], [2, 0], [2, time], [2, day], [4, crc], [4, size], [4, size], [2, name.length], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]], name);
		parts.push(local, entry.data);
		directory.push(central);
		offset += local.length + size;
		directorySize += central.length;
	}
	if (offset + directorySize > 0xFFFFFFFF) throw new Error("Too large for one .zip file; export fewer channels");
	const end = record([[4, 0x06054B50], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, directorySize], [4, offset], [2, 0]], new Uint8Array(0));
	return new Blob([...parts, ...directory, end], {type: "application/zip"});
}
