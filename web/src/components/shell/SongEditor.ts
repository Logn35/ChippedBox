import {patternClipboard, numberClipboard, type PatternCopy} from "../../document/clipboard";
import { ChangeGroup } from "../../document/Change";
import { ChangeIsolateSelectedPatterns } from "../../document/isolate-selection";
import { activeNoteSelection, ChangePatternNotes, clearNotes, cropNotes, overlaps, type NoteInterval } from "../../document/note-selection";
import { ChangePasteNoteInterval } from "../../document/paste-interval";
import { ChangeBarPattern } from "../../document/changes";
import { QuickWinsPrompt } from "../prompts/QuickWinsPrompt";
import { Dialog } from "../ui/Dialog";
import { BPM_MIN_CENTI, BPM_MAX_CENTI, BPM_SLIDER_MIN, BPM_SLIDER_MAX } from "../../model/song-params";
import { TopbarFeatures } from "../ui/TopbarFeatures";
import {ChangeSelectInstrument, ChangeSetNotesInstrument} from "../../document/instrumentModes";
import {ChangeChordsToArpeggio, planChordArpeggio} from "../../document/chord-arpeggio";
import {ChordArpeggioPrompt} from "../prompts/ChordArpeggioPrompt";
import { DevicePanel } from "../panels/DevicePanel";
import { EditorShell } from "./EditorShell";
import { MenuButton, PopupMenu, type PopupMenuEntry, SelectRow, Slider as UiSlider, NumberBox, IconButton, createIcon } from "../ui";
import { runShortcut } from "../../shortcuts";
import { Config, Note, Pattern, Instrument } from "../../model";
import { ChangeEnsurePatternExists, ChangeSnapNotesToScale, ChangeDetectKey, ChangeSnapNotesToRhythm, ChangeInsertBar, ChangeDeleteBar, ChangeInstrumentMute, ChangeSoloChannel, ChangeChannelBar, ChangeKey, ChangePartsPerBeat, ChangePaste, ChangeScale, ChangeSong, ChangeTempo, ChangeKeyOctave, ChangeTranspose } from "../../document/changes";
import { SongDocument } from "../../document/SongDocument";
import { saveDefaultScale, loadDefaultScale } from "../../document/default-scale";
import { html, svgElement } from "../shell/html";

import { PatternEditor, TrackEditor, LoopEditor, BarScrollBar, OctaveScrollBar, Piano } from "./EditorMounts";
import { ChorusPrompt } from "../prompts/ChorusPrompt";
import { TipPrompt } from "../prompts/TipPrompt";
import { isTextEntryTarget } from "./text-entry";
import { applyNewSongDevices } from "../../document/default-device";
import { InstrumentTypePrompt } from "../prompts/InstrumentTypePrompt";
import { SongDurationPrompt } from "../prompts/SongDurationPrompt";
import { ImportPrompt } from "../prompts/ImportPrompt";
import { SamplesPrompt } from "../prompts/SamplesPrompt";
import { SampleSession } from "../../samples/session";
import { InstrumentIoPrompt } from "../prompts/InstrumentIoPrompt";
import { presetText } from "../../document/instrument-clipboard";
import { ExportPrompt } from "../prompts/ExportPrompt";
import { AboutPrompt } from "../prompts/AboutPrompt";
import { NewerLinkPrompt } from "../prompts/NewerLinkPrompt";
import type { Prompt } from "../prompts/Prompt";
/*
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



	const {button, div, span, input} = html;
	
	const isMobile: boolean = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|android|ipad|playbook|silk/i.test(navigator.userAgent);
	
	/** UltraBox's pitch-to-noise paste: sorted pitches start at (lowest mod drum count) and are packed one drum apart, shifted down to fit. */
	function remapNoteToDrums(note: Note): Note {
		const max=Config.drumCount-1,sorted=note.pitches.slice().sort((a,b)=>a-b).slice(0,Config.drumCount);
		let low=sorted[0]%Config.drumCount;
		while(low+sorted.length-1>max)low--;
		const pitches=sorted.map((_,i)=>low+i),high=pitches[pitches.length-1];
		return {...note,pitches,pins:note.pins.map(p=>({...p,interval:Math.max(-low,Math.min(max-high,p.interval))}))};
	}

	export class SongEditor {
		public prompt: Prompt | null = null;
        private readonly _samples = new SampleSession(this._doc);
        private readonly _samplesNotice = div({className: "cb-samples-notice", role: "status"});
        private _noticeDismissed = false;
        private _newerLinkShown = 0;
        private _noticeSong = this._doc.song;
        private _samplesUnsubscribe?: () => void;
        private _updateSamplesNotice = (): void => {
            if (this._noticeSong !== this._doc.song) {this._noticeSong=this._doc.song;this._noticeDismissed=false;}
            // A link from BeepBox 3.0+ opened a blank song: show the centred pop-up once per load.
            if (this._doc.song.newerLink && this._doc.song.newerLinkLoads !== this._newerLinkShown) {
                this._newerLinkShown = this._doc.song.newerLinkLoads;
                if (!this.prompt) {this._doc.prompt = "newerLink"; this._setPrompt("newerLink");}
            }
            const failed=this._doc.song.samples.filter(e=>{const s=this._samples.loader.get(e.id)?.status;return s && s!=="ready" && s!=="loading";}).length;
            const loading=this._doc.song.samples.filter(e=>this._samples.loader.get(e.id)?.status==="loading").length;
            this._samplesNotice.hidden=!(failed || loading) || this._noticeDismissed;
            this._samplesNotice.replaceChildren();
            if (!(failed || loading)) return;
            const open=button({variant:"prompt",type:"button"},[document.createTextNode("Open Samples")]);open.onclick=()=>this.openSamples();
            const dismiss=button({variant:"prompt-close",type:"button", className:"cb-samples-notice__close", "aria-label":"Dismiss missing samples notice"},[document.createTextNode("✕")]);dismiss.onclick=()=>{this._noticeDismissed=true;this._updateSamplesNotice();};
            const text=[failed ? `${failed} ${failed === 1 ? 'sample' : 'samples'} couldn't load` : '',loading ? `${loading} ${loading === 1 ? 'sample' : 'samples'} loading\u2026` : ''].filter(Boolean).join('; ');
            this._samplesNotice.append(span({className:"cb-samples-notice__icon","aria-hidden":"true"},[document.createTextNode("\u26a0")]),document.createTextNode(text),open,dismiss);
        };
        public openSamples = (): void => {this._doc.prompt="samples";this._setPrompt("samples");};
        private _closeSamples = (): void => {this._doc.prompt=null;this._setPrompt(null);};
		
		private readonly _patternEditorPrev: PatternEditor = new PatternEditor(this._doc, false, -1);
		private readonly _patternEditor: PatternEditor = new PatternEditor(this._doc, true, 0);
		private readonly _patternEditorNext: PatternEditor = new PatternEditor(this._doc, false, 1);
		private readonly _trackEditor: TrackEditor = new TrackEditor(this._doc, this);
		private readonly _loopEditor: LoopEditor = new LoopEditor(this._doc);
		private readonly _trackContainer: HTMLDivElement = div({className: "trackContainer"}, [
			this._trackEditor.container,
			div({className: "cb-track-loop"}, [this._loopEditor.container]),
		]);
		private readonly _barScrollBar: BarScrollBar = new BarScrollBar(this._doc, this._trackContainer);
		private readonly _octaveScrollBar: OctaveScrollBar = new OctaveScrollBar(this._doc);
		private readonly _piano: Piano = new Piano(this._doc);
		private readonly _patternEditorRow: HTMLDivElement = div({className: "patternEditorRow", style: "flex: 1; height: 100%; display: flex; overflow: hidden; justify-content: center;"}, [
			this._patternEditorPrev.container,
			this._patternEditor.container,
			this._patternEditorNext.container,
		]);
		private readonly _zoomInButton: HTMLButtonElement = button({variant:"zoom-in",className: "zoomInButton", type: "button", title: "Zoom In"});
		private readonly _zoomOutButton: HTMLButtonElement = button({variant:"zoom-out",className: "zoomOutButton", type: "button", title: "Zoom Out"});
		private readonly _patternArea: HTMLDivElement = div({className: "pattern-area"}, [
			this._piano.container,
			this._patternEditorRow,
			this._octaveScrollBar.container,
			this._zoomInButton,
			this._zoomOutButton,
		]);
		private readonly _trackArea: HTMLDivElement = div({className: "track-area"}, [
			this._trackContainer,
			this._barScrollBar.container,
		]);
		private readonly _playButton: IconButton = new IconButton({variant:"neutral",width:47,iconSize:21,
			icon: "play",
			ariaLabel: "Play",
			title: "Play (Space)",
			onClick: () => this._togglePlay(),
		});
		private readonly _prevBarButton: IconButton = new IconButton({variant:"neutral",width:46,iconSize:21,
			icon: "prev-bar",
			ariaLabel: "Previous Bar",
			title: "Previous Bar (left bracket)",
			onClick: () => this._whenPrevBarPressed(),
		});
		private readonly _nextBarButton: IconButton = new IconButton({variant:"neutral",width:46,iconSize:21,
			icon: "next-bar",
			ariaLabel: "Next Bar",
			title: "Next Bar (right bracket)",
			onClick: () => this._whenNextBarPressed(),
		});
		private readonly _volumeSlider: UiSlider = new UiSlider({
			min: 0,
			max: 100,
			step: 1,
			value: this._doc.volume,
			width: 173,
			ariaLabel: "Main volume",
			onInput: (v) => this._doc.setVolume(v),
			onCommit: (v) => this._doc.setVolume(v),
		});

		private _trackKey(keyCode: number, shiftKey = false, ctrlKey = false): void {
            this._trackEditor.onKeyPressed(new KeyboardEvent("keydown", {keyCode, shiftKey, ctrlKey}));
            this._doc.notifier.changed();
        }
        private _songUrl(): string { return new URL("#" + this._doc.song.toBase64String(), location.href).href; }
        // As BeepBox: is.gd up to 5000 characters, TinyURL up to 15000, otherwise explain the limit.
        private _shortenUrl(): void {
            const url=this._songUrl(),query=encodeURIComponent(url);
            if (url.length<=5000) window.open("https://is.gd/create.php?url="+query);
            else if (url.length<=15000) window.open("https://tinyurl.com/api-create.php?url="+query);
            else window.alert("This song's URL is "+url.length+" characters long. URL shorteners only accept up to 15000 characters.");
        }
        private _playerUrl(): string { return new URL("embed.html#" + this._doc.song.toBase64String(), location.href).href; }
        private async _copyText(text: string): Promise<void> {
            try { await navigator.clipboard.writeText(text); }
            catch {
                const input=document.createElement("textarea"); input.value=text; document.body.appendChild(input); input.select();
                let copied=false;
                try { copied=document.execCommand("copy"); } catch { /* fall through to the prompt */ }
                input.remove();
                // Last resort: show the text so it can be copied by hand.
                if (!copied) window.prompt("Copy to clipboard:", text);
            }
        }
        private readonly _fileMenuButton = new MenuButton({icon:"file",label:"File",menuWidth:250,entries:()=>[
            {kind:"heading",label:"Song"},
            {kind:"item",id:"newSong",label:"New Blank Song",onSelect:()=>this._whenNewSongPressed()},
            {kind:"item",id:"import",label:"Import Song…",shortcut:"Ctrl+O",onSelect:()=>this._openPrompt("import")},
            {kind:"item",id:"export",label:"Export Song…",shortcut:"Ctrl+S",onSelect:()=>this._openExportPrompt()},
            {kind:"item",id:"recover",label:"Recover Recent Song…",onSelect:()=>this._openPrompt("recover")},
            {kind:"heading",label:"Share"},
            {kind:"item",id:"copyUrl",label:"Copy Song URL",onSelect:()=>{void this._copyText(this._songUrl());}},
            ...("share" in navigator ? [{kind:"item" as const,id:"shareUrl",label:"Share Song URL",onSelect:()=>{void navigator.share({url:this._songUrl()}).catch(()=>{});}}] : []),
            {kind:"item",id:"shortenUrl",label:"Shorten Song URL",onSelect:()=>this._shortenUrl()},
            {kind:"item",id:"copyEmbed",label:"Copy HTML Embed Code",onSelect:()=>{void this._copyText(`<iframe width="384" height="60" style="border: none;" src="${this._playerUrl()}"></iframe>`);}},
        ]});
        private readonly _editMenuButton = new MenuButton({icon:"edit",label:"Edit",menuWidth:280,entries:()=>[
            {kind:"item",id:"undo",label:"Undo",shortcut:"Z",disabled:!this._doc.hasUndoHistory(),onSelect:()=>this._doc.undo()},
            {kind:"item",id:"redo",label:"Redo",shortcut:"Y",disabled:!this._doc.hasRedoHistory(),onSelect:()=>this._doc.redo()},
            {kind:"divider"},
            {kind:"item",id:"cut",label:"Cut",shortcut:"X",onSelect:()=>this._cut()},
            {kind:"item",id:"copy",label:"Copy",shortcut:"C",onSelect:()=>this._copy()},
            {kind:"item",id:"paste",label:"Paste Notes",shortcut:"V",disabled:!this._canPaste(),onSelect:()=>this._paste()},
            {kind:"item",id:"pasteNumbers",label:"Paste Numbers",shortcut:"Ctrl+Shift+V",onSelect:()=>this._trackKey(86,true,true)},
            {kind:"divider"},
            {kind:"item",id:"selectAll",label:"Select All",shortcut:"A / Ctrl+A",onSelect:()=>this._trackKey(65)},
            {kind:"item",id:"selectChannel",label:"Select Channel",shortcut:"Shift+A",onSelect:()=>this._trackKey(65,true)},
            {kind:"divider"},
            {kind:"submenu",id:"patternMenu",label:"Pattern",entries:[
                {kind:"item",id:"nextPattern",label:"Next Unused",shortcut:"N",onSelect:()=>this._trackKey(78)},
                {kind:"item",id:"duplicatePatterns",label:"Duplicate Reused",shortcut:"D",onSelect:()=>this._trackKey(68)},
            ]},
            {kind:"submenu",id:"notesMenu",label:"Notes",entries:[
                {kind:"item",id:"transposeUp",label:"Move Up",shortcut:"+",onSelect:()=>this._transpose(true)},
                {kind:"item",id:"transposeDown",label:"Move Down",shortcut:"−",onSelect:()=>this._transpose(false)},
                {kind:"item",id:"transposeOctaveUp",label:"Octave Up",shortcut:"Shift +",onSelect:()=>this._transpose(true,true)},
                {kind:"item",id:"transposeOctaveDown",label:"Octave Down",shortcut:"Shift −",onSelect:()=>this._transpose(false,true)},
                {kind:"item",id:"forceRhythm",label:"Snap to Rhythm",onSelect:()=>this._doc.record(new ChangeSnapNotesToRhythm(this._doc))},
                {kind:"item",id:"chordsToArpeggio",label:"Chords to Arpeggio…",onSelect:()=>this._chordsToArpeggio()},
                {kind:"item",id:"sideways",label:"Move Notes Sideways…",shortcut:"W",onSelect:()=>this._openPrompt("sideways")},
                {kind:"item",id:"sidewaysAll",label:"Move All Sideways…",onSelect:()=>this._openPrompt("sidewaysAll")},
                {kind:"item",id:"setNotesInstrument",label:activeNoteSelection(this._doc)?"Set Selected Notes to Current Instrument":"Set to Current Instrument",shortcut:"Shift+I",disabled:this._doc.song.instrumentMode!==4,onSelect:()=>this._doc.record(new ChangeSetNotesInstrument(this._doc,activeNoteSelection(this._doc)))},
            ]},
            {kind:"submenu",id:"instrumentMenu",label:"Instrument",entries:[
                {kind:"item",id:"copyInstrument",label:"Copy Instrument",shortcut:"Shift+C",onSelect:()=>this._devicePanel.copyInstrument()},
                {kind:"item",id:"pasteInstrument",label:"Paste Instrument",shortcut:"Shift+V",onSelect:()=>this._devicePanel.pasteInstrument()},
                {kind:"item",id:"pasteSelective",label:"Paste Instrument Selectively",shortcut:"Alt+V",onSelect:()=>this._devicePanel.pasteInstrument(true)},
                {kind:"item",id:"selectivePasteOptions",label:"Selective Paste Options…",shortcut:"Ctrl+Alt+V",onSelect:()=>this._openPrompt("selectivePaste")},
                {kind:"item",id:"exportInstrument",label:"Export Instrument…",onSelect:()=>this._openPrompt("exportInstrument")},
                {kind:"item",id:"copyPreset",label:"Copy Preset JSON",onSelect:()=>{void this._copyText(presetText(this._doc));}},
                {kind:"item",id:"importInstrument",label:"Import Instrument…",onSelect:()=>this._openPrompt("importInstrument")},
            ]},
            {kind:"submenu",id:"playbackMenu",label:"Playback",entries:[
                {kind:"item",id:"playCursor",label:"Play from Cursor",shortcut:"Shift+Space",onSelect:()=>this._playFromCursor()},
                {kind:"item",id:"seekStart",label:"Go to Song Start",shortcut:"F",onSelect:()=>this._seekToStart()},
                {kind:"item",id:"seekBar",label:"Go to Current Bar",shortcut:"H",onSelect:()=>this._seekToBar()},
            ]},
            {kind:"submenu",id:"barsMenu",label:"Bars and Channels",entries:[
                {kind:"item",id:"insertBar",label:"Insert Bars",shortcut:"Enter",onSelect:()=>this._insertBar()},
                {kind:"item",id:"deleteBar",label:activeNoteSelection(this._doc)?"Delete Selected Notes":"Delete Bars",shortcut:"Backspace",onSelect:()=>this._deleteBar()},
                {kind:"item",id:"insertChannel",label:"Insert Channel",shortcut:"Ctrl+Enter",onSelect:()=>this._trackKey(13,false,true)},
                {kind:"item",id:"deleteChannels",label:"Delete Channels",shortcut:"Ctrl+Backspace",onSelect:()=>this._trackKey(8,false,true)},
                {kind:"item",id:"mute",label:"Mute Channel",shortcut:"M",onSelect:()=>this._toggleMute()},
                {kind:"item",id:"solo",label:"Solo Channel",shortcut:"S",onSelect:()=>this._doc.record(new ChangeSoloChannel(this._doc,this._doc.channel))},
            ]},
            {kind:"divider"},
            {kind:"item",id:"samples",label:"Samples…",onSelect:()=>this.openSamples()},
            {kind:"item",id:"duration",label:"Channel Settings…",shortcut:"Q / L",onSelect:()=>this._openPrompt("duration")},
        ]});
        private readonly _optionsMenuButton = new MenuButton({icon:"options",label:"Options",menuWidth:260,showCheckColumn:true,entries:()=>{
            const option=(id: "autoPlay"|"autoFollow"|"showLetters"|"showFifth"|"showChannels"|"showScrollBar"|"enableNotePreview"|"highlightCurrentInstrumentNotes"|"notesOutsideScale"|"enableChannelMuting"|"displayBrowserUrl"|"alwaysFineNoteVolume",label:string):PopupMenuEntry=>({kind:"item",id,label,checked:this._doc[id],onSelect:()=>this._toggleOption(id)});
            return [{kind:"heading",label:"View"},option("showLetters","Piano Keys"),option("showChannels","Notes From All Channels"),option("showFifth","Highlight Fifth Notes"),option("highlightCurrentInstrumentNotes","Highlight Current Instrument"),option("showScrollBar","Octave Scroll Bar"),
                {kind:"heading",label:"Behaviour"},option("autoFollow","Follow Current Bar"),option("enableNotePreview","Preview Added Notes"),option("alwaysFineNoteVolume","Always Fine Note Volume"),...(!isMobile?[option("autoPlay","Play on Load")]:[]),option("notesOutsideScale","Notes Outside Scale"),option("enableChannelMuting","Channel Muting"),option("displayBrowserUrl","Song Data in URL")];
        }});
		private readonly _aboutMenuButton: MenuButton = new MenuButton({
			icon: "about",
			label: "About",
			onClick: () => this._openAbout(),
		});
		private readonly _scaleSelect: SelectRow = new SelectRow({
			wrapClass: "cb-select-wrap--scale",
            ariaLabel: "Scale",
			value: String(this._doc.song.scale),
			options: Config.scaleNames.map((label, i) => ({ value: String(i), label })),
            menuAccent: false, menuWidth: 190,
            menuEntries: [...Config.scaleNames.map((label, i):PopupMenuEntry=>({kind:"item",id:String(i),label})),{kind:"divider"},{kind:"heading",label:"Edit"},{kind:"item",id:"forceScale",label:"Snap Notes To Scale",action:true},{kind:"item",id:"defaultScale",label:"Use as Default Scale",action:true}],
			onChange: (v) => {
				if (v==="defaultScale") saveDefaultScale(this._doc.song.scale);
				else this._doc.record(v==="forceScale" ? new ChangeSnapNotesToScale(this._doc) : new ChangeScale(this._doc, Number(v)));
                this._scaleSelect.setValue(String(this._doc.song.scale));
				this._refocusStage();
			},
		});
		private readonly _keySelect: SelectRow = new SelectRow({
			wrapClass: "cb-select-wrap--key",
            ariaLabel: "Key",
			value: String(this._doc.song.key),
			options: Config.keyNames.map((label, i) => ({ value: String(i), label })),
            menuAccent: false, menuWidth: 190,
            menuEntries: [...Config.keyNames.map((label, i):PopupMenuEntry=>({kind:"item",id:String(i),label})),{kind:"divider"},{kind:"heading",label:"Edit"},{kind:"item",id:"detectKey",label:"Detect Key",action:true}],
			onChange: (v) => {
				this._doc.record(v==="detectKey" ? new ChangeDetectKey(this._doc) : new ChangeKey(this._doc, Number(v)));
                this._keySelect.setValue(String(this._doc.song.key));
				this._refocusStage();
			},
		});
		private _tempoChange: ChangeTempo | null = null;
		private _tempoOldValue: number = 0;
        private _inputTempo(centi: number): void {
            if (!this._tempoChange || !this._doc.lastChangeWas(this._tempoChange)) this._tempoOldValue = this._doc.song.bpm;
            this._tempoChange = new ChangeTempo(this._doc, this._tempoOldValue, centi);
            this._doc.setProspectiveChange(this._tempoChange);
            this._doc.notifier.notifyWatchers();
        }
        private _commitTempo(): void {
            if (this._tempoChange && this._doc.lastChangeWas(this._tempoChange)) this._doc.record(this._tempoChange);
            this._tempoChange = null;
        }
        private readonly _tempoSlider = new UiSlider({
            // Whole-BPM steps over 1-500 (the box reaches 999.99; above 500 the thumb sits at the end); a decimal tempo snaps to a whole number when the slider is used.
            min:BPM_SLIDER_MIN*100, max:BPM_SLIDER_MAX*100, step:100, value:this._doc.song.bpm, width:116, ariaLabel:"Tempo slider",
            onInput:v=>this._inputTempo(v), onCommit:()=>this._commitTempo(),
        });
        private readonly _tempoBox = new NumberBox({
            min:BPM_MIN_CENTI/100, max:BPM_MAX_CENTI/100, step:1, allowTypedDecimals:true,
            value:this._doc.song.bpm/100, width:44, ariaLabel:"Tempo (BPM)",
            onInput:v=>this._inputTempo(Math.round(v*100)), onCommit:()=>this._commitTempo(),
        });
        private _octaveChange: ChangeKeyOctave | null = null;
        private _octaveOldValue = 0;
        private readonly _octaveBox = new NumberBox({
            min:-2,max:2,value:this._doc.song.octave,width:44,ariaLabel:"Octave",
            onInput:v=>{
                if(!this._octaveChange || !this._doc.lastChangeWas(this._octaveChange)) this._octaveOldValue=this._doc.song.octave;
                this._octaveChange=new ChangeKeyOctave(this._doc,this._octaveOldValue,v);
                this._doc.setProspectiveChange(this._octaveChange);
            },
            onCommit:()=>{
                if(this._octaveChange && this._doc.lastChangeWas(this._octaveChange))this._doc.record(this._octaveChange);
                this._octaveChange=null;
            },
        });
		private readonly _partSelect: SelectRow = new SelectRow({
			wrapClass: "cb-select-wrap--rhythm",
            ariaLabel: "Rhythm",
			value: String(Math.max(0, Config.partCounts.indexOf(this._doc.song.rhythm))),
			options: Config.partNames.map((label, i) => ({ value: String(i), label })),
            menuAccent: false, menuWidth: 190,
            menuEntries: [...Config.partNames.map((label, i):PopupMenuEntry=>({kind:"item",id:String(i),label,shortcut:["Alt+3","Alt+4","Alt+6","Alt+8","Alt+2","Alt+0 / Alt+1"][i]})),{kind:"divider"},{kind:"heading",label:"Edit"},{kind:"item",id:"forceRhythm",label:"Snap Notes To Rhythm",action:true}],
			onChange: (v) => {
				this._doc.record(v==="forceRhythm" ? new ChangeSnapNotesToRhythm(this._doc) : new ChangePartsPerBeat(this._doc, Config.partCounts[Number(v)]));
                this._partSelect.setValue(String(Math.max(0,Config.partCounts.indexOf(this._doc.song.rhythm))));
				this._refocusStage();
			},
		});
		private readonly _topbarFeatures = new TopbarFeatures(this._doc);
		private readonly _timeMainEl: HTMLSpanElement = span({ className: "cb-topbar__time-main" }, [html.text("00:00")]);
		private readonly _timeMsEl: HTMLSpanElement = span({ className: "cb-topbar__time-ms" }, [html.text(".000")]);
		private readonly _topbar: HTMLElement = div({ className: "cb-topbar topbar-area" }, [
			div({ className: "cb-topbar__menus" }, [
				this._fileMenuButton.el,
				this._editMenuButton.el,
				this._optionsMenuButton.el,
				this._aboutMenuButton.el,
			]),
			div({ className: "cb-topbar__controls" }, [
				div({ className: "cb-topbar__row" }, [
					this._prevBarButton.el,
					this._playButton.el,
					this._nextBarButton.el,
                    div({className:"cb-topbar__tempo"}, [span({},[html.text("Tempo:")]),this._tempoSlider.el,this._tempoBox.el]),
					div({ className: "cb-topbar__volume-icon", title: "Main volume" }, [createIcon("volume", 21)]),
					this._volumeSlider.el,
				]),
				div({ className: "cb-topbar__row" }, [
					this._scaleSelect.el,
					this._keySelect.el,
					this._partSelect.el,
                    div({className:"cb-topbar__octave"},[span({},[html.text("Octave:")]),this._octaveBox.el]),
                    this._topbarFeatures.meter,
				]),
			]),
			this._topbarFeatures.song,
			div({ className: "cb-topbar__time", title: "Playhead time" }, [
				div({ className: "cb-topbar__time-inner" }, [
					this._timeMainEl,
					this._timeMsEl,
				]),
                div({className:"cb-topbar__time-labels"},["MIN","SEC","MS"].map(text=>span({},[html.text(text)]))),
			]),
			this._topbarFeatures.scope,
		]);
        private readonly _devicePanel = new DevicePanel(this._doc, name => this._openPrompt(name));
		private readonly _promptContainer: HTMLDivElement = div({className: "promptContainer", style: "display: none;"});
        private readonly _dialog = new Dialog(this._promptContainer,()=>this.mainLayer);
		public readonly mainLayer: HTMLDivElement = EditorShell({
            _instrumentSettingsGroup: this._devicePanel.container,
            _patternArea: this._patternArea,
            _promptContainer: this._promptContainer,
            _topbar: this._topbar,
            _trackArea: this._trackArea,
        });
		
			private _wasPlaying: boolean = false;
			private _scrolledToChannel: number = -1;
		private _changeTranspose: ChangeGroup | null = null;
		
		constructor(private _doc: SongDocument) {
            this._doc.instrumentSelection=()=>this._trackEditor.getSelection();
            this._patternArea.append(this._samplesNotice);
            this._samplesUnsubscribe=this._samples.loader.subscribe(this._updateSamplesNotice);
            this._doc.notifier.watch(this._updateSamplesNotice);
            this._updateSamplesNotice();
            this._doc.notifier.watch(this._whenPromptUpdated);

			this._zoomInButton.addEventListener("click", this._zoomIn);
			this._zoomOutButton.addEventListener("click", this._zoomOut);
			
			this._patternArea.addEventListener("mousedown", this._refocusStage);
			// Only a press that starts on the backdrop dismisses, so a drag out of a prompt does not.
			this._promptContainer.addEventListener("mousedown", event => { this._pressedBackdrop = event.target === this._promptContainer; });
			this._promptContainer.addEventListener("click", this._whenBackdropClicked);
			this._patternArea.addEventListener("contextmenu", this._disableCtrlContextMenu);
			this._trackArea.addEventListener("contextmenu", this._disableCtrlContextMenu);
			this.mainLayer.addEventListener("keydown", this._whenKeyPressed);
			window.addEventListener("resize", this.whenUpdated);
		}
		
		// Converts at once when nothing needs a decision; otherwise asks (or explains) first.
		private _chordsToArpeggio(): void {
			const plan = planChordArpeggio(this._doc, false);
			if (plan.chords && !plan.error && !plan.conflicts && !plan.unsupported) this._doc.record(new ChangeChordsToArpeggio(this._doc, false));
			else this._openPrompt("chordArpeggio");
		}

		// The About pop-up sets doc.prompt without a history entry (like Samples), so it never changes the song, URL or undo stack.
		private _openAbout(): void {
			if (this.prompt) return;
			this._doc.prompt = "about";
			this._setPrompt("about");
		}
		private _closeNewerLink = (): void => {
			if (this._doc.prompt !== "newerLink") return;
			this._doc.prompt = null;
			this._setPrompt(null);
		};
		private _closeAbout = (): void => {
			if (this._doc.prompt !== "about") return;
			this._doc.prompt = null;
			this._setPrompt(null);
		};

		private _openPrompt(promptName: string): void {
			this._doc.openPrompt(promptName);
			this._setPrompt(promptName);
		}
		
		private _renderedPrompt: string | null = null;
        private _whenPromptUpdated = (): void => {
            // Prompt-only history entries do not change the song/selection signals.
            if (this._renderedPrompt !== this._doc.prompt) this._setPrompt(this._doc.prompt);
        };
        private _setPrompt(promptName: string | null): void {
            if (promptName === "samples" && this.prompt instanceof SamplesPrompt) return;
            if (promptName === "import" && this.prompt instanceof ImportPrompt) return;
            this._renderedPrompt = promptName;
			if (this.prompt) {
				if (this._wasPlaying) this._play();
				this._wasPlaying = false;
				this._dialog.close();
				this.prompt.cleanUp();
				this.prompt = null;
			}
			
			if (promptName) {
				switch (promptName) {
                    case "about":
                        this.prompt = new AboutPrompt(this._closeAbout);
                        break;
                    case "newerLink":
                        this.prompt = new NewerLinkPrompt(this._closeNewerLink);
                        break;
					case "sideways": case "sidewaysAll": case "recover":
                        this.prompt = new QuickWinsPrompt(this._doc, promptName, this._trackEditor.getSelection());
                        break;
                    case "chordArpeggio":
                        this.prompt = new ChordArpeggioPrompt(this._doc);
                        break;
                    case "samples":
                        this.prompt = new SamplesPrompt(this._doc, this._samples, this._closeSamples);
                        break;
					case "selectivePaste": case "exportInstrument": case "importInstrument": case "instrumentNotice":
						this.prompt = new InstrumentIoPrompt(this._doc, promptName);
						break;
					case "export":
						this.prompt = new ExportPrompt(this._doc, this);
						break;
					case "import":
						this.prompt = new ImportPrompt(this._doc, this);
						break;
					case "duration":
						this.prompt = new SongDurationPrompt(this._doc, this);
						break;
					case "instrumentType":
						this.prompt = new InstrumentTypePrompt(this._doc, this);
						break;
					case "chorus":
						this.prompt = new ChorusPrompt(this._doc, this);
						break;
					case "pitchShift": case "detune":
						this.prompt = new TipPrompt(this._doc, promptName);
						break;
					default:
						throw new Error("Unrecognized prompt type.");
				}
				
					if (this.prompt) {
						this._wasPlaying = this._doc.synth.playing;
						this._pause();
						this._dialog.show(this.prompt.container);
					}
				}
		}
		
		private _pressedBackdrop = false;
		private _whenBackdropClicked = (event: MouseEvent): void => {
			const pressed = this._pressedBackdrop;
			this._pressedBackdrop = false;
			// A double click must not undo twice while the first history step is still pending.
			if (!pressed || event.target !== this._promptContainer || event.detail > 1 || !this.prompt) return;
			if (this.prompt.dismiss) this.prompt.dismiss(); else this._doc.undo();
		};
		// macOS turns Ctrl+click into a context menu, which would swallow Ctrl edit gestures.
		private _disableCtrlContextMenu = (event: MouseEvent): void => {
			if (event.ctrlKey) event.preventDefault();
		};

		private _refocusStage = (): void => {
			this.mainLayer.focus();
		}
		
		public whenUpdated = (): void => {
            this.mainLayer.style.setProperty("--accent",this._doc.song.getChannelColorBright(this._doc.channel));
            this.mainLayer.style.setProperty("--accent-dim",this._doc.song.getChannelColorDim(this._doc.channel));
			this.mainLayer.style.setProperty("--accent", this._doc.song.getChannelColorBright(this._doc.channel));
			this.mainLayer.style.setProperty("--accent-dim", this._doc.song.getChannelColorDim(this._doc.channel));
			const trackBounds = this._trackContainer.getBoundingClientRect();
			this._doc.trackVisibleBars = Math.floor((trackBounds.right - trackBounds.left - this._trackEditor.container.querySelector(".cb-track-icons")!.getBoundingClientRect().width) / 32);
			this._barScrollBar.render();
			this._trackEditor.render();
			
			// With many channels the track scrolls vertically; keep the selected channel's row visible.
			if (this._scrolledToChannel != this._doc.channel) {
				this._scrolledToChannel = this._doc.channel;
				const rowHeight: number = this._trackEditor.channelHeight;
				const rowTop: number = 10 + this._doc.channel * rowHeight;
				const container: HTMLDivElement = this._trackContainer;
				if (rowTop < container.scrollTop) {
					container.scrollTop = rowTop;
				} else if (rowTop + rowHeight > container.scrollTop + container.clientHeight) {
					container.scrollTop = rowTop + rowHeight - container.clientHeight;
				}
			}

				const wasActive: boolean = this.mainLayer.contains(document.activeElement);
				const activeElement: Element | null = document.activeElement;
			
			this._scaleSelect.setValue(String(this._doc.song.scale));
			this._keySelect.setValue(String(this._doc.song.key));
			this._tempoBox.setValue(this._doc.song.bpm/100);
            this._tempoSlider.setValue(this._doc.song.bpm);
            this._octaveBox.setValue(this._doc.song.octave);
			this._partSelect.setValue(String(Math.max(0, Config.partCounts.indexOf(this._doc.song.rhythm))));
            this._devicePanel.render();

			this._piano.container.style.display = this._doc.showLetters ? "" : "none";
			this._octaveScrollBar.container.style.display = this._doc.showScrollBar ? "" : "none";
			this._barScrollBar.container.style.display = this._doc.song.barCount > this._doc.trackVisibleBars ? "" : "none";
			
			const patternRowWidth: number = this._patternEditorRow.clientWidth || 1024;
			const semitoneHeight: number = this._patternEditorRow.clientHeight / this._doc.getVisiblePitchCount();
			const targetBeatWidth: number = semitoneHeight * 5;
			const minBeatWidth: number = patternRowWidth / (this._doc.song.beatsPerBar * 3);
			const maxBeatWidth: number = patternRowWidth / (this._doc.song.beatsPerBar + 2);
			const beatWidth: number = Math.max(minBeatWidth, Math.min(maxBeatWidth, targetBeatWidth));
			const patternWidth: number = Math.max(1, beatWidth * this._doc.song.beatsPerBar);
			this._patternEditorPrev.container.style.width = String(patternWidth) + "px";
			this._patternEditor.container.style.width = String(patternWidth) + "px";
			this._patternEditorNext.container.style.width = String(patternWidth) + "px";
			this._patternEditorPrev.container.style.flexShrink = "0";
			this._patternEditor.container.style.flexShrink = "0";
			this._patternEditorNext.container.style.flexShrink = "0";
			this._patternEditorPrev.container.style.display = "";
			this._patternEditorNext.container.style.display = "";

			const isDrum: boolean = this._doc.song.getChannelIsDrum(this._doc.channel);
			this._zoomInButton.style.display = isDrum ? "none" : "";
			this._zoomOutButton.style.display = isDrum ? "none" : "";
			this._zoomInButton.style.right = this._doc.showScrollBar ? "24px" : "4px";
			this._zoomOutButton.style.right = this._doc.showScrollBar ? "24px" : "4px";
			this._zoomInButton.disabled = this._doc.visibleOctaves <= 1;
			this._zoomOutButton.disabled = this._doc.visibleOctaves >= Config.pitchOctaves;

			this._patternEditorPrev.render();
			this._patternEditor.render();
			this._patternEditorNext.render();
			
			this._volumeSlider.setValue(this._doc.volume);
			this.updateTimeDisplay();
			
			// If an interface element was selected, but becomes invisible (e.g. an instrument
			// select menu) just select the editor container so keyboard commands still work.
				if (wasActive && activeElement != null && (activeElement.clientWidth == 0)) {
					this._refocusStage();
				}
			
			this._setPrompt(this._doc.prompt);
			
			if (this._doc.autoFollow && !this._doc.synth.playing) {
				this._doc.synth.snapToBar(this._doc.bar);
			}
		}
		
		public updatePlayButton(): void {
			if (this._doc.synth.playing) {
				this._playButton.setIcon("pause");
				this._playButton.el.title = "Pause (Space)";
				this._playButton.el.setAttribute("aria-label", "Pause");
			} else {
				this._playButton.setIcon("play");
				this._playButton.el.title = "Play (Space)";
				this._playButton.el.setAttribute("aria-label", "Play");
			}
		}

		public updateTimeDisplay(): void {
			const bpm = this._doc.song.bpm;
			const beatsPerBar = this._doc.song.beatsPerBar;
			const seconds = Math.max(0, bpm > 0 ? (this._doc.synth.playhead * beatsPerBar * 6000) / bpm : 0);
			const totalMs = Math.floor(seconds * 1000);
			const ms = totalMs % 1000;
			const totalSec = Math.floor(totalMs / 1000);
			const sec = totalSec % 60;
			const min = Math.floor(totalSec / 60);
			const main = `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
			const sub = `.${String(ms).padStart(3, "0")}`;
			if (this._timeMainEl.textContent !== main) this._timeMainEl.textContent = main;
			if (this._timeMsEl.textContent !== sub) this._timeMsEl.textContent = sub;
		}
		
		private _whenKeyPressed = (event: KeyboardEvent): void => {
			if (this.prompt) {
				if (event.keyCode == 27) { // ESC key
					// close prompt.
					if (this.prompt instanceof AboutPrompt) this._closeAbout(); else if (this.prompt instanceof NewerLinkPrompt) this._closeNewerLink(); else this._doc.undo();
				}
				return;
			}
			
			// Shortcuts stay live while a slider, button or checkbox has focus (as in BeepBox), so Z undoes right after a drag.
			// Only text entry and open menus keep the keys; a focused control keeps its own activation keys.
			const target = event.target instanceof HTMLElement ? event.target : null;
			if (target) {
				if (isTextEntryTarget(target)) return;
				if (!event.shiftKey && (event.key === " " || event.key === "Enter") && target.closest("button, input, [role=slider]")) return;
			}
            if(event.shiftKey&&event.code==="KeyI"){event.preventDefault();this._doc.record(new ChangeSetNotesInstrument(this._doc,activeNoteSelection(this._doc)));return;}
            // Shift+1-9/0 with notes selected in the piano roll (per-note mode): switch to that instrument and give it to the selected notes, one undo step.
            const noteSel=activeNoteSelection(this._doc),digit=/^Digit[0-9]$/.exec(event.code);
            if(event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&digit&&noteSel&&this._doc.song.instrumentMode===4){
                event.preventDefault();const n=Number(event.code.slice(5)),index=(n===0?10:n)-1;
                if(index<this._doc.song.channels[this._doc.channel].instruments.length){const group=new ChangeGroup();group.append(new ChangeSelectInstrument(this._doc,index));group.append(new ChangeSetNotesInstrument(this._doc,noteSel));this._doc.record(group);}
                return;
            }
            if ((event.ctrlKey || event.metaKey) && (event.code === "KeyO" || event.code === "KeyS")) {event.preventDefault(); event.code === "KeyO" ? this._openPrompt("import") : this._openExportPrompt(); return;}
            if(event.altKey&&!event.shiftKey&&event.code==="KeyV"){event.preventDefault();if(event.ctrlKey||event.metaKey)this._openPrompt("selectivePaste");else this._devicePanel.pasteInstrument(true);return;}
            if(event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&(event.code==="KeyC"||event.code==="KeyV")){event.preventDefault();event.code==="KeyC"?this._devicePanel.copyInstrument():this._devicePanel.pasteInstrument();return;}
            if(event.code === "KeyQ" && !event.ctrlKey && !event.metaKey && !event.altKey){event.preventDefault();this._openPrompt("duration");return;}
            if (event.keyCode !== 78) this._trackEditor.onKeyPressed(event);
            if(event.defaultPrevented)return;
            runShortcut(event, {
                mute: () => this._toggleMute(),
                solo: () => this._doc.record(new ChangeSoloChannel(this._doc, this._doc.channel)),
                insert: () => this._insertBar(), delete: () => this._deleteBar(),
                play: () => event.shiftKey ? this._playFromCursor() : this._togglePlay(),
                nextPattern: () => this._trackEditor.onKeyPressed(event),
                sideways: () => this._openPrompt("sideways"),
                rhythm3: () => this._setRhythm(3), rhythm4: () => this._setRhythm(4),
                rhythm6: () => this._setRhythm(6), rhythm8: () => this._setRhythm(8), rhythmFree: () => this._setRhythm(24), rhythm12: () => this._setRhythm(12),
                undo: () => event.shiftKey ? this._doc.redo() : this._doc.undo(),
                redo: () => this._doc.redo(), copy: () => this._copy(), cut: () => this._cut(), paste: () => this._paste(),
                seekStart: () => this._seekToStart(), seekBar: () => this._seekToBar(),
                songLength: () => {if(!event.shiftKey)this._openPrompt("duration");},
                previous: () => this._seekFromShortcut(false), next: () => this._seekFromShortcut(true),
                down: () => this._transpose(false, event.shiftKey), up: () => this._transpose(true, event.shiftKey),
            });
		}
		
        private _setRhythm(rhythm:number):void {this._doc.record(new ChangePartsPerBeat(this._doc,rhythm));}
        private _playFromCursor():void {
            if (!this._trackEditor.movePlayheadToMouse() && !this._patternEditor.movePlayheadToMouse()) this._doc.synth.snapToBar(this._doc.bar);
            if (!this._doc.synth.playing) this._play();
        }
        private _followPlayhead(): void {
            if (this._doc.autoFollow) new ChangeChannelBar(this._doc, this._doc.channel, Math.floor(this._doc.synth.playhead));
        }
        private _seekToStart(): void { this._doc.synth.snapToStart(); this._followPlayhead(); }
        private _seekToBar(): void { this._doc.synth.snapToBar(this._doc.bar); this._followPlayhead(); }
        private _seekFromShortcut(next: boolean): void {
            if (next) this._doc.synth.nextBar(); else this._doc.synth.prevBar();
            if (this._doc.autoFollow) new ChangeChannelBar(this._doc, this._doc.channel, Math.floor(this._doc.synth.playhead));
        }

		private _whenPrevBarPressed = (): void => {
			this._doc.synth.prevBar();
		}
		
		private _whenNextBarPressed = (): void => {
			this._doc.synth.nextBar();
		}
		
		private _togglePlay = (): void => {
			if (this._doc.synth.playing) {
				this._pause();
			} else {
				this._play();
			}
		}
		
		private _play(): void {
			this._doc.synth.play();
			this.updatePlayButton();
		}
		
		private _pause(): void {
			this._doc.synth.pause();
			if (this._doc.autoFollow) {
				this._doc.synth.snapToBar(this._doc.bar);
			} else {
				this._doc.synth.snapToBar();
			}
			this.updatePlayButton();
		}
		
		private _setVolumeSlider = (): void => {
			this._doc.setVolume(Number(this._volumeSlider.value));
		}
		
		// Cut (Studio Box's X): copy, then clear the copied notes; a note-time selection limits both.
		private _cut(): void {
			this._copy();
			this._deleteNotes(activeNoteSelection(this._doc) ?? {start: 0, end: Infinity});
		}

		private _copy(): void {
			const selection=this._trackEditor.getSelection();
            numberClipboard.write({channels:this._doc.song.channels.slice(selection.channelStart,selection.channelEnd+1).map(c=>({bars:c.bars.slice(selection.barStart,selection.barEnd+1)}))});
            const pattern: Pattern | null = this._doc.getCurrentPattern();
            const interval = activeNoteSelection(this._doc);
			if (pattern == null && !this._trackEditor.hasSelection() && !interval) return;
            const copied = (notes: Note[]) => interval ? cropNotes(notes, interval) : notes;
			
			const patternCopy: PatternCopy = {
				notes: copied(pattern?.notes ?? []),
                ...(interval ? {partDuration: interval.end - interval.start} : {}),
                instruments:pattern?.instruments.slice() ?? [0],
				beatsPerBar: this._doc.song.beatsPerBar,
				partsPerBeat: this._doc.song.partsPerBeat,
				drums: this._doc.song.getChannelIsDrum(this._doc.channel),
			};
			
            if (this._trackEditor.hasSelection()) {
                patternCopy.channels = [];
                for (let c = selection.channelStart; c <= selection.channelEnd; c++) {
                    const channel = this._doc.song.channels[c];
                    const bars = channel.bars.slice(selection.barStart, selection.barEnd + 1);
                    const patterns: Record<string, PatternCopy> = {};
                    for (const n of bars) if (n && !patterns[n]) patterns[n] = {
                        notes: copied(channel.patterns[n - 1].notes), instruments: channel.patterns[n - 1].instruments.slice(),
                        beatsPerBar: this._doc.song.beatsPerBar, partsPerBeat: this._doc.song.partsPerBeat, drums: this._doc.song.getChannelIsDrum(c),
                    };
                    patternCopy.channels.push({bars, patterns});
                }
            }
			patternClipboard.write(patternCopy);
		}
		
		private _canPaste(): boolean {
            return patternClipboard.read() !== null;
        }
		private _paste(): void {
            // Pasting notes leaves the source pattern numbers available for Paste Numbers.
			const patternCopy: PatternCopy | null = patternClipboard.read();
			
			if (patternCopy != null && Array.isArray(patternCopy.notes)) {
				// Pitch and drum channels exchange notes (UltraBox 1.1.3): pitch chords collapse onto adjacent drums, drum notes keep their numbers.
                const song = this._doc.song;
                const copies = patternCopy.channels ?? [{bars: [1], patterns: {1: patternCopy}}];
                const selection = this._trackEditor.hasSelection() ? this._trackEditor.getSelection() : {
                    channelStart: this._doc.channel, channelEnd: Math.min(song.getChannelCount() - 1, this._doc.channel + copies.length - 1),
                    barStart: this._doc.bar, barEnd: Math.min(song.barCount - 1, this._doc.bar + copies[0].bars.length - 1),
                };
                // A selected or copied note-time interval fills only its target, repeating the source.
                const interval = activeNoteSelection(this._doc);
                if (interval || patternCopy.partDuration !== undefined) {
                    this._doc.record(new ChangePasteNoteInterval(this._doc, patternCopy, selection,
                        interval ?? {start: 0, end: song.beatsPerBar * song.partsPerBeat},
                        (content, c) => song.getChannelIsDrum(c) && !content.drums ? content.notes.map(remapNoteToDrums) : content.notes));
                    return;
                }
                const group = new ChangeGroup();
                const single = !this._trackEditor.hasSelection() && copies.length === 1 && copies[0].bars.length === 1;
                // Check the whole rectangle before detaching anything: a full pool must leave the song unchanged.
                if (!single) for (let c = selection.channelStart; c <= selection.channelEnd; c++) {
                    const channel = song.channels[c], copy = copies[(c - selection.channelStart) % copies.length];
                    const outside = new Set(channel.bars.filter((n, b) => n && (b < selection.barStart || b > selection.barEnd)));
                    const needed = new Set<number>();
                    for (let b = selection.barStart; b <= selection.barEnd; b++) {
                        const n = copy.bars[(b - selection.barStart) % copy.bars.length];
                        if (!n || needed.has(n)) continue;
                        const content = copy.patterns[n];
                        const notes = song.getChannelIsDrum(c) && !content.drums ? content.notes.map(remapNoteToDrums) : content.notes;
                        const instruments = (content.instruments ?? [0]).filter(i => i < channel.instruments.length).slice(0, song.layeredInstruments && song.patternInstruments ? 4 : 1);
                        if (!instruments.length) instruments.push(0);
                        const existing = channel.patterns[n - 1];
                        if (outside.has(n) && existing && content.beatsPerBar === song.beatsPerBar && content.partsPerBeat === song.partsPerBeat
                            && JSON.stringify(existing.notes) === JSON.stringify(notes) && JSON.stringify(existing.instruments) === JSON.stringify(instruments)) continue;
                        needed.add(n);
                    }
                    const capacity = Math.max(song.patternsPerChannel, Math.min(song.barCount, Config.patternsPerChannelMax));
                    if (needed.size > capacity - outside.size) return;
                }
                for (let c = selection.channelStart; c <= selection.channelEnd; c++) {
                    const copy = copies[(c - selection.channelStart) % copies.length];
                    const channel = song.channels[c];
                    // Detach the entire rectangle before allocation. Patterns still used outside it keep their music.
                    if (!single) for (let b = selection.barStart; b <= selection.barEnd; b++) {
                        const old = channel.bars[b];
                        group.append(new ChangeBarPattern(this._doc, c, b, 0));
                        if (old && !channel.bars.includes(old)) channel.patterns[old - 1].notes = [];
                    }
                    const reused = new Map<number, number>();
                    for (let b = selection.barStart; b <= selection.barEnd; b++) {
                        const n = copy.bars[(b - selection.barStart) % copy.bars.length];
                        if (!n) { group.append(new ChangeBarPattern(this._doc, c, b, 0)); continue; }
                        const content = copy.patterns[n];
                        if (reused.has(n)) { group.append(new ChangeBarPattern(this._doc, c, b, reused.get(n)!)); continue; }
                        const instruments = (content.instruments ?? [0]).filter(i => i < channel.instruments.length).slice(0, song.layeredInstruments && song.patternInstruments ? 4 : 1);
                        if (!instruments.length) instruments.push(0);
                        const notes = song.getChannelIsDrum(c) && !content.drums ? content.notes.map(remapNoteToDrums) : content.notes;
                        // Reuse identical source-number music in rectangular pastes, as BeepBox does.
                        if (!single && channel.patterns[n - 1] && content.beatsPerBar === song.beatsPerBar && content.partsPerBeat === song.partsPerBeat
                            && JSON.stringify(channel.patterns[n - 1].notes) === JSON.stringify(notes)
                            && JSON.stringify(channel.patterns[n - 1].instruments) === JSON.stringify(instruments)) {
                            group.append(new ChangeBarPattern(this._doc, c, b, n)); reused.set(n, n); continue;
                        }
                        group.append(new ChangeEnsurePatternExists(this._doc, c, b));
                        const pattern = song.getPattern(c, b);
                        // All 64 patterns may already be in use. Leave that bar at zero.
                        if (!pattern) continue;
                        group.append(new ChangePaste(this._doc, pattern, notes, content.beatsPerBar, content.partsPerBeat, c));
                        pattern.instruments = instruments;
                        reused.set(n, channel.bars[b]);
                    }
                }
                this._doc.record(group);
			}
		}
		
        // Is there anything to edit within the note-time interval, in the current pattern or the box selection?
        private _intervalHasNotes(interval: NoteInterval): boolean {
            return this._selectedPatterns().some(([, pattern]) => pattern.notes.some(n => overlaps(n, interval)));
        }

        // Every distinct pattern in the selected boxes, once per channel, however many bars use it.
        private _selectedPatterns(): [number, Pattern][] {
            const song = this._doc.song, targets: [number, Pattern][] = [];
            if (!this._trackEditor.hasSelection()) {
                const pattern: Pattern | null = this._doc.getCurrentPattern();
                if (pattern != null) targets.push([this._doc.channel, pattern]);
                return targets;
            }
            const sel = this._trackEditor.getSelection();
            for (let c = sel.channelStart; c <= sel.channelEnd; c++) {
                const seen = new Set<number>();
                for (let b = sel.barStart; b <= sel.barEnd; b++) {
                    const index = song.channels[c].bars[b];
                    if (!index || seen.has(index)) continue;
                    seen.add(index);
                    const pattern = song.channels[c].patterns[index - 1];
                    if (pattern) targets.push([c, pattern]);
                }
            }
            return targets;
        }

        // Backspace with a note-time selection erases its contents instead of whole bars.
        private _deleteNotes(interval: NoteInterval): void {
            if (this._intervalHasNotes(interval)) {
                const change = new ChangeGroup();
                if (this._trackEditor.hasSelection()) change.append(new ChangeIsolateSelectedPatterns(this._doc, this._trackEditor.getSelection(), "No unused pattern available to delete from this selection."));
                for (const [, pattern] of this._selectedPatterns()) change.append(new ChangePatternNotes(this._doc, pattern, clearNotes(pattern.notes, interval)));
                this._doc.record(change);
            }
            this._doc.noteSelection = null;
            this._doc.notifier.changed();
        }

		private _transpose(upward: boolean, octave: boolean = false): void {
			const change = new ChangeGroup();
            const interval = activeNoteSelection(this._doc);
            if (interval && !this._intervalHasNotes(interval)) return;
			if (this._trackEditor.hasSelection()) {
				// Repeats outside the box keep their original pitches.
				change.append(new ChangeIsolateSelectedPatterns(this._doc, this._trackEditor.getSelection(), "No unused pattern available to transpose this selection."));
			}
			const targets = this._selectedPatterns();
			if (!targets.length) return;
			const canReplaceLastChange: boolean = this._doc.lastChangeWas(this._changeTranspose);
			for (const [channel, pattern] of targets) change.append(new ChangeTranspose(this._doc, pattern, upward, octave, channel));
			this._changeTranspose = change;
			this._doc.record(this._changeTranspose, canReplaceLastChange);
		}

		// Piano roll zoom (BeepBox SongEditor): show fewer or more octaves in the pattern editor.
		private _zoomIn = (): void => {
			this._doc.visibleOctaves = Math.max(1, this._doc.visibleOctaves - 1);
			this._doc.savePreferences();
			this._doc.notifier.changed();
			this._refocusStage();
		}

		private _zoomOut = (): void => {
			this._doc.visibleOctaves = Math.min(Config.pitchOctaves, this._doc.visibleOctaves + 1);
			this._doc.savePreferences();
			this._doc.notifier.changed();
			this._refocusStage();
		}

		private _toggleMute = (): void => {
			const channel=this._doc.song.channels[this._doc.channel];
            this._doc.record(new ChangeInstrumentMute(this._doc,!channel.muted));
		}

		// Selected bar span: the track box selection's columns, or just the current bar.
		private _barSpan(): {start: number; end: number} {
			if (!this._trackEditor.hasSelection()) return {start: this._doc.bar, end: this._doc.bar};
			const sel = this._trackEditor.getSelection();
			return {start: sel.barStart, end: sel.barEnd};
		}

		// A box selection keeps its size and follows the bar change (BeepBox); a single box moves as before.
		private _insertBar(): void {
			const span = this._barSpan();
			const newBar: number = span.end + 1;
			const selected = this._trackEditor.hasSelection(), bar = this._doc.bar, count = this._doc.song.barCount;
			const change: ChangeInsertBar = new ChangeInsertBar(this._doc, newBar, span.end - span.start + 1);
			if (change.isNoop()) return;
			this._doc.record(change);
			this._followBarChange(selected, this._doc.song.barCount - count, bar, newBar);
		}

		private _deleteBar(): void {
            const interval = activeNoteSelection(this._doc);
            if (interval) {this._deleteNotes(interval);return;}
			const span = this._barSpan();
			const deletedBar: number = span.start;
			const selected = this._trackEditor.hasSelection(), bar = this._doc.bar, count = this._doc.song.barCount;
			const change: ChangeDeleteBar = new ChangeDeleteBar(this._doc, deletedBar, span.end - span.start + 1);
			if (change.isNoop()) return;
			this._doc.record(change);
			this._followBarChange(selected, this._doc.song.barCount - count, bar, Math.max(0, deletedBar - 1));
		}

		private _followBarChange(selected: boolean, added: number, oldBar: number, singleBar: number): void {
			if (selected) this._trackEditor.shiftSelection(added);
			const bar = selected ? Math.max(0, Math.min(this._doc.song.barCount - 1, oldBar + added)) : singleBar;
			new ChangeChannelBar(this._doc, this._doc.channel, bar);
			if (!selected) this._trackEditor.clearSelection();
			this._doc.forgetLastChange();
		}

		private _whenNewSongPressed = (): void => {
			const change = new ChangeSong(this._doc, "");
			applyNewSongDevices(this._doc.song);
            this._doc.noteSelection = null;
			const defaultScale = loadDefaultScale();
			if (defaultScale !== null) this._doc.song.scale = defaultScale;
			this._doc.notifier.changed();
			this._doc.record(change);
			this._doc.noteInstrumentMemory=[];
            this._patternEditor.resetCopiedPins();
		}
		
		private _openExportPrompt = (): void => {
			this._openPrompt("export");
		}
		

		

		
        private _toggleOption(option:"autoPlay"|"autoFollow"|"showLetters"|"showFifth"|"showChannels"|"showScrollBar"|"enableNotePreview"|"highlightCurrentInstrumentNotes"|"notesOutsideScale"|"enableChannelMuting"|"displayBrowserUrl"|"alwaysFineNoteVolume"):void {
            if(option==="displayBrowserUrl")this._doc.toggleDisplayBrowserUrl();else this._doc[option]=!this._doc[option];
            this._doc.savePreferences();this._doc.notifier.changed();
        }
        public dispose(): void {
            this._topbarFeatures.dispose();
            this._samplesUnsubscribe?.();this._samples.dispose();this._doc.notifier.unwatch(this._updateSamplesNotice);
            this._fileMenuButton.dispose();this._editMenuButton.dispose();this._optionsMenuButton.dispose();
            this._doc.notifier.unwatch(this._whenPromptUpdated);
            window.removeEventListener("resize", this.whenUpdated);
            this._dialog.close();this.prompt?.cleanUp();
            for (const editor of [this._patternEditorPrev, this._patternEditor, this._patternEditorNext, this._trackEditor, this._loopEditor, this._barScrollBar, this._octaveScrollBar, this._piano]) editor.dispose();
            this._devicePanel.dispose();
        }

	}
	
	
