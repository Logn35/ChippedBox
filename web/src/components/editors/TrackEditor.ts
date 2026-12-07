import {numberClipboard} from "../../document/clipboard";
import { ChangeSelectInstrument } from "../../document/instrumentModes";
import { PopupMenu } from "../ui/PopupMenu";
import { deviceRegistry } from '../../model/devices';
import { Config, Pattern, Song, Channel } from '../../model';
import { ChangePatternsPerChannel, ChangeChannelName, ChangeChannelOrder, ChangeInsertChannel, ChangeRemoveChannel, ChangeSoloChannel, ChangeInstrumentMute, ChangePattern, ChangeBarPattern, ChangeChannelBar, ChangeInsertBar, ChangeDeleteBar } from '../../document/changes';
import { ChangeGroup, ChangeSequence } from '../../document/Change';
import { SongDocument } from '../../document/SongDocument';
import { createIcon, type UiIconName } from '../ui/icons';
import { html, svgElement } from '../shell/html';
import { EditorLifecycle } from './lifecycle';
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


	function channelIconName(channel: Channel): UiIconName {
		let first: UiIconName | null = null;
		for (const inst of channel.instruments) {
			const dev = deviceRegistry.devices.find(d => d.key === inst.state.device)?.id;
			let icon: UiIconName;
			if (dev === "fm") icon = "fm";
			else if (dev === "2a03_pulse") icon = "2a03";
			else if (dev === "vrc6") icon = "vrc6";
			else if (dev === "noise") icon = inst.state.params.noise_type === 1 ? "noise-2a03" : "noise";
			else icon = "chip";
			if (first === null) first = icon;
			else if (first !== icon) return "layers";
		}
		return first ?? "chip";
	}

	class Box {
		private readonly _text: Text = html.text("1");
		private readonly _label = <SVGTextElement> svgElement("text", {class: "cb-track-number", x: 16, y: 20, "font-family": "'Roboto Mono', monospace", "font-size": 18, "text-anchor": "middle", "font-weight": "bold", fill: "red"}, [this._text]);
		private readonly _rect = <SVGRectElement> svgElement("rect", {width: 30, height: 26, x: 1, y: 1});
		public readonly container = <SVGSVGElement> svgElement("svg", undefined, [this._rect, this._label]);
		private _renderedIndex: number = -1;
		private _renderedLabelColor: string = "";
		private _renderedRectColor: string = "";

		constructor(x: number, y: number) {
			this.container.setAttribute("x", "" + (x * 32));
			this.container.setAttribute("y", "" + (10 + y * 28));
		}

		public setPosition(x: number, y: number): void {
			this.container.setAttribute("x", "" + (x * 32));
			this.container.setAttribute("y", "" + (10 + y * 28));
		}

		public setIndex(index: number, selected: boolean, color: string): void {
			if (this._renderedIndex != index) {
				this._renderedIndex = index;
				this._text.data = "" + index;
			}

			const rectColor: string = selected ? color : (index == 0 ? "none" : "#444444");
			const labelColor: string = selected ? "#000000" : color;
			if (this._renderedRectColor != rectColor) {
				this._renderedRectColor = rectColor;
				this._rect.setAttribute("fill", rectColor);
			}
			if (this._renderedLabelColor != labelColor) {
				this._renderedLabelColor = labelColor;
				this._label.setAttribute("fill", labelColor);
			}
		}
	}

	export interface TrackSelection {
		barStart: number;
		barEnd: number;
		channelStart: number;
		channelEnd: number;
	}

	export class TrackEditor {
 private readonly _lifecycle = new EditorLifecycle(event => {
  // Hover already updates its preview; only track drags need a grid refresh.
  if (event.type !== "mousemove" || this._mouseDown) this.render();
 });
 public dispose(): void { this._channelMenu?.close(); this._barMenu?.close(); this._lifecycle.dispose(); }
 private _barMenu: PopupMenu | null = null;
 private _channelMenu: PopupMenu | null = null;
 public refresh(): void { this.render(); }
		private readonly _barWidth: number = 32;
		private readonly _rulerHeight: number = 10;
		private readonly _svg = <SVGSVGElement> svgElement("svg", {style: "background-color: var(--color-000000); position: relative; display: block;", height: 122});
		private readonly _select: HTMLSelectElement = html.select({className: "trackSelectBox", style: "width: var(--size-32px); height: var(--size-28px); background: none; border: none; appearance: none; color: transparent; position: absolute;"});
		private readonly _iconColumn: HTMLDivElement = html.div({className: "cb-track-icons"});
		private readonly _gridWrap: HTMLDivElement = html.div({style: "position: relative; flex-shrink: 0;"}, [this._svg, this._select]);
		public readonly container: HTMLElement = html.div({className: "cb-track-row-wrap"}, [this._iconColumn, this._gridWrap]);

		private readonly _rulerContainer = <SVGGElement> svgElement("g");
		private readonly _boxContainer = <SVGGElement> svgElement("g");
		private readonly _playheadLine = <SVGRectElement> svgElement("rect", {fill: "white", x: -1, y: 0, width: 2, height: 122});
		private readonly _playheadTriangle = <SVGPathElement> svgElement("path", {fill: "white", d: "M -6 0 L 6 0 L 0 8 Z"});
		private readonly _playhead = <SVGGElement> svgElement("g", {"pointer-events": "none"}, [this._playheadLine, this._playheadTriangle]);
		private readonly _boxHighlight = <SVGRectElement> svgElement("rect", {fill: "none", stroke: "white", "stroke-width": 2, "pointer-events": "none", x: 1, y: 11, width: 30, height: 26});
		private readonly _selectionFill = <SVGRectElement> svgElement("rect", {fill: "#808080", opacity: 0.28, stroke: "none", "pointer-events": "none", visibility: "hidden", x: 1, y: 11, width: 30, height: 26});
		private readonly _selectionHighlight = <SVGRectElement> svgElement("rect", {fill: "none", stroke: "white", "stroke-width": 2, "stroke-dasharray": "4 2", "pointer-events": "none", visibility: "hidden", x: 1, y: 11, width: 30, height: 26});
		private readonly _upHighlight = <SVGPathElement> svgElement("path", {fill: "black", stroke: "black", "stroke-width": 1, "pointer-events": "none"});
		private readonly _downHighlight = <SVGPathElement> svgElement("path", {fill: "black", stroke: "black", "stroke-width": 1, "pointer-events": "none"});

		private readonly _grid: Box[][] = [];
		private _mouseX: number = 0;
		private _mouseY: number = 0;
		private _mouseOver: boolean = false;
		private _mouseDown: boolean = false;
		private _dragSelecting: boolean = false;
		private _dragBar: number = 0;
		private _dragChannel: number = 0;
		private _pressedOnCurrentBox: boolean = false;
		private _selectionBarStart: number = 0;
		private _selectionBarEnd: number = 0;
		private _selectionChannelStart: number = 0;
		private _selectionChannelEnd: number = 0;
		private _digits: string = "";
		private _editorHeight: number = 122;
		private _channelHeight: number = 28;
		private _renderedChannelCount: number = 0;
		private _renderedBarCount: number = 0;
		private _renderedPatternCount: number = 0;
		private _renderedPlayhead: number = -1;
		private _changePattern: ChangePattern | null = null;

		constructor(private _doc: SongDocument, private _songEditor?: unknown) {
			this._svg.appendChild(this._rulerContainer);
			this._svg.appendChild(this._boxContainer);
			this._svg.appendChild(this._boxHighlight);
			this._svg.appendChild(this._selectionFill);
			this._svg.appendChild(this._selectionHighlight);
			this._svg.appendChild(this._upHighlight);
			this._svg.appendChild(this._downHighlight);
			this._svg.appendChild(this._playhead);

			this._lifecycle.frame(this._animatePlayhead);
			this._lifecycle.listen(this._svg, "mousedown", this._whenMousePressed);
			this._lifecycle.listen(document, "mousemove", this._whenMouseMoved);
			this._lifecycle.listen(document, "mouseup", this._whenMouseReleased);
			this._lifecycle.listen(this._svg, "mouseover", this._whenMouseOver);
			this._lifecycle.listen(this._svg, "mouseout", this._whenMouseOut);

			this._lifecycle.listen(this._select, "change", this._whenSelectChanged);
		}

		private _whenSelectChanged = (): void => {
			this._setPattern(this._select.selectedIndex);
		}

		private _animatePlayhead = (timestamp: number): void => {
			const playhead = this._barWidth * this._doc.synth.playhead;
			if (this._renderedPlayhead != playhead) {
				this._renderedPlayhead = playhead;
				this._playhead.setAttribute("transform", `translate(${playhead}, 0)`);
			}
			this._lifecycle.frame(this._animatePlayhead);
		}

		private _findBar(): number {
			return Math.floor(Math.min(this._doc.song.barCount - 1, Math.max(0, this._mouseX / this._barWidth)));
		}

		private _findChannel(): number {
			return Math.floor(Math.min(this._doc.song.getChannelCount() - 1, Math.max(0, (this._mouseY - this._rulerHeight) / this._channelHeight)));
		}

		public get channelHeight(): number {
			return this._channelHeight;
		}
		
		public getSelection(): TrackSelection {
			const channelMax: number = this._doc.song.getChannelCount() - 1;
			const barMax: number = this._doc.song.barCount - 1;
			return {
				barStart: Math.min(barMax, Math.min(this._selectionBarStart, this._selectionBarEnd)),
				barEnd: Math.min(barMax, Math.max(this._selectionBarStart, this._selectionBarEnd)),
				channelStart: Math.min(channelMax, Math.min(this._selectionChannelStart, this._selectionChannelEnd)),
				channelEnd: Math.min(channelMax, Math.max(this._selectionChannelStart, this._selectionChannelEnd)),
			};
		}

		public hasSelection(): boolean {
			const selection: TrackSelection = this.getSelection();
			return selection.barStart != selection.barEnd || selection.channelStart != selection.channelEnd;
		}

		private _isMultiSelected(bar: number, channel: number): boolean {
			if (!this.hasSelection()) return false;
			const selection: TrackSelection = this.getSelection();
			return bar >= selection.barStart && bar <= selection.barEnd && channel >= selection.channelStart && channel <= selection.channelEnd;
		}

		public clearSelection(): void {
			this._selectionBarStart = this._selectionBarEnd = this._doc.bar;
			this._selectionChannelStart = this._selectionChannelEnd = this._doc.channel;
		}

		/** Moves the box selection with its music after bars are inserted (positive) or deleted before it. */
		public shiftSelection(bars: number): void {
			const clamp = (bar: number) => Math.max(0, Math.min(this._doc.song.barCount - 1, bar + bars));
			this._selectionBarStart = clamp(this._selectionBarStart);
			this._selectionBarEnd = clamp(this._selectionBarEnd);
			this._digits = "";
		}

		// Scrolls the moving corner of a keyboard-extended selection into view.
		private _revealSelectionEnd(): void {
			const bar = this._selectionBarEnd;
			this._doc.barScrollPos = Math.min(bar, Math.max(bar - (this._doc.trackVisibleBars - 1), this._doc.barScrollPos));
			const scroller = this.container.closest<HTMLElement>(".trackContainer");
			if (!scroller) return;
			scroller.scrollLeft = this._doc.barScrollPos * this._barWidth;
			const top = this._rulerHeight + this._selectionChannelEnd * this._channelHeight, bottom = top + this._channelHeight;
			if (top < scroller.scrollTop) scroller.scrollTop = top;
			else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight;
		}

		private _setChannelBar(channel: number, bar: number): void {
			this._selectionBarStart = this._selectionBarEnd = bar;
			this._selectionChannelStart = this._selectionChannelEnd = channel;
			new ChangeChannelBar(this._doc, channel, bar);
			this._digits = "";
			this._doc.forgetLastChange();
		}

		private _setPattern(pattern: number): void {
			if (this.hasSelection()) {

				const selection: TrackSelection = this.getSelection();
				const sequence: ChangeSequence = new ChangeSequence();
				for (let channel: number = selection.channelStart; channel <= selection.channelEnd; channel++) {
					for (let bar: number = selection.barStart; bar <= selection.barEnd; bar++) {
						sequence.append(new ChangeBarPattern(this._doc, channel, bar, pattern));
					}
				}
				this._doc.record(sequence);
				this._changePattern = null;
				return;
			}

			const currentValue: number = this._doc.song.channels[this._doc.channel].bars[this._doc.bar];
			const canReplaceLastChange: boolean = this._doc.lastChangeWas(this._changePattern);
			const oldValue: number = canReplaceLastChange ? this._changePattern!.oldValue : currentValue;
			if (pattern != currentValue) {
				this._changePattern = new ChangePattern(this._doc, oldValue, pattern);
				this._doc.record(this._changePattern, canReplaceLastChange);
			}
		}

		public selectNextAvailablePattern(): void {
			const song: Song = this._doc.song;
			const bars: number[] = song.channels[this._doc.channel].bars;
			for (let pattern: number = 1; pattern <= song.patternsPerChannel; pattern++) {
				if (bars.indexOf(pattern) == -1) {
					this._setPattern(pattern);
					return;
				}
			}
		}

		// N / Ctrl+N: each selected channel gets its own lowest unused (or empty) pattern,
		// which starts with the instruments last shown for that channel.
		private _setFreshPatterns(empty: boolean): void {
			const doc = this._doc, song = doc.song;
			const sel = this.hasSelection() ? this.getSelection() : {channelStart: doc.channel, channelEnd: doc.channel, barStart: doc.bar, barEnd: doc.bar};
			const picks: {channel: number; index: number; instruments: number[]}[] = [];
			for (let c = sel.channelStart; c <= sel.channelEnd; c++) {
				const channel = song.channels[c];
				let index = 1;
				while (index <= song.patternsPerChannel && (empty ? channel.patterns[index - 1].notes.length > 0 : channel.bars.includes(index))) index++;
				// A channel with no free pattern leaves the whole selection unchanged.
				if (index > Config.patternsPerChannelMax) return;
				const recent = song.getPattern(c, doc.bar)?.instruments ?? doc.recentPatternInstruments[c] ?? [doc.viewedInstrument[c] ?? 0];
				const instruments = recent.filter(i => i < channel.instruments.length).slice(0, song.layeredInstruments ? 4 : 1);
				picks.push({channel: c, index, instruments: instruments.length ? instruments : [0]});
			}
			const group = new ChangeGroup();
			const count = Math.max(...picks.map(pick => pick.index));
			if (count > song.patternsPerChannel) group.append(new ChangePatternsPerChannel(doc, count));
			for (const {channel, index, instruments} of picks) {
				let repointed = false;
				for (let b = sel.barStart; b <= sel.barEnd; b++) {
					const change = new ChangeBarPattern(doc, channel, b, index);
					if (!change.isNoop()) repointed = true;
					group.append(change);
				}
				if (repointed && song.patternInstruments) song.channels[channel].patterns[index - 1].instruments = instruments;
			}
			doc.record(group);
		}

		public pasteNumbers(): void {
            const copy = numberClipboard.read();
            const channels=copy?.channels;if(!channels?.length)return;
            const song=this._doc.song,sel=this.hasSelection()?this.getSelection():{barStart:this._doc.bar,barEnd:Math.min(song.barCount-1,this._doc.bar+(channels[0].bars?.length??1)-1),channelStart:this._doc.channel,channelEnd:Math.min(song.getChannelCount()-1,this._doc.channel+channels.length-1)};
            const group=new ChangeGroup();
            for(let c=sel.channelStart;c<=sel.channelEnd;c++){const bars=channels[(c-sel.channelStart)%channels.length].bars;if(!bars?.length)continue;
                for(let b=sel.barStart;b<=sel.barEnd;b++){const n=bars[(b-sel.barStart)%bars.length]>>>0;if(n>Config.patternsPerChannelMax)continue;if(n>song.patternsPerChannel)group.append(new ChangePatternsPerChannel(this._doc,n));group.append(new ChangeBarPattern(this._doc,c,b,n));}}
            this._doc.record(group);
        }
        public movePlayheadToMouse(): boolean {
            if (!this._mouseOver) return false;
            this._doc.synth.playhead = Math.max(0, Math.min(this._doc.song.barCount - 0.0001, this._mouseX / this._barWidth));
            return true;
        }
        public onKeyPressed(event: KeyboardEvent): void {
			if(event.altKey)return;
            const modified=event.ctrlKey||event.metaKey;
            if(modified&&(event.keyCode===13||event.keyCode===8)){event.keyCode===13?this.insertChannel():this.deleteChannels();event.preventDefault();return;}
            if(modified&&(event.keyCode===38||event.keyCode===40)){const sel=this.hasSelection()?this.getSelection():{channelStart:this._doc.channel,channelEnd:this._doc.channel};this._finishChannelChange(new ChangeChannelOrder(this._doc,sel.channelStart,sel.channelEnd,event.keyCode===38?-1:1));event.preventDefault();return;}
            if(event.keyCode===86 && modified && event.shiftKey){this.pasteNumbers();event.preventDefault();return;}
            if(event.keyCode===65){ // A and Ctrl/Cmd+A
                this._doc.noteSelection=null;
                const sel=this.getSelection(),song=this._doc.song;
                if(event.shiftKey){
                    const full=sel.barStart===0&&sel.barEnd===song.barCount-1;
                    this._selectionBarStart=full?this._doc.bar:0;this._selectionBarEnd=full?this._doc.bar:song.barCount-1;
                    this._selectionChannelStart=sel.channelStart;this._selectionChannelEnd=sel.channelEnd;
                }else if(sel.barStart===0&&sel.barEnd===song.barCount-1&&sel.channelStart===0&&sel.channelEnd===song.getChannelCount()-1)this.clearSelection();
                else {this._selectionBarStart=0;this._selectionBarEnd=song.barCount-1;this._selectionChannelStart=0;this._selectionChannelEnd=song.getChannelCount()-1;}
                this.render();this._doc.notifier.changed();event.preventDefault();return;
            }
            if(!modified&&(event.keyCode===77||event.keyCode===83)&&(event.shiftKey||this.hasSelection())){
                const song=this._doc.song,sel=this.hasSelection()?this.getSelection():{channelStart:this._doc.channel,channelEnd:this._doc.channel};
                const selected=(i:number)=>i>=sel.channelStart&&i<=sel.channelEnd;
                const group=new ChangeGroup();
                if(event.keyCode===77){const all=event.shiftKey;const mute=all?!song.channels.some(c=>c.muted):song.channels.some((c,i)=>selected(i)&&!c.muted);song.channels.forEach((_,i)=>{if(all||selected(i))group.append(new ChangeInstrumentMute(this._doc,mute,i));});}
                else {const desired=(i:number)=>event.shiftKey?selected(i):!selected(i);const already=song.channels.every((c,i)=>c.muted===desired(i));song.channels.forEach((_,i)=>group.append(new ChangeInstrumentMute(this._doc,already?false:desired(i),i)));}
                this._doc.record(group);event.preventDefault();return;
            }
            if(event.keyCode===78&&!event.shiftKey){this._setFreshPatterns(modified);event.preventDefault();return;}
            if(event.keyCode===68&&!modified){
                const song=this._doc.song,sel=this.hasSelection()?this.getSelection():{channelStart:this._doc.channel,channelEnd:this._doc.channel,barStart:this._doc.bar,barEnd:this._doc.bar};
                const group=new ChangeGroup();
                for(let c=sel.channelStart;c<=sel.channelEnd;c++){
                    const channel=song.channels[c],remap=new Map<number,number>();
                    for(let b=sel.barStart;b<=sel.barEnd;b++){
                        const old=channel.bars[b];if(!old)continue;
                        if(!channel.bars.some((n,i)=>n===old&&(i<sel.barStart||i>sel.barEnd)))continue;
                        let next=remap.get(old);
                        if(next===undefined){next=1;while(next<=song.patternsPerChannel&&channel.bars.includes(next))next++;
                            if(next>Config.patternsPerChannelMax)continue;
                            if(next>song.patternsPerChannel)group.append(new ChangePatternsPerChannel(this._doc,next));
                            channel.patterns[next-1].notes=channel.patterns[old-1].cloneNotes();channel.patterns[next-1].instruments=channel.patterns[old-1].instruments.slice();remap.set(old,next);
                        }
                        group.append(new ChangeBarPattern(this._doc,c,b,next));
                    }
                }
                this._doc.record(group);event.preventDefault();return;
            }
            // Ctrl/Cmd+Left/Right navigate (and extend with Shift) like the bare arrows.
            if(modified&&event.keyCode!==37&&event.keyCode!==39)return;
            if(event.keyCode===27){this._doc.noteSelection=null;this.clearSelection();this.render();this._doc.notifier.changed();event.preventDefault();return;}
            if(event.shiftKey&&event.keyCode>=37&&event.keyCode<=40){
                if(!this.hasSelection())this.clearSelection();
                if(event.keyCode===37)this._selectionBarEnd=Math.max(0,this._selectionBarEnd-1);
                if(event.keyCode===39)this._selectionBarEnd=Math.min(this._doc.song.barCount-1,this._selectionBarEnd+1);
                if(event.keyCode===38)this._selectionChannelEnd=Math.max(0,this._selectionChannelEnd-1);
                if(event.keyCode===40)this._selectionChannelEnd=Math.min(this._doc.song.getChannelCount()-1,this._selectionChannelEnd+1);
                this._revealSelectionEnd();
                // A selection change alone redraws nothing, so draw it here.
                this.render();
                this._doc.notifier.changed();event.preventDefault();return;
            }
			switch (event.keyCode) {
                case 46: this._setPattern(0);event.preventDefault();break;
				case 38: // up
					this._setChannelBar((this._doc.channel - 1 + this._doc.song.getChannelCount()) % this._doc.song.getChannelCount(), this._doc.bar);
					event.preventDefault();
					break;
				case 40: // down
					this._setChannelBar((this._doc.channel + 1) % this._doc.song.getChannelCount(), this._doc.bar);
					event.preventDefault();
					break;
				case 37: // left
					this._setChannelBar(this._doc.channel, (this._doc.bar + this._doc.song.barCount - 1) % this._doc.song.barCount);
					event.preventDefault();
					break;
				case 39: // right
					this._setChannelBar(this._doc.channel, (this._doc.bar + 1) % this._doc.song.barCount);
					event.preventDefault();
					break;
				case 48: case 49: case 50: case 51: case 52: case 53: case 54: case 55: case 56: case 57: // 0-9
                    if (event.shiftKey) {
                        const index = (event.keyCode === 48 ? 10 : event.keyCode - 48) - 1;
                        if (index < this._doc.song.channels[this._doc.channel].instruments.length) this._doc.record(new ChangeSelectInstrument(this._doc,index));
                        event.preventDefault(); break;
                    }
					this._nextDigit(String(event.keyCode - 48));
					event.preventDefault();
					break;
				case 96: case 97: case 98: case 99: case 100: case 101: case 102: case 103: case 104: case 105: // numpad 0-9
					this._nextDigit(String(event.keyCode - 96));
					event.preventDefault();
					break;
				case 78: // n
					this._digits = "";
					this.selectNextAvailablePattern();
					event.preventDefault();
					break;
				default:
					this._digits = "";
					break;
			}
		}

		private _nextDigit(digit: string): void {
			this._digits += digit;
			let parsed: number = parseInt(this._digits);
			if (parsed <= this._doc.song.patternsPerChannel) {
				this._setPattern(parsed);
				return;
			}

			this._digits = digit;
			parsed = parseInt(this._digits);
			if (parsed <= this._doc.song.patternsPerChannel) {
				this._setPattern(parsed);
				return;
			}

			this._digits = "";
		}

		private _whenMouseOver = (event: MouseEvent): void => {
			if (this._mouseOver) return;
			this._mouseOver = true;
		}

		private _whenMouseOut = (event: MouseEvent): void => {
			if (!this._mouseOver) return;
			this._mouseOver = false;
		}

		private _updateMousePosition(event: MouseEvent): void {
			const boundingRect: ClientRect = this._svg.getBoundingClientRect();
			this._mouseX = (event.clientX || event.pageX) - boundingRect.left;
			this._mouseY = (event.clientY || event.pageY) - boundingRect.top;
		}

        public insertChannel(): void {
            const selection=this.hasSelection()?this.getSelection():null;
            this._finishChannelChange(new ChangeInsertChannel(this._doc,selection?.channelEnd ?? this._doc.channel));
        }
        public deleteChannels(): void {
            const selection=this.hasSelection()?this.getSelection():null;
            this._finishChannelChange(new ChangeRemoveChannel(this._doc,selection?.channelStart ?? this._doc.channel,selection?.channelEnd ?? this._doc.channel));
        }
        private _finishChannelChange(change: ChangeSequence | ChangeInsertChannel | ChangeRemoveChannel | ChangeChannelOrder): void {
            this.clearSelection();this._digits="";this._doc.record(change);this._doc.forgetLastChange();this._doc.notifier.changed();
        }
        private _openChannelMenu(index: number, x: number, y: number): void {
            this._channelMenu?.close();this._barMenu?.close();
            const song=this._doc.song,drum=index>=song.pitchChannelCount;
            const first=drum?song.pitchChannelCount:0,last=drum?song.getChannelCount()-1:song.pitchChannelCount-1;
            const menu=new PopupMenu({entries:[
                {kind:"item",id:"channelRename",label:"Rename...",onSelect:()=>{
                    const input=html.input({type:"text",value:song.channels[index].name,maxLength:30,"aria-label":"Channel name",className:"cb-track-channel-name"});
                    input.setAttribute("aria-label","Channel name");input.style.top=(this._rulerHeight+index*this._channelHeight)+"px";this.container.appendChild(input);input.focus();input.select();
                    let done=false;const finish=(save:boolean)=>{if(done)return;done=true;if(save)this._doc.record(new ChangeChannelName(this._doc,index,input.value));input.remove();this.container.closest<HTMLElement>(".beepboxEditor")?.focus();};
                    input.addEventListener("blur",()=>finish(true));input.addEventListener("keydown",e=>{e.stopPropagation();if(e.key==="Enter"||e.key==="Escape"){e.preventDefault();finish(e.key==="Enter");}});
                }},
                {kind:"item",id:"channelUp",label:"Move Channel Up",disabled:index===first,onSelect:()=>this._finishChannelChange(new ChangeChannelOrder(this._doc,index,index,-1))},
                {kind:"item",id:"channelDown",label:"Move Channel Down",disabled:index===last,onSelect:()=>this._finishChannelChange(new ChangeChannelOrder(this._doc,index,index,1))},
                {kind:"item",id:"channelMute",label:"Mute Channel",onSelect:()=>this._doc.record(new ChangeInstrumentMute(this._doc,!song.channels[index].muted,index))},
                {kind:"item",id:"channelSolo",label:"Solo Channel",onSelect:()=>this._doc.record(new ChangeSoloChannel(this._doc,index))},
                {kind:"item",id:"channelInsert",label:"Insert Channel Below",disabled:(drum?song.drumChannelCount:song.pitchChannelCount)>=(drum?Config.drumChannelCountMax:Config.pitchChannelCountMax),onSelect:()=>this.insertChannel()},
                {kind:"item",id:"channelDelete",label:"Delete This Channel",disabled:!drum&&song.pitchChannelCount===1,onSelect:()=>this.deleteChannels()},
            ],onClose:()=>{this._channelMenu=null;this.container.closest<HTMLElement>(".beepboxEditor")?.focus();}});
            this._channelMenu=menu;menu.openAtPoint(x,y);
        }

        private _openBarMenu(bar: number): void {
            this._barMenu?.close();
            const act = (action: "before" | "after" | "delete"): void => {
                const index = bar + (action === "after" ? 1 : 0);
                const change = action === "delete" ? new ChangeDeleteBar(this._doc, bar) : new ChangeInsertBar(this._doc, index);
                if (change.isNoop()) return;
                if (action === "delete") {
                    this._doc.bar = Math.max(0, bar - 1);
                    if (this._doc.synth.playhead > bar) this._doc.synth.playhead--;
                } else {
                    this._doc.bar = index;
                    if (this._doc.synth.playhead >= index) this._doc.synth.playhead++;
                }
                this.clearSelection();
                this._digits = "";
                this._doc.record(change);
                this._doc.forgetLastChange();
                this._doc.notifier.changed();
            };
            const menu = new PopupMenu({ entries: [
                {kind: "item", id: "barBefore", label: "Insert Bar Before", disabled: this._doc.song.barCount >= 1024, onSelect: () => act("before")},
                {kind: "item", id: "barAfter", label: "Insert Bar After", disabled: this._doc.song.barCount >= 1024, onSelect: () => act("after")},
                {kind: "item", id: "deleteBar", label: "Delete This Bar", disabled: this._doc.song.barCount <= 1, onSelect: () => act("delete")},
            ], onClose: () => { this._barMenu = null; }});
            this._barMenu = menu;
            const rect = this._svg.getBoundingClientRect();
            menu.openAtPoint(rect.left + bar * this._barWidth, rect.top + this._rulerHeight);
        }

		private _whenMousePressed = (event: MouseEvent): void => {
			event.preventDefault();
            this.container.closest<HTMLElement>(".beepboxEditor")?.focus();
			this._updateMousePosition(event);
            if (this._mouseY >= 0 && this._mouseY < this._rulerHeight) {
                this._openBarMenu(this._findBar());
                return;
            }
            this._mouseDown = true;
			this._dragSelecting = false;
			this._dragChannel = this._findChannel();
			this._dragBar = this._findBar();
			if (event.shiftKey) {
				// Shift-click extends the box selection from the existing anchor; no click-to-cycle on release.
				this._dragSelecting = true;
				this._pressedOnCurrentBox = false;
				if (!this.hasSelection()) this.clearSelection();
				this._selectionBarEnd = this._dragBar;
				this._selectionChannelEnd = this._dragChannel;
				this._doc.notifier.changed();
				return;
			}
			this._pressedOnCurrentBox = (this._doc.channel == this._dragChannel && this._doc.bar == this._dragBar);
			this._selectionBarStart = this._selectionBarEnd = this._dragBar;
			this._selectionChannelStart = this._selectionChannelEnd = this._dragChannel;
			this._doc.notifier.changed();
		}

		private _whenMouseMoved = (event: MouseEvent): void => {
			this._updateMousePosition(event);
			if (this._mouseDown) {
				const channel: number = this._findChannel();
				const bar: number = this._findBar();
				if (this._dragSelecting || channel != this._dragChannel || bar != this._dragBar) {
					if (!this._dragSelecting) {
						// The drag selection anchors on the box where the drag started.
						this._dragSelecting = true;
						new ChangeChannelBar(this._doc, this._dragChannel, this._dragBar);
						this._doc.forgetLastChange();
					}
					if (this._selectionBarEnd != bar || this._selectionChannelEnd != channel) {
						this._selectionBarEnd = bar;
						this._selectionChannelEnd = channel;
						this._doc.notifier.changed();
					}
				}
			}
			this._updatePreview();
		}

		private _whenMouseReleased = (event: MouseEvent): void => {
			if (!this._mouseDown) return;
			this._mouseDown = false;
			if (this._dragSelecting) {
				this._dragSelecting = false;
				this._digits = "";
				this._doc.notifier.changed();
				return;
			}

			const channel: number = this._dragChannel;
			const bar: number = this._dragBar;
			if (this._pressedOnCurrentBox) {
				const up: boolean = ((this._mouseY - this._rulerHeight) % this._channelHeight) < this._channelHeight / 2;
				const patternCount: number = this._doc.song.patternsPerChannel;
				this._setPattern((this._doc.song.channels[channel].bars[bar] + (up ? 1 : patternCount)) % (patternCount + 1));
			} else {
				this._setChannelBar(channel, bar);
			}
		}

		private _updatePreview(): void {
			let channel: number = this._findChannel();
			let bar: number = this._findBar();

			const wideScreen: boolean = window.innerWidth > 700;
			if (!wideScreen) {
				bar = this._doc.bar;
				channel = this._doc.channel;
			}

			const selected: boolean = (bar == this._doc.bar && channel == this._doc.channel);

			if (this._mouseOver && !this._mouseDown && (!selected || this._mouseY < this._rulerHeight)) {
				this._boxHighlight.setAttribute("x", "" + (1 + this._barWidth * bar));
				this._boxHighlight.setAttribute("y", "" + (this._rulerHeight + 1 + (this._channelHeight * channel)));
				this._boxHighlight.setAttribute("height", "" + (this._channelHeight - 2));
				if (this._mouseY < this._rulerHeight) {
                    this._boxHighlight.setAttribute("y", "1");
                    this._boxHighlight.setAttribute("height", "7");
                }
                this._boxHighlight.style.visibility = "visible";
			} else {
				this._boxHighlight.style.visibility = "hidden";
			}

			if ((this._mouseOver || !wideScreen) && selected && this._mouseY >= this._rulerHeight && !this.hasSelection()) {
				const up: boolean = ((this._mouseY - this._rulerHeight) % this._channelHeight) < this._channelHeight / 2;
				const center: number = this._barWidth * (bar + 0.8);
				const middle: number = this._rulerHeight + this._channelHeight * (channel + 0.5);
				const base: number = this._channelHeight * 0.1;
				const tip: number = this._channelHeight * 0.4;
				const width: number = this._channelHeight * 0.175;

				this._upHighlight.setAttribute("fill", up && wideScreen ? "#fff" : "#000");
				this._downHighlight.setAttribute("fill", !up && wideScreen ? "#fff" : "#000");

				this._upHighlight.setAttribute("d", `M ${center} ${middle - tip} L ${center + width} ${middle - base} L ${center - width} ${middle - base} z`);
				this._downHighlight.setAttribute("d", `M ${center} ${middle + tip} L ${center + width} ${middle + base} L ${center - width} ${middle + base} z`);

				this._upHighlight.style.visibility = "visible";
				this._downHighlight.style.visibility = "visible";
			} else {
				this._upHighlight.style.visibility = "hidden";
				this._downHighlight.style.visibility = "hidden";
			}

			if (this.hasSelection()) {
				const selection: TrackSelection = this.getSelection();
				const x: number = 1 + this._barWidth * selection.barStart;
				const y: number = this._rulerHeight + 1 + this._channelHeight * selection.channelStart;
				const width: number = this._barWidth * (selection.barEnd - selection.barStart + 1) - 2;
				const height: number = this._channelHeight * (selection.channelEnd - selection.channelStart + 1) - 2;
				for (const rect of [this._selectionFill, this._selectionHighlight]) {
					rect.setAttribute("x", "" + x);
					rect.setAttribute("y", "" + y);
					rect.setAttribute("width", "" + width);
					rect.setAttribute("height", "" + height);
					rect.style.visibility = "visible";
				}
			} else {
				this._selectionFill.style.visibility = "hidden";
				this._selectionHighlight.style.visibility = "hidden";
			}

			this._select.style.left = (this._barWidth * this._doc.bar) + "px";
			this._select.style.top = (this._rulerHeight + this._channelHeight * this._doc.channel) + "px";
			this._select.style.height = this._channelHeight + "px";

			const patternCount: number = this._doc.song.patternsPerChannel + 1;
			for (let i: number = this._renderedPatternCount; i < patternCount; i++) {
				this._select.appendChild(html.option(i, i, false, false));
			}
			for (let i: number = patternCount; i < this._renderedPatternCount; i++) {
				this._select.removeChild(<Node> this._select.lastChild);
			}
			this._renderedPatternCount = patternCount;
			const selectedPattern: number = this._doc.song.channels[this._doc.channel].bars[this._doc.bar];
			if (this._select.selectedIndex != selectedPattern) this._select.selectedIndex = selectedPattern;
		}

		public render(): void {
			const channelCount: number = this._doc.song.getChannelCount();
			this._channelHeight = 28;

			// If the selection no longer contains the selected box (e.g. after keyboard navigation or undo), drop it.
			if (this.hasSelection() && !this._mouseDown && !this._isMultiSelected(this._doc.bar, this._doc.channel)) {
				this.clearSelection();
			}

			if (this._renderedChannelCount != channelCount) {
				for (let y: number = this._renderedChannelCount; y < channelCount; y++) {
					this._grid[y] = [];
					for (let x: number = 0; x < this._renderedBarCount; x++) {
						const box: Box = new Box(x, y);
						this._boxContainer.appendChild(box.container);
						this._grid[y][x] = box;
					}
				}

				for (let y: number = channelCount; y < this._renderedChannelCount; y++) {
					for (let x: number = 0; x < this._renderedBarCount; x++) {
						this._boxContainer.removeChild(this._grid[y][x].container);
					}
				}

				this._grid.length = channelCount;
			}

			if (this._renderedBarCount != this._doc.song.barCount) {
				for (let y: number = 0; y < channelCount; y++) {
					for (let x: number = this._renderedBarCount; x < this._doc.song.barCount; x++) {
						const box: Box = new Box(x, y);
						this._boxContainer.appendChild(box.container);
						this._grid[y][x] = box;
					}
					for (let x: number = this._doc.song.barCount; x < this._renderedBarCount; x++) {
						this._boxContainer.removeChild(this._grid[y][x].container);
					}
					this._grid[y].length = this._doc.song.barCount;
				}

				for (let x: number = this._renderedBarCount; x < this._doc.song.barCount; x++) {
					this._rulerContainer.appendChild(svgElement("rect", {
						x: x * this._barWidth + 1,
						y: 1,
						width: 30,
						height: 5,
						fill: x % 4 === 0 ? "#555555" : "#222222",
					}));
				}
				while (this._rulerContainer.childNodes.length > this._doc.song.barCount) {
					this._rulerContainer.removeChild(this._rulerContainer.lastChild!);
				}

				this._renderedBarCount = this._doc.song.barCount;
				const editorWidth = 32 * this._doc.song.barCount;
				this._gridWrap.style.width = editorWidth + "px";
				this.container.style.width = `calc(${editorWidth}px + var(--track-channel-width))`;
				this._svg.setAttribute("width", editorWidth + "");
			}

			if (this._renderedChannelCount != channelCount) {
				this._renderedChannelCount = channelCount;
				this._editorHeight = this._rulerHeight + channelCount * this._channelHeight;
				this._svg.setAttribute("height", "" + this._editorHeight);
				this._playheadLine.setAttribute("height", "" + this._editorHeight);
				this.container.style.height = this._editorHeight + "px";
			}

			const iconRows: HTMLElement[] = [];
			for (let j: number = 0; j < channelCount; j++) {
				const iconName = channelIconName(this._doc.song.channels[j]);
                const channel = this._doc.song.channels[j];
                const speakerPath = "M4 16L4 10L8 10L13 5L13 21L8 16z";
                const waves = " M15 11L16 10A7.2 7.2 0 0 1 16 16L15 15A5.8 5.8 0 0 0 15 12z M18 8L19 7A11.5 11.5 0 0 1 19 19L18 18A10.1 10.1 0 0 0 18 8z";
                const speaker = html.div({className: "cb-track-speaker", role: "button", title: channel.muted ? "Unmute channel" : "Mute channel", "aria-pressed": String(channel.muted)}, [
                    svgElement("svg", {viewBox: "3 3 20 20", "aria-hidden": "true"}, [svgElement("path", {d: speakerPath + (channel.muted ? "" : waves), fill: "currentColor"})]),
                ]);
                const icon = html.div({className: "cb-track-instrument"}, [createIcon(iconName, 16)]);
                const number = html.div({className: "cb-track-channel-number"}, [html.text(String(j < this._doc.song.pitchChannelCount ? j + 1 : j - this._doc.song.pitchChannelCount + 1))]);
                speaker.style.display=this._doc.enableChannelMuting ? "" : "none";
                const row = html.div({className: "cb-track-icon-row" + (channel.muted ? " is-muted" : ""), style: `--channel-color: ${this._doc.song.getChannelColorBright(j)};`, title: channel.name || `Channel ${j + 1}`}, [speaker, icon, number]);
                speaker.addEventListener("mousedown", e => {
                    e.preventDefault();
                    this._doc.record(new ChangeInstrumentMute(this._doc, !channel.muted, j));
                });
                for (const part of [icon, number]) part.addEventListener("mousedown", e => {
                    e.preventDefault();
                    this._setChannelBar(j, this._doc.bar);
                    const rect=part.getBoundingClientRect();this._openChannelMenu(j,rect.left,rect.bottom);
                });
                iconRows.push(row);

				for (let i: number = 0; i < this._renderedBarCount; i++) {
					const pattern: Pattern | null = this._doc.song.getPattern(j, i);
					const selected: boolean = (i == this._doc.bar && j == this._doc.channel);
					const dim: boolean = (pattern == null || pattern.notes.length == 0);
					const muted: boolean = this._doc.song.channels[j].muted;
					let color: string;
					if (selected) {
						color = this._doc.song.getChannelColorBright(j);
					} else if (muted) {

						color = "#161616";
					} else {
						color = dim ? this._doc.song.getChannelColorDim(j) : this._doc.song.getChannelColorBright(j);
					}
					this._grid[j][i].setIndex(this._doc.song.channels[j].bars[i], selected, color);
				}
			}
			this._iconColumn.replaceChildren(...iconRows);

			this._updatePreview();
		}
	}
