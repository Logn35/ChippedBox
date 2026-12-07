import { FtmParseError } from "./types";
/** Every read is bounded by its enclosing block, including variable-length strings. */
export class Reader {
  p = 0;
  constructor(public readonly b: Uint8Array) {}
  bytes(n: number): Uint8Array {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.b.length - this.p) throw new FtmParseError("bounds", `Truncated or out-of-bounds data at ${this.p}, need ${n} bytes.`);
    const bytes = this.b.subarray(this.p, this.p + n); this.p += n; return bytes;
  }
  u8(): number { return this.bytes(1)[0]; }
  i8(): number { const n = this.u8(); return n > 127 ? n - 256 : n; }
  i32(): number { const b = this.bytes(4); return new DataView(b.buffer, b.byteOffset, 4).getInt32(0, true); }
  str(n: number): string { const b = this.bytes(n); let s = ""; for (const c of b) { if (!c) break; s += String.fromCharCode(c); } return s; }
  z(): string { const end = this.b.indexOf(0, this.p); if (end < 0) throw new FtmParseError("bounds", "Unterminated FTM string."); return this.str(end - this.p + 1); }
  count(minimumBytes = 1): number { const n = this.i32(); if (n < 0 || n > Math.floor((this.b.length - this.p) / minimumBytes)) throw new FtmParseError("bounds", `Invalid FTM count ${n}.`); return n; }
}
