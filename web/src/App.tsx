import { installAutoplay } from "./components/shell/autoplay";
import { createEffect, onCleanup, onMount, untrack } from 'solid-js';
import { SongDocument } from './document/SongDocument';
import { SongEditor } from './components/shell/SongEditor';
export default function App() {
 const doc = new SongDocument(location.hash);
 const editor = new SongEditor(doc);
 if (new URLSearchParams(location.search).has("shellcase")) (window as unknown as {__shellDoc: SongDocument}).__shellDoc = doc;
 createEffect(() => {
  doc.signals.songVersion(); doc.signals.patternVersion(); doc.signals.instrumentVersion();
  doc.signals.selection(); doc.signals.prefs();
  untrack(() => editor.whenUpdated());
 });
 let frame = 0;
 let lastPlaying = doc.synth.playing;
 const tick = () => { doc.signals.updatePlayback(); const playing = doc.synth.playing; if (playing !== lastPlaying) { lastPlaying = playing; editor.updatePlayButton(); } editor.updateTimeDisplay(); frame = requestAnimationFrame(tick); };
 onMount(() => {
  editor.whenUpdated(); editor.updatePlayButton(); editor.mainLayer.focus();
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  onCleanup(installAutoplay(doc, () => editor.updatePlayButton()));
  frame = requestAnimationFrame(tick);
 });
 onCleanup(() => { cancelAnimationFrame(frame); editor.dispose(); doc.dispose(); });
 return editor.mainLayer;
}
