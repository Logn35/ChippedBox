import { render } from 'solid-js/web';
import * as Editors from '../editors';
import type { SongDocument } from '../../document/SongDocument';
// Thin ownership boundary: all note-editor code comes exclusively from 5a's index.
class Mount {
 protected readonly host = document.createElement('div');
 private mounted?: HTMLDivElement;
 get container(): HTMLDivElement { this.mounted ??= this.host.firstElementChild as HTMLDivElement | undefined; return this.mounted ?? this.host; }
 protected cleanup: () => void = () => {};
 dispose() { this.cleanup(); }
}
export class PatternEditor extends Mount {
 private api?: Editors.PatternEditorApi;

 constructor(doc: SongDocument, interactive: boolean, barOffset: number) {
  super();

  this.cleanup = render(() => <Editors.PatternEditor doc={doc} interactive={interactive} barOffset={barOffset} ref={api => this.api = api} />, this.host);
 }
 movePlayheadToMouse() { return this.api?.movePlayheadToMouse() ?? false; }
 render() { this.api?.render(); }
 resetCopiedPins() { this.api?.resetCopiedPins(); }
}
export class TrackEditor extends Mount {
 private api?: Editors.TrackEditorApi;
 constructor(doc: SongDocument, _shell: unknown) { super(); this.cleanup = render(() => <Editors.TrackEditor doc={doc} ref={api => this.api = api} />, this.host); }
 get channelHeight() { return this.api?.channelHeight ?? 32; }
 movePlayheadToMouse() { return this.api?.movePlayheadToMouse() ?? false; }
 render() { this.api?.render(); }
 onKeyPressed(event: KeyboardEvent) { this.api?.onKeyPressed(event); }
 getSelection() { return this.api!.getSelection(); }
 hasSelection() { return this.api?.hasSelection() ?? false; }
 clearSelection() { this.api?.clearSelection(); }
 shiftSelection(bars: number) { this.api?.shiftSelection(bars); }
 selectNextAvailablePattern() { this.api?.selectNextAvailablePattern(); }
}
export class LoopEditor extends Mount {
 constructor(doc: SongDocument) { super(); this.cleanup = render(() => <Editors.LoopEditor doc={doc} />, this.host); }
}
export class BarScrollBar extends Mount {
 private api?: {render(): void};
 constructor(doc: SongDocument, trackContainer: HTMLDivElement) { super(); this.cleanup = render(() => <Editors.BarScrollBar doc={doc} trackContainer={() => trackContainer} ref={api => this.api = api} />, this.host); }
 render() { this.api?.render(); }
}
export class OctaveScrollBar extends Mount {
 constructor(doc: SongDocument) { super(); this.cleanup = render(() => <Editors.OctaveScrollBar doc={doc} />, this.host); }
}
export class Piano extends Mount {
 constructor(doc: SongDocument) { super(); this.cleanup = render(() => <Editors.Piano doc={doc} />, this.host); }
}
