import type { JSX } from 'solid-js';
import type { SongDocument } from '../../document/SongDocument';

/** Imperative handle, equivalent to the legacy methods SongEditor calls. */
export interface PatternEditorApi {
    movePlayheadToMouse(): boolean;
	render(): void;
	resetCopiedPins(): void;
}
export interface PatternEditorProps {
	doc: SongDocument;
	/** false for the dimmed previous/next-bar previews (legacy `_interactive`). */
	interactive?: boolean;
	/** -1 / 0 / +1 like legacy `_barOffset`. */
	barOffset?: number;
	/** Pixel width set by the shell layout (legacy sets container.style.width). */
	width?: number;
	ref?: (api: PatternEditorApi) => void;
}

export interface TrackEditorApi {
    movePlayheadToMouse(): boolean;
    getSelection(): {barStart:number;barEnd:number;channelStart:number;channelEnd:number};
	hasSelection(): boolean;
	render(): void;
	onKeyPressed(event: KeyboardEvent): void;
	clearSelection(): void;
	shiftSelection(bars: number): void;
	selectNextAvailablePattern(): void;
	readonly channelHeight: number;
}
export interface TrackEditorProps {
	doc: SongDocument;
	ref?: (api: TrackEditorApi) => void;
}

export interface SimpleEditorProps {
	doc: SongDocument;
}
export interface BarScrollBarProps {
	doc: SongDocument;
	/** The scrollable track container element owned by the shell (legacy `_trackContainer`). */
	trackContainer: () => HTMLDivElement | undefined;
	ref?: (api: { render(): void }) => void;
}

import { createEffect, createMemo, onCleanup, onMount, untrack } from 'solid-js';
import { PatternEditor as PatternWidget } from './PatternEditor';
import { TrackEditor as TrackWidget } from './TrackEditor';
import { LoopEditor as LoopWidget } from './LoopEditor';
import { BarScrollBar as BarWidget } from './BarScrollBar';
import { OctaveScrollBar as OctaveWidget } from './OctaveScrollBar';
import { Piano as PianoWidget } from './Piano';

// Preserve the legacy SVG DOM exactly; Solid owns subscription and widget lifetime.
function subscribe(doc: SongDocument, refresh: () => void, kind: 'pattern' | 'track' | 'piano' | 'octave' | 'bar'): void {
 const revision = createMemo(() => {
  doc.signals.songVersion();
  const versions = doc.signals.patternVersion();
  const selection = doc.signals.selection();
  doc.signals.prefs();
  const song = doc.song;
  if (kind === 'bar') return JSON.stringify([song.barCount, doc.trackVisibleBars, doc.barScrollPos]);
  if (kind === 'track') return JSON.stringify([versions, selection, song.patternsPerChannel, song.barCount, song.getChannelCount()]);
  if (kind === 'octave') return JSON.stringify([selection.channel, doc.getCurrentInstrument(), doc.getBaseVisibleOctave(doc.channel), doc.visibleOctaves, song.getChannelIsDrum(doc.channel)]);
  if (kind === 'piano') return JSON.stringify([selection.channel, doc.getCurrentInstrument(), doc.getBaseVisibleOctave(doc.channel), doc.visibleOctaves, song.key, song.scale, doc.showLetters, song.getChannelIsDrum(doc.channel)]);
  return JSON.stringify([selection, doc.showChannels ? versions : versions[doc.channel], song.key, song.scale, song.partsPerBeat, song.rhythm, song.beatsPerBar, song.pitchChannelCount, song.drumChannelCount, doc.visibleOctaves, doc.showChannels, doc.showFifth]);
 });
 createEffect(() => { revision(); untrack(refresh); });
}
export function PatternEditor(props: PatternEditorProps): JSX.Element {
 const widget = untrack(() => new PatternWidget(props.doc, props.interactive ?? true, props.barOffset ?? 0));
 props.ref?.(widget);
 if (props.width !== undefined) widget.container.style.width = props.width + 'px';
 createEffect(() => { if (props.width !== undefined) widget.container.style.width = props.width + 'px'; widget.render(); });
 subscribe(props.doc, () => widget.render(), 'pattern');
 onMount(() => widget.render()); onCleanup(() => widget.dispose());
 return widget.container;
}
export function TrackEditor(props: TrackEditorProps): JSX.Element {
 const widget = untrack(() => new TrackWidget(props.doc));
 props.ref?.(widget); subscribe(props.doc, () => widget.render(), 'track');
 onMount(() => widget.render()); onCleanup(() => widget.dispose());
 return widget.container;
}
export function LoopEditor(props: SimpleEditorProps): JSX.Element {
 const widget = untrack(() => new LoopWidget(props.doc));
 createEffect(() => { props.doc.signals.songVersion(); untrack(() => widget.refresh()); });
 onCleanup(() => widget.dispose()); return widget.container;
}
export function BarScrollBar(props: BarScrollBarProps): JSX.Element {
 const widget = untrack(() => new BarWidget(props.doc));
 props.ref?.(widget);
 onMount(() => {
  const track = props.trackContainer();
  if (!track) throw new Error('BarScrollBar requires a mounted track container');
  widget.connectTrackContainer(track); widget.render();
 });
 subscribe(props.doc, () => widget.render(), 'bar');
 onCleanup(() => widget.dispose());
 return widget.container;
}
export function OctaveScrollBar(props: SimpleEditorProps): JSX.Element {
 const widget = untrack(() => new OctaveWidget(props.doc));
 subscribe(props.doc, () => widget.refresh(), 'octave'); onCleanup(() => widget.dispose());
 return widget.container;
}
export function Piano(props: SimpleEditorProps): JSX.Element {
 const widget = untrack(() => new PianoWidget(props.doc));
 subscribe(props.doc, () => widget.refresh(), 'piano'); onCleanup(() => widget.dispose());
 return widget.container;
}
