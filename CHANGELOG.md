# Changelog

ChippedBox is a mod of BeepBox focused on chiptune from the sound chips of retro consoles. It began as a fork of BeepBox 2.3.1.

## 0.1.2 - Editing and export (2026, Dec. 8)

### New
- Added the continue transition: a note that starts where the previous note ends carries on without a new attack, with its sequences continuing, while the new instrument's settings take over. Useful for changing duty or other settings partway through a note.
- Added Edit > Cut (X, or Ctrl+X): copies the selected patterns or notes, then clears them.
- Added changing the instrument of selected notes: Shift-drag in the piano roll, then press Shift+1 to Shift+0 to give those notes that instrument, or Shift+I for the current one. Works when the song uses one instrument per note.
- Added stem export: tick "Separate file for each channel" when exporting .wav or .mp3 to get a .zip with one file per channel.
- Added the pitch shift and detune effects from modern BeepBox and JummBox: pitch shift moves an instrument up or down by up to an octave in just-intonation semitone steps, and detune nudges it by up to 200 cents either way, set with the slider or typed in. They work on every instrument except DPCM samples, and carry over in BeepBox and JummBox song files.

### Changed
- Reorganised the Edit menu into a shorter list with submenus (Pattern, Notes, Instrument, Playback, Bars and Channels), and gave menus and dropdown lists a thin scroll bar.
- Made .mp3 the default export format. The window still remembers the last format you used.
- Changed channel names to follow the channel's icon: 2A03 1, 2A03 2, VRC6 1, Noise 1, Layered 1 and so on, counted separately for each kind and renumbered when channels move. A renamed channel keeps its name and number wherever it moves, and new channels take the next free number.
- Renamed drum channels to noise channels, since they play the noise channel.
- Showed that the 2A03 triangle has no volume control: its notes draw at full height, dragging a note's volume turns it on or off, and its volume sequence only takes 0 (off) or 1 (on). FamiTracker imports round its volume steps the same way, which sounds identical.
- Merged the three arpeggio sequences into one Arpeggio sequence with a mode dropdown (absolute, fixed or relative), like FamiTracker. Switching mode keeps the steps. Existing songs are unchanged.

### Fixed
- Fixed clicking a note to delete it in per-note mode switching the selected instrument to that note's instrument. The instrument you had selected stays selected.
- Fixed Z (undo) and other shortcuts not working right after using a slider in the instrument panel, until you clicked elsewhere.
- Fixed the editor lagging on large songs: each edit on a long song took over two seconds and now takes well under a tenth of a second.
- Fixed songs with 16 ticks per beat, such as ModBox exports, losing the second half of every bar on import. They now convert to ChippedBox timing with every note kept.

## 0.1.1 - Link previews (2026, Dec. 7)

### New
- Added link previews: chippedbox.com links posted in Discord and other apps now show the ChippedBox name, logo and a short description.

## 0.1.0 - First alpha (2026, Dec. 7)

ChippedBox is a mod of BeepBox 2.3 that aims to backport and add features specifically catered to chiptune. This alpha currently only has 2A03 and VRC6 instruments. And they are built to sound like real hardware. In the future you can expect me to bring back instruments and features from modern versions of BeepBox.

### Sound
- 2A03 pulse, triangle, noise and DPCM, built to sound like the hardware: NES pitch, 4-bit volume, 60 Hz frame timing, the chip's own mixing, the NES output filter and the pulse sweep.
- VRC6 pulses (eight duties) and sawtooth.
- FamiTracker-style sequences with loop and release points: volume, arpeggio (absolute, fixed, relative), pitch, hi pitch, semitone pitch, duty, noise mode and the sawtooth's high bit. Draw them or type numbers, up to 64 steps.
- Chords on 2A03 and VRC6 play as a fast arpeggio; Edit > Chords to Arpeggio writes them out as notes.
- DPCM key maps with pitch, loop, gain, quality, start level and trimming for each key.
- Samples window: up to 64 samples from web links (GitHub and Dropbox links work), converted to DPCM and loaded with the song.
- Effects menu: filter, vibrato, tremolo, chorus, transition (now with portamento) and reverb.
- Panning, stereo output, ModBox-style mixing with a limiter, and finer instrument volume.
- Precise tempo: 1 to 500 BPM on the slider, up to 999.99 typed in.

### Editor
- New layout: top bar with an oscilloscope and output meter, channel column, instrument panel, and File, Edit and Options menus.
- Up to 12 pitch and 4 noise channels, 1,024 bars, and bars as short as 1 beat.
- Instrument modes: one per pattern, several per pattern, or one per note.
- Channel names, mute and solo (saved in the song), and menus on channels and bar numbers.
- Box selection across bars and channels, and note-time selection inside a pattern (Shift-drag).
- Paste that repeats to fill a selection, works between pitch and noise channels, and copies across browser tabs.
- ÷12 and freehand rhythms, 16 note volume levels (Ctrl-drag), notes that carry across bars, and Snap Notes To Rhythm and To Scale.
- Dimmed previous and next bars, drawing into empty bars, octave transpose, and a playhead in the bar scroll bar.
- JummBox's scale list, Detect Key, song name and author, and key octave.
- Keyboard shortcuts from newer BeepBox versions: N, S, M, D, F/H, Q, Shift+Space, Ctrl+O/S, Alt+0-8 and more.

### Files and links
- Export to .mp3 (needs an internet connection), standalone .html (samples not included), stereo .wav and compact JSON. MIDI export handles 2A03 and VRC6.
- Opens .json songs from newer BeepBox, JummBox, UltraBox and similar mods, and lists anything that couldn't be kept.
- Instrument import and export as JSON, and copy and paste for instruments.
- Recover Recent Song, Copy, Shorten and Share Song URL, Copy HTML Embed Code, and an embed player that works in today's browsers (2.3's was Flash).
- Song links start with "c". BeepBox 2.x links still open; BeepBox 3.0 and later links show a message.

### Differences from BeepBox 2.3
- Chip, FM and Basic noise are unselectable for now; songs that use them still work.
- New songs start with the 2A03 layout (Pulse 1, Pulse 2, Triangle, DPCM, Noise), one instrument per note and the Free scale.
- Old songs sound a little different: new mix and limiter, no fade at note ends, slides move only the new note, and very slightly shifted timing.
- 2.3's scales are replaced by JummBox's; songs in island, blues or double harmonic show Free, with notes unchanged.
- Reverb moved into the instrument panel's effects.
- No help text below the editor.
