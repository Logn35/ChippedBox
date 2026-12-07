import { createSignal, batch } from 'solid-js';
import type { SongDocument } from './SongDocument';

// Plain model objects remain mutable. Signals invalidate only the area whose snapshot changed.
export function createDocumentSignals(doc: SongDocument) {
 const [songVersion, setSong] = createSignal(0);
 const [patternVersion, setPatterns] = createSignal<readonly number[]>([]);
 const [instrumentVersion, setInstruments] = createSignal(0);
 const [selection, setSelection] = createSignal<{channel: number; bar: number; notes: SongDocument['noteSelection']}>({ channel: 0, bar: 0, notes: null });
 const [prefs, setPrefs] = createSignal<Record<string, boolean | number>>({});
 const [playback, setPlayback] = createSignal({ playing: false, playhead: 0 });
 let songSnapshot = '', instrumentSnapshot = '', selectionSnapshot = '', prefsSnapshot = '';
 let patternSnapshots: string[] = [];
 return { songVersion, patternVersion, instrumentVersion, selection, prefs, playback,
 updatePlayback: () => setPlayback({playing: doc.synth.playing, playhead: doc.synth.playhead}),
 publish: () => batch(() => {
 const song = doc.song.toBase64String();
 if (song !== songSnapshot) { songSnapshot = song; setSong(v => v + 1); }
 const instruments = JSON.stringify([doc.channel, doc.getCurrentInstrument(), doc.song.channels.map(c => c.instruments)], (_key, value) => value instanceof Map ? [...value] : value);
 if (instruments !== instrumentSnapshot) { instrumentSnapshot = instruments; setInstruments(v => v + 1); }
 const patterns = doc.song.channels.map(c => JSON.stringify([c.bars, c.patterns, c.octave]));
 if (patterns.length !== patternSnapshots.length || patterns.some((p, i) => p !== patternSnapshots[i])) {
 setPatterns(old => patterns.map((p, i) => (old[i] ?? 0) + (p === patternSnapshots[i] ? 0 : 1)));
 patternSnapshots = patterns;
 }
 const selected = {channel: doc.channel, bar: doc.bar, notes: doc.noteSelection};
 const selectedJson = JSON.stringify(selected);
 if (selectedJson !== selectionSnapshot) { selectionSnapshot = selectedJson; setSelection(selected); }
 const preferences = Object.fromEntries(['notesOutsideScale','enableChannelMuting','displayBrowserUrl','autoPlay','autoFollow','showFifth','showLetters','showChannels','showScrollBar','enableNotePreview','highlightCurrentInstrumentNotes','visibleOctaves','volume'].map(k => [k, doc[k as keyof SongDocument] as boolean | number]));
 const preferencesJson = JSON.stringify(preferences);
 if (preferencesJson !== prefsSnapshot) { prefsSnapshot = preferencesJson; setPrefs(preferences); }
 }) };
}
