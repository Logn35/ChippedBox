import { ChangeChordsToArpeggio, planChordArpeggio } from "../../document/chord-arpeggio";
import type { SongDocument } from "../../document/SongDocument";
import { SelectRow, createIcon } from "../ui";
import { html } from "../shell/html";
import type { Prompt } from "./Prompt";

/** Confirms the chord helper when a choice or a problem needs the user's attention. */
export class ChordArpeggioPrompt implements Prompt {
    public readonly container: HTMLDivElement;
    private readonly disposers: (()=>void)[]=[];
    constructor(doc:SongDocument) {
        const {div,button,text}=html;
        const close=button({variant:"prompt-close",className:"cb-export__close cb-ui-focus","aria-label":"Close"},[createIcon("close",12)]);
        close.onclick=()=>doc.undo();
        const summary=div({role:"status",className:"cb-chord-summary"}), error=div({role:"alert"});
        const okay=button({variant:"prompt"},[text("Convert")]);
        const first=planChordArpeggio(doc,false);
        let refresh=()=>{};
        const policy=new SelectRow({ariaLabel:"Existing arpeggio",value:"keep",onChange:()=>refresh(),options:[
            {value:"keep",label:"Leave chords on arpeggio instruments unchanged"},
            {value:"replace",label:"Replace the instrument's existing arpeggio"}]});
        policy.el.hidden=!first.conflicts;
        refresh=()=>{
            const plan=planChordArpeggio(doc,policy.value==="replace");
            const lines=[`${plan.chords} chord${plan.chords===1?"":"s"} to convert, ${plan.instruments} instrument${plan.instruments===1?"":"s"} needed.`];
            if(plan.conflicts)lines.push(`${plan.conflicts} chord${plan.conflicts===1?" uses":"s use"} an instrument that already has an arpeggio.`);
            if(plan.unsupported)lines.push(`${plan.unsupported} chord${plan.unsupported===1?" is":"s are"} on an instrument without an arpeggio lane and stay unchanged.`);
            summary.textContent=lines.join(" ");error.textContent=plan.error??(plan.chords?"":"No chords to convert in the selection.");
            okay.disabled=!!plan.error||!plan.chords;
        };
        refresh();
        okay.onclick=()=>{doc.prompt=null;doc.record(new ChangeChordsToArpeggio(doc,policy.value==="replace"),true);};
        this.container=div({className:"prompt cb-export"},[close,div({className:"cb-export__title"},[text("Chords to Arpeggio")]),
            div({},[text("Each chord becomes its lowest note with an instrument that plays the chord's pitches in ascending order, one frame per pitch, looping.")]),summary,policy.el,error,
            div({className:"cb-export__buttons"},[okay])]);
        this.disposers.push(()=>{close.onclick=null;okay.onclick=null;});
    }
    public cleanUp():void {for(const dispose of this.disposers)dispose();}
}
