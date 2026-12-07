// Clean-room FTM structure; indices retain their original tracker identities.
export type SequenceType = "volume" | "arpeggio" | "pitch" | "hiPitch" | "duty";
export interface Params { expansion: number; channelCount: number; machine: "PAL" | "NTSC"; engineSpeed: number; vibratoStyle: number; highlight: number[]; n163Channels?: number; speedSplit: number; engineRate: number; chips: string[] }
export interface Sequence { chip: string; index: number; type: SequenceType; loop: number; release: number; setting: number; values: number[] }
export interface Instrument { index: number; type: number; name: string; sequences: {type: SequenceType; enabled: boolean; index: number}[]; dpcm: {note: number; sample: number; pitch: number; loop: boolean; rawPitch: number; delta: number}[] }
export interface Row { row: number; note: number; octave: number; instrument: number; volume: number; effects: {column: number; code: number; command: string; param: number}[] }
export interface Pattern { track: number; channel: number; index: number; rows: Row[] }
export interface Track { name: string; effectColumns: number[]; groove: boolean; highlight?: number[]; frameCount: number; speed: number; tempo: number; rowsPerPattern: number; frames: number[][] }
export interface FtmModule { version: number; params: Params; info: {name: string; artist: string; copyright: string}; tracks: Track[]; channels: {index: number; id: number; name: string}[]; instruments: Instrument[]; sequences: Sequence[]; patterns: Pattern[]; samples: {index: number; name: string; size: number; data: Uint8Array}[]; comments: {show: boolean; text: string} | null; grooves: {index: number; values: number[]}[]; blocks: {id: string; version: number; size: number; offset: number; consumed: number; parsed: boolean}[]; warnings: string[]; byteLength: number; counts: {tracks: number; patterns: number; sparseRows: number; instruments: number; sequences: number; samples: number} }
export type FtmErrorCode = "bad-header" | "unsupported-version" | "bounds" | "unsupported-chip" | "invalid-data";
export class FtmParseError extends Error {
  constructor(public readonly code: FtmErrorCode, message: string) { super(message); this.name = "FtmParseError"; }
}
