import { Song } from "../../model";
import { ChangeSong } from "../../document/changes";
import type { SongDocument } from "../../document/SongDocument";
import { recentSongs } from "../../document/song-recovery";
import { moveNotesSideways } from "../../document/move-notes-sideways";
import type { TrackSelection } from "../editors/TrackEditor";
import { NumberBox, SelectRow, createIcon } from "../ui";
import { html } from "../shell/html";
import { submitOnEnter, type Prompt } from "./Prompt";

const STRATEGY_KEY = "moveNotesSidewaysStrategy";

/** Prompt content only; the editor supplies the shared Dialog and history lifecycle. */
export class QuickWinsPrompt implements Prompt {
    public readonly container: HTMLDivElement;
    private readonly disposers: (()=>void)[]=[];
    constructor(doc:SongDocument, kind:string, selection:TrackSelection) {
        const {div,button,text}=html;
        const close=button({variant:"prompt-close",className:"cb-export__close cb-ui-focus","aria-label":"Close"},[createIcon("close",12)]);
        close.onclick=()=>doc.undo();
        const error=div({role:"alert"});
        const okay=button({variant:"prompt"},[text(kind==="recover"?"Restore":"Okay")]);
        const content:HTMLElement[]=[];
        let apply:()=>string;
        if(kind==="recover") {
            const versions=recentSongs();
            const list=new SelectRow({ariaLabel:"Recent song version",value:"0",options:versions.map((v,i)=>({value:String(i),label:`${v.name} · ${new Date(v.time).toLocaleString()}`}))});
            content.push(div({},[text(versions.length?"Choose a locally saved version to restore.":"No recent songs saved yet.")]),list.el);
            okay.disabled=!versions.length;
            apply=()=>new Song(versions[Number(list.value)].hash).toBase64String();
        } else {
            const amount=new NumberBox({ariaLabel:"Beats to move",min:-doc.song.beatsPerBar,max:doc.song.beatsPerBar,step:1/24,decimals:2,allowTypedDecimals:true,value:0});
            const strategy=new SelectRow({ariaLabel:"Overflow options",value:localStorage.getItem(STRATEGY_KEY)==="wrapAround"?"wrapAround":"overflow",options:[{value:"overflow",label:"Overflow notes across bars"},{value:"wrapAround",label:"Wrap notes around within bars"}]});
            content.push(div({},[text("Beats to move (negative is left, positive is right):"),amount.el]),strategy.el);
            apply=()=>{
                const hash=moveNotesSideways(doc.song,Number(amount.el.value)||0,strategy.value,kind==="sideways"?selection:undefined);
                localStorage.setItem(STRATEGY_KEY,strategy.value);
                return hash;
            };
        }
        okay.onclick=()=>{
            try {
                const hash=apply();doc.prompt=null;
                doc.record(new ChangeSong(doc,hash),true);
            } catch(e) {error.textContent=e instanceof Error?e.message:String(e);}
        };
        this.container=div({className:"prompt cb-export"},[close,div({className:"cb-export__title"},[text(kind==="recover"?"Recover Recent Song":kind==="sidewaysAll"?"Move All Sideways":"Move Notes Sideways")]),...content,error,div({className:"cb-export__buttons"},[okay])]);
        this.disposers.push(submitOnEnter(this.container,()=>okay.click()),()=>{close.onclick=null;okay.onclick=null;});
    }
    public cleanUp():void {for(const dispose of this.disposers)dispose();}
}
