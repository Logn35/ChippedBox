import { loadDefaultScale } from "./default-scale";
import { saveRecentSong, markStoredLink } from "./song-recovery";
import { ChangeInstrumentParam } from "./ChangeInstrumentParam";
import { Song, Config, Pattern, Instrument } from "../model";
import { EngineClient } from "../audio/EngineClient";
import { Change } from "./Change";
import { ChangeSong } from "./changes";
import { applyNewSongDevices } from "./default-device";
import type { NoteInterval } from "./note-selection";
import { ChangeNotifier } from "./ChangeNotifier";
import { createDocumentSignals } from "./signals";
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



	interface HistoryState {
		canUndo: boolean;
		sequenceNumber: number;
		bar: number;
		channel: number;
		prompt: string | null;
	}
	
	export class SongDocument {
		private static _latestVersion: number = 2;
		
		public song: Song;
		public synth: EngineClient;
		public readonly signals = createDocumentSignals(this);
        public notifier: ChangeNotifier = new ChangeNotifier();
		public channel: number = 0;
		public bar: number = 0;
        // Piano roll note-time selection. Editor state: not in the song or in undo history.
        public noteSelection: NoteInterval | null = null;
		public autoPlay: boolean;
		public autoFollow: boolean;
		public showFifth: boolean;
        public highlightCurrentInstrumentNotes = false;
        public noteInstrumentMemory: (number | undefined)[] = [];
		public showLetters: boolean;
		public showChannels: boolean;
		public showScrollBar: boolean;
		public enableNotePreview: boolean;
        public notesOutsideScale = false;
        public enableChannelMuting = true;
        public displayBrowserUrl = true;
        public alwaysFineNoteVolume = false;
        private _lastSequenceNumber = 0;
        private _undoIndex = 0;
        private _storedHistory: {state:HistoryState;hash:string}[] = [];
		// Piano roll zoom: how many octaves the pattern editor shows.
		public visibleOctaves: number = 3;
		public volume: number = 75;
		public trackVisibleBars: number = 16;
		public barScrollPos: number = 0;
		public prompt: string | null = null;
		
		private _recentChange: Change | null = null;
        // URL history owns persistent state; this map owns non-serialized device caches.
        private readonly _sessions = new Map<number, Instrument[][]>();
        private _rememberSession(): void {
            saveRecentSong(this.song);
            this._sessions.set(this._sequenceNumber, this.song.channels.map(c => c.instruments.map(i => { const copy = new Instrument(); copy.copy(i); return copy; })));
        }
        private _restoreSession(): void {
            const cached = this._sessions.get(this._sequenceNumber);
            this.song.channels.forEach((c,ch) => c.instruments.forEach((i,index) => {
                const previous = cached?.[ch]?.[index];
                if (previous) {
                    const copy = new Instrument(); copy.copy(previous);
                    i.stash = copy.stash; i.inactive = copy.inactive;
                }
            }));
        }
		private _sequenceNumber: number = 0;
		private _barFromCurrentState: number = 0;
		private _channelFromCurrentState: number = 0;
		private _shouldPushState: boolean = false;
		private _waitingToUpdateState: boolean = false;
		
		constructor(string?: string, createSynth: (song: Song) => EngineClient = song => new EngineClient(song)) {
			this.song = new Song(string);
            if (!string || string === "#" || this.song.newerLink) {applyNewSongDevices(this.song);const defaultScale = loadDefaultScale(); if (defaultScale !== null) this.song.scale = defaultScale;}
            const updateTitle=()=>{document.title=this.song.name ? this.song.name+" - ChippedBox" : "ChippedBox";};
            updateTitle();this.notifier.watch(updateTitle);
            this.notifier.watch(() => {
                const version = this.signals.songVersion();
                this.signals.publish();
                if (version !== this.signals.songVersion()) this.synth.syncSong();
            });
			this.synth = createSynth(this.song);

			
			this.notesOutsideScale=localStorage.getItem("notesOutsideScale")==="true";
            this.enableChannelMuting=localStorage.getItem("enableChannelMuting")!=="false";
            this.displayBrowserUrl=localStorage.getItem("displayBrowserUrl")!=="false";
            this.highlightCurrentInstrumentNotes=localStorage.getItem("highlightCurrentInstrumentNotes")==="true";
            this.alwaysFineNoteVolume=localStorage.getItem("alwaysFineNoteVolume")==="true";
            try {this._storedHistory=(JSON.parse(sessionStorage.getItem("cbUndoHistory")||"[]") as {hash?:string}[]).map(e=>e&&typeof e.hash==="string"?{...e,hash:markStoredLink(e.hash)}:e) as typeof this._storedHistory;this._undoIndex=Number(sessionStorage.getItem("cbUndoIndex")||0);}catch{this._storedHistory=[];}
            if(!this.displayBrowserUrl && !location.hash && this._storedHistory[this._undoIndex]) {new ChangeSong(this,this._getHash());}
            this.autoPlay = localStorage.getItem("autoPlay") == "true";
			this.autoFollow = localStorage.getItem("autoFollow") == "true";
			this.showFifth = localStorage.getItem("showFifth") == "true";
			this.showLetters = localStorage.getItem("showLetters") == "true";
			this.showChannels = localStorage.getItem("showChannels") == "true";
			this.showScrollBar = localStorage.getItem("showScrollBar") == "true";
			this.enableNotePreview = localStorage.getItem("enableNotePreview") != "false";
			const storedOctaves: number = parseInt(localStorage.getItem("visibleOctaves") || "");
			if (storedOctaves >= 1 && storedOctaves <= Config.pitchOctaves) this.visibleOctaves = storedOctaves;
			if (localStorage.getItem("volume") != null) this.volume = Number(localStorage.getItem("volume"));
			this.synth.volume = this._calcVolume();
			
			if(!this.displayBrowserUrl && location.hash){this._storedHistory=[];this._undoIndex=0;}
            let state: HistoryState | null = this._getHistoryState();
			if (state == null) {
				// When the page is first loaded, indicate that undo is NOT possible.
				state = {canUndo: false, sequenceNumber: 0, bar: 0, channel: 0, prompt: null};
				this._replaceState(state,this.song.toBase64String());
			}
			window.addEventListener("hashchange", this._whenHistoryStateChanged);
			window.addEventListener("popstate", this._whenHistoryStateChanged);
			
			this.bar = state.bar;
			this.channel = state.channel;
			this._sequenceNumber=state.sequenceNumber;
            this._lastSequenceNumber=Math.max(state.sequenceNumber,...this._storedHistory.map(x=>x.state.sequenceNumber));
            this._barFromCurrentState = state.bar;
			this._channelFromCurrentState = state.channel;
			this.barScrollPos = Math.max(0, this.bar - (this.trackVisibleBars - 6));
			this.prompt = state.prompt;
			
			// For all input events, catch them when they are about to finish bubbling,
			// presumably after all handlers are done updating the model and update the
			// view before the screen renders. mouseenter and mouseleave do not bubble,
			// but they are immediately followed by mousemove which does. 
			for (const eventName of ["input", "change", "click", "keyup", "keydown", "mousedown", "mousemove", "mouseup", "touchstart", "touchmove", "touchend", "touchcancel"]) {
				window.addEventListener(eventName, this._cleanDocument);
			}
			this.signals.publish();
            this._rememberSession();
		}
		
		private _whenHistoryStateChanged = (): void => {
            if(!this.displayBrowserUrl && location.hash){
                this._sequenceNumber++;new ChangeSong(this,location.hash);
                this._pushState({canUndo:true,sequenceNumber:this._sequenceNumber,bar:this.bar,channel:this.channel,prompt:null},this.song.toBase64String());
                this._rememberSession();this.forgetLastChange();this.notifier.notifyWatchers();return;
            }
			let state: HistoryState | null = this._getHistoryState();
			
			// We're listening for both hashchanged and popstate, which often fire together.
			// Abort if we've already handled the current state. 
			if (state && state.sequenceNumber == this._sequenceNumber) return;
			
			if (state == null) {
				// The user changed the hash directly.
				this._sequenceNumber++;
				state = {canUndo: true, sequenceNumber: this._sequenceNumber, bar: this.bar, channel: this.channel, prompt: this.prompt};
				new ChangeSong(this, this._getHash());
				this._replaceState(state,this.song.toBase64String());
                this._rememberSession();
			} else {
				if (state.sequenceNumber == this._sequenceNumber - 1) {
					// undo:
					this.bar = this._barFromCurrentState;
					this.channel = this._channelFromCurrentState;
				} else if (state.sequenceNumber != this._sequenceNumber) {
					// redo, or jump multiple steps in history:
					this.bar = state.bar;
					this.channel = state.channel;
				}
				this._sequenceNumber = state.sequenceNumber;
				this.prompt = state.prompt;
				new ChangeSong(this, this._getHash());
                this._restoreSession();
			}
			
			this._barFromCurrentState = state.bar;
			this._channelFromCurrentState = state.channel;
			
			
			this.forgetLastChange();
			this.notifier.notifyWatchers();
		}
		
		private _cleanDocument = (): void => {
			this.notifier.notifyWatchers();
		}
		
		private _updateHistoryState = (): void => {
			this._waitingToUpdateState = false;
			const hash: string = "#" + this.song.toBase64String();
			let state: HistoryState;
			if (this._shouldPushState) {
				this._sequenceNumber++;
				state = {canUndo: true, sequenceNumber: this._sequenceNumber, bar: this.bar, channel: this.channel, prompt: this.prompt};
				this._pushState(state,hash.slice(1));
			} else {
				state = {canUndo: true, sequenceNumber: this._sequenceNumber, bar: this.bar, channel: this.channel, prompt: this.prompt};
				this._replaceState(state,hash.slice(1));
			}
			this._barFromCurrentState = state.bar;
			this._channelFromCurrentState = state.channel;
			this._shouldPushState = false;
            this._rememberSession();
		}
		
		public record(change: Change, replaceState: boolean = false): void {
            if (change !== this._recentChange && change instanceof ChangeInstrumentParam && this._recentChange instanceof ChangeInstrumentParam && this._recentChange.mergeFrom(change)) {
                change.inheritOld(this._recentChange);
                replaceState = true;
            }
			if (change.isNoop()) {
				this._recentChange = null;
				if (replaceState) {
					this._back();
				}
			} else {
				this._recentChange = change;
				if (!replaceState) {
					this._shouldPushState = true;
				}
				if (!this._waitingToUpdateState) {
					window.requestAnimationFrame(this._updateHistoryState);
					this._waitingToUpdateState = true;
				}
			}
		}
		
		public openPrompt(prompt: string): void {
			this.prompt = prompt;
			const hash: string = "#" + this.song.toBase64String();
			this._sequenceNumber++;
			const state = {canUndo: true, sequenceNumber: this._sequenceNumber, bar: this.bar, channel: this.channel, prompt: this.prompt};
			this._pushState(state,hash.slice(1));
            this._rememberSession();
		}
		
        // BeepBox's history adapters: browser history while visible, session history otherwise.
        private _getHistoryState():HistoryState|null {return this.displayBrowserUrl ? history.state : this._storedHistory[this._undoIndex]?.state ?? null;}
        private _getHash():string {return this.displayBrowserUrl ? location.hash : "#"+(this._storedHistory[this._undoIndex]?.hash ?? this.song.toBase64String());}
        private _saveSession():void {sessionStorage.setItem("cbUndoHistory",JSON.stringify(this._storedHistory));sessionStorage.setItem("cbUndoIndex",String(this._undoIndex));}
        private _replaceState(state:HistoryState,hash:string):void {
            if(this.displayBrowserUrl)history.replaceState(state,"","#"+hash);
            else {this._storedHistory[this._undoIndex]={state,hash};this._saveSession();history.replaceState(null,"",location.pathname);}
        }
        private _pushState(state:HistoryState,hash:string):void {
            if(this.displayBrowserUrl)history.pushState(state,"","#"+hash);
            else {this._storedHistory.splice(this._undoIndex+1);this._storedHistory.push({state,hash});if(this._storedHistory.length>100)this._storedHistory.shift();this._undoIndex=this._storedHistory.length-1;this._saveSession();history.replaceState(null,"",location.pathname);}
            this._lastSequenceNumber=state.sequenceNumber;
        }
        private _back():void {if(this.displayBrowserUrl)history.back();else if(this._undoIndex>0){this._undoIndex--;this._saveSession();setTimeout(this._whenHistoryStateChanged);}}
        private _forward():void {if(this.displayBrowserUrl)history.forward();else if(this._undoIndex<this._storedHistory.length-1){this._undoIndex++;this._saveSession();setTimeout(this._whenHistoryStateChanged);}}
        public hasUndoHistory():boolean {return !!this._getHistoryState()?.canUndo && (this.displayBrowserUrl || this._undoIndex>0);}
        public hasRedoHistory():boolean {return this._lastSequenceNumber>this._sequenceNumber;}
        public clearPromptFromHistory():void {const state=this._getHistoryState();if(state)this._replaceState({...state,prompt:null},this.song.toBase64String());}
        public toggleDisplayBrowserUrl():void {
            const state=this._getHistoryState() ?? {canUndo:false,sequenceNumber:this._sequenceNumber,bar:this.bar,channel:this.channel,prompt:this.prompt};
            this.displayBrowserUrl=!this.displayBrowserUrl;
            if(!this.displayBrowserUrl){this._storedHistory=[];this._undoIndex=0;}
            this._replaceState(state,this.song.toBase64String());this.savePreferences();
        }
		public dispose(): void {
            window.removeEventListener("hashchange", this._whenHistoryStateChanged);
            window.removeEventListener("popstate", this._whenHistoryStateChanged);
            for (const event of ["input", "change", "click", "keyup", "keydown", "mousedown", "mousemove", "mouseup", "touchstart", "touchmove", "touchend", "touchcancel"]) window.removeEventListener(event, this._cleanDocument);
            this.synth.dispose();
        }

        public undo(): void {
			const state = this._getHistoryState();
			if (state?.canUndo) this._back();
		}
		
		public redo(): void {
			this._forward();
		}
		
		public setProspectiveChange(change: Change | null): void {
            if (change instanceof ChangeInstrumentParam && this._recentChange instanceof ChangeInstrumentParam) change.inheritOld(this._recentChange);
			this._recentChange = change;
		}
		
		public forgetLastChange(): void {
			this._recentChange = null;
		}
		
		public lastChangeWas(change: Change | null): boolean {
			return change != null && change == this._recentChange;
		}
		
		public savePreferences(): void {
            this.signals.publish();
            for(const key of ["notesOutsideScale","enableChannelMuting","displayBrowserUrl","highlightCurrentInstrumentNotes","alwaysFineNoteVolume"] as const)localStorage.setItem(key,String(this[key]));
			localStorage.setItem("autoPlay", this.autoPlay ? "true" : "false");
			localStorage.setItem("autoFollow", this.autoFollow ? "true" : "false");
			localStorage.setItem("showFifth", this.showFifth ? "true" : "false");
			localStorage.setItem("showLetters", this.showLetters ? "true" : "false");
			localStorage.setItem("showChannels", this.showChannels ? "true" : "false");
			localStorage.setItem("showScrollBar", this.showScrollBar ? "true" : "false");
			localStorage.setItem("enableNotePreview", this.enableNotePreview ? "true" : "false");
			localStorage.setItem("visibleOctaves", String(this.visibleOctaves));
			localStorage.setItem("volume", String(this.volume));
		}
		
		public setVolume(val: number): void {
			this.volume = val;
			this.savePreferences();
			this.synth.volume = this._calcVolume();
		}
		
		private _calcVolume(): number {
			return Math.min(1.0, Math.pow(this.volume / 50.0, 0.5)) * Math.pow(2.0, (this.volume - 75.0) / 25.0);
		}
		
		public getCurrentPattern(barOffset: number = 0): Pattern | null {
			return this.song.getPattern(this.channel, this.bar + barOffset);
		}
		
		public viewedInstrument: number[] = [];
        public recentPatternInstruments: number[][] = [];
        public instrumentSelection: (() => {barStart:number;barEnd:number;channelStart:number;channelEnd:number}) | undefined;
        public getCurrentInstrument(): number {
			const pattern: Pattern | null = this.getCurrentPattern();
			return Math.min(this.song.channels[this.channel].instruments.length-1, this.song.patternInstruments && !this.song.layeredInstruments && pattern ? pattern.instrument : (this.viewedInstrument[this.channel] ?? 0));
		}
		
		public getVisibleOctaveCount(): number {
			return this.visibleOctaves;
		}
		
		public getVisiblePitchCount(): number {
			return this.getVisibleOctaveCount() * 12 + 1;
		}
		
		public getBaseVisibleOctave(channel: number): number {
			if (this.song.getChannelIsDrum(channel)) return 0;
			const maxOctave: number = Math.max(0, Config.pitchOctaves - this.getVisibleOctaveCount());
			return Math.max(0, Math.min(maxOctave, this.song.channels[channel].octave));
		}
	}
