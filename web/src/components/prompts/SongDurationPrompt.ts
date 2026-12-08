import {ChangeInstrumentMode,perNoteExitLosesSound} from "../../document/instrumentModes";
import { HIDDEN_INSTRUMENT_MODES } from "../../document/default-device";
import { ChangeGroup } from "../../document/Change";
import { Config } from "../../model";
import { ChangeBarCount, ChangeChannelCount, ChangeBeatsPerBar, ChangePatternsPerChannel } from "../../document/changes";
import { SongDocument } from "../../document/SongDocument";
import { html } from "../shell/html";
import { NumberBox, SelectRow } from "../ui";
import type { SongEditor } from "../shell/SongEditor";
import { submitOnEnter, type Prompt } from "./Prompt";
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



	const {button, div, input, text} = html;
	
	export class SongDurationPrompt implements Prompt {
		private readonly _beatsStepper = new NumberBox({min:Config.beatsPerBarMin,max:Config.beatsPerBarMax,value:this._doc.song.beatsPerBar}).el;
		private readonly _barsStepper = new NumberBox({min:Config.barCountMin,max:Config.barCountMax,value:this._doc.song.barCount}).el;
		private readonly _patternsStepper = new NumberBox({min:Config.patternsPerChannelMin,max:Config.patternsPerChannelMax,value:this._doc.song.patternsPerChannel}).el;
        private readonly _instrumentOptions = [
            [0,"One instrument per channel","Each channel has one instrument for the whole song."],
            [1,"One instrument per pattern","Each pattern uses one of the channel's instruments."],
            [4,"One instrument per note","Each note can use a different instrument."],
            [3,"Several instruments per channel","All of a channel's instruments play together, all the time."],
            [2,"Several instruments per pattern","Each pattern can play up to 4 instruments together."],
        ] as const;
        private readonly _instrumentMode = new SelectRow({
            wrapClass: "cb-channel-settings__select", ariaLabel: "Instrument mode",
            options: this._instrumentOptions.map(([mode, label]) => ({value: String(mode), label})),
            // Alpha: the per-channel modes (0, 3) are hidden; a song already in one shows it disabled.
            menuEntries: this._instrumentOptions.filter(([mode]) => !HIDDEN_INSTRUMENT_MODES.has(mode) || mode === this._doc.song.instrumentMode)
                .map(([mode, label]) => ({kind: "item" as const, id: String(mode), label, disabled: HIDDEN_INSTRUMENT_MODES.has(mode)})),
            value: "0", onChange: () => this._updateHelp(),
        });
        private readonly _barPosition = new SelectRow({
            wrapClass: "cb-channel-settings__select", ariaLabel: "Bar count position",
            options: [{value:"end",label:"Apply change at end of song."},{value:"beginning",label:"Apply change at beginning of song."}],
            value: localStorage.getItem("barCountPosition")==="beginning" ? "beginning" : "end",
        });
        private readonly _help = div({className:"cb-channel-settings__help", "aria-live":"polite"});
        private _updateHelp = ():void => { this._help.textContent=this._instrumentOptions.find(([mode])=>String(mode)===this._instrumentMode.value)![2]; };
		private readonly _pitchChannelStepper = new NumberBox({min:Config.pitchChannelCountMin,max:Config.pitchChannelCountMax,value:this._doc.song.pitchChannelCount}).el;
		private readonly _drumChannelStepper = new NumberBox({min:Config.drumChannelCountMin,max:Config.drumChannelCountMax,value:this._doc.song.drumChannelCount}).el;
        private readonly _okayButton = button({className:"cb-export__button cb-channel-settings__okay"}, [text("Okay")]);
        private readonly _cancelButton = button({variant:"prompt-close",className:"cb-export__close", "aria-label":"Close channel settings"},[text("\u00d7")]);
        private _row(label:string, control:HTMLInputElement, note?:string):HTMLDivElement {
            control.setAttribute("aria-label",label.replace(":",""));
            return div({className:"cb-channel-settings__row"},[div({},[text(label),...(note?[div({className:"cb-channel-settings__note"},[text(note)])]:[])]),control]);
        }
        public readonly container = div({className:"prompt cb-export cb-channel-settings"},[
            this._cancelButton,
            div({className:"cb-export__title"},[text("Channel Settings")]),
            this._row("Pitch channels:",this._pitchChannelStepper),
            this._row("Noise channels:",this._drumChannelStepper),
            this._row("Available patterns per channel:",this._patternsStepper),
            this._row("Beats per bar:",this._beatsStepper,"(Multiples of 3 or 4 are recommended)"),
            this._row("Bars per song:",this._barsStepper,"(Multiples of 2 or 4 are recommended)"),
            this._barPosition.el,
            div({className:"cb-channel-settings__divider"}),
            div({className:"cb-channel-settings__heading"},[text("Instruments")]),
            this._instrumentMode.el,this._help,
            div({className:"cb-export__buttons"},[this._okayButton]),
        ]);

		private readonly _removeEnter: () => void;

		constructor(private _doc: SongDocument, private _songEditor: SongEditor) {
			this._removeEnter = submitOnEnter(this.container, () => this._saveChanges());
			this._instrumentMode.setValue(String(this._doc.song.instrumentMode));
            this._updateHelp();
            this._beatsStepper.value = this._doc.song.beatsPerBar + "";
			this._beatsStepper.min = Config.beatsPerBarMin + "";
			this._beatsStepper.max = Config.beatsPerBarMax + "";
			
			this._barsStepper.value = this._doc.song.barCount + "";
			this._barsStepper.min = Config.barCountMin + "";
			this._barsStepper.max = Config.barCountMax + "";
			
			this._patternsStepper.value = this._doc.song.patternsPerChannel + "";
			this._patternsStepper.min = Config.patternsPerChannelMin + "";
			this._patternsStepper.max = Config.patternsPerChannelMax + "";
			
			
			this._pitchChannelStepper.value = this._doc.song.pitchChannelCount + "";
			this._pitchChannelStepper.min = Config.pitchChannelCountMin + "";
			this._pitchChannelStepper.max = Config.pitchChannelCountMax + "";
			
			this._drumChannelStepper.value = this._doc.song.drumChannelCount + "";
			this._drumChannelStepper.min = Config.drumChannelCountMin + "";
			this._drumChannelStepper.max = Config.drumChannelCountMax + "";
			
			this._okayButton.addEventListener("click", this._saveChanges);
			this._cancelButton.addEventListener("click", this._close);
		}
		
		private _close = (): void => { 
			this._doc.undo();
		}
		
		public cleanUp = (): void => {
			this._removeEnter();
			this._okayButton.removeEventListener("click", this._saveChanges);
			this._cancelButton.removeEventListener("click", this._close);
		}
		
		private static _validate(input: HTMLInputElement): number {
			return Math.floor(Math.max(Number(input.min),Math.min(Number(input.max),Number(input.value))));
		}
		
		private _saveChanges = (): void => {
			if(this._instrumentMode.value!=="4" && perNoteExitLosesSound(this._doc,Number(this._instrumentMode.value)) && !window.confirm("Leaving per-note mode uses the most-used instrument in each pattern. Some notes will change sound. Continue?"))return;
            const group: ChangeGroup = new ChangeGroup();
            group.append(new ChangeInstrumentMode(this._doc,Number(this._instrumentMode.value) as 0|1|2|3|4));
			group.append(new ChangeBeatsPerBar(this._doc, SongDurationPrompt._validate(this._beatsStepper)));
			localStorage.setItem("barCountPosition", this._barPosition.value);
			group.append(new ChangeBarCount(this._doc, SongDurationPrompt._validate(this._barsStepper), this._barPosition.value === "beginning"));
			group.append(new ChangePatternsPerChannel(this._doc, SongDurationPrompt._validate(this._patternsStepper)));
			group.append(new ChangeChannelCount(this._doc, SongDurationPrompt._validate(this._pitchChannelStepper), SongDurationPrompt._validate(this._drumChannelStepper)));
			this._doc.prompt = null;
			this._doc.record(group, true);
		}
	}

