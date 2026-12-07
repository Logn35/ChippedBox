import { importJson } from "../../model/json";
import { ChangeSong } from "../../document/changes";
import { SongDocument } from "../../document/SongDocument";
import { html } from "../shell/html";
import { SelectRow, Box, createIcon } from "../ui";
import { parse } from "../../import/ftm/parse";
import { convert, type ImportCategory, type ImportReport } from "../../import/ftm/convert";
import type { FtmModule } from "../../import/ftm/types";
import type { SongEditor } from "../shell/SongEditor";
import type { Prompt } from "./Prompt";
/** Alpha: FamiTracker (.ftm) import is off; only JSON songs import. Set true to restore it. */
const FTM_IMPORT = false;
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
const categoryTitles: Record<ImportCategory,string> = {
    "dpcm-link":"Samples to add as links", rounding:"Timing", pitch:"Pitch",
    sequence:"Instrument sequences", effect:"Effects", capacity:"Limits", loop:"Loop",
    "fixture-policy":"Other", parser:"Other", dpcm:"Samples",
};
function reportMessage(message:string):string {
    const timing=message.match(/^24-part absolute grid maximum error ([\d.]+) tracker ticks; BPM ([\d.]+); duration drift (-?[\d.]+) seconds\.$/);
    if(timing) {
        const ms=Math.abs(Number(timing[3]))*1000;
        return `Notes placed within ${Number(timing[1]).toFixed(2)} tracker ticks of the original; song length differs by ${ms<1?"under 1 ms":`${ms.toFixed(1)} ms`} (BPM ${timing[2]}).`;
    }
    return message.replace("Pitch mapping uses the converter's NTSC period table and modern vibrato approximation.","Pitch and vibrato are approximated using NTSC tuning.");
}
export class ImportPrompt implements Prompt {
    private readonly file = input({type:"file", accept:FTM_IMPORT?".json,.ftm,application/json":".json,application/json"});
    public readonly container = div({className:"prompt cb-export"});
    private disposed = false;
    private imported = false;
    constructor(private doc: SongDocument, private editor: SongEditor) {
        this.frame("Import", [div({},[text(FTM_IMPORT?"Choose a JSON song or FamiTracker (.ftm) module.":"Choose a JSON song.")]), this.file]);
        this.file.addEventListener("change", this.selected);
    }
    public dismiss = ():void => this.close();
    private close = ():void => {
        if (!this.imported) { this.doc.undo(); return; }
        this.doc.prompt = null;
        this.doc.clearPromptFromHistory();
        this.doc.notifier.changed(); this.doc.notifier.notifyWatchers();
    };
    private frame(title:string, children:Node[], okay?:()=>void):void {
        const close=button({variant:"prompt-close",className:"cb-export__close cb-ui-focus", "aria-label":"Close"},[createIcon("close",12)]);
        close.onclick=this.close;
        this.container.replaceChildren(close,div({className:"cb-export__title"},[text(title)]),...children);
        if (okay) {
            const accept=button({className:"cb-export__button cb-ui-focus"},[text("Okay")]);
            accept.onclick=okay;
            this.container.append(div({className:"cb-export__buttons"},[accept]));
        }
    }
    private commit(source:string, report?:ImportReport, samples?:SongDocument["song"]["samples"]):void {
        this.imported=true;
        // Replace the file prompt's history entry, exactly as JSON import does.
        this.doc.record(new ChangeSong(this.doc,source),true);
        // Keep the converter's live sample identities; URL placeholders intentionally
        // have no audio when opened in a later session.
        if(samples) this.doc.song.samples=samples;
        // File reads finish outside the input event that normally flushes changes.
        // Publish and render the replacement before presenting its report.
        this.doc.notifier.notifyWatchers();
        this.editor.whenUpdated();
        if (!report?.losses.length) { this.close(); return; }
        const list=div({className:"import-report",style: "max-height:50vh; overflow:auto;"});
        const categories=[...new Set(report.losses.map(x=>categoryTitles[x.category]))].sort((a,b)=>a==="Samples to add as links"?-1:b==="Samples to add as links"?1:a.localeCompare(b));
        for(const category of categories) {
            const entries=report.losses.filter(x=>categoryTitles[x.category]===category);
            list.append(new Box({title:`${category} (${entries.length})`,children:entries.map(x=>div({},[text(reportMessage(x.message))]))}).el);
            if(category==="Samples to add as links") {
                const samples=button({className:"cb-export__button"},[text("Open Samples")]);
                samples.onclick=()=>{this.close();this.editor.openSamples();}; list.append(samples);
            }
        }
        this.frame("Import report",[div({},[text(`Imported "${this.doc.song.name || "Untitled"}" with ${report.losses.length} notes about approximations`)]),list],this.close);
        // Reports are presentation only: redo restores the imported song without a file prompt.
        requestAnimationFrame(()=>{if(!this.disposed)this.doc.clearPromptFromHistory();});
    }
    private async importModule(module:FtmModule, index:number):Promise<void> {
        const progress=():void=>this.frame("Import FamiTracker",[div({className:"cb-export__progress cb-export__progress--busy"},[
            div({className:"cb-export__progress-bar"}),div({className:"cb-export__progress-label"},[text("Importing...")])])]);
        const timer=setTimeout(progress,200);
        try {
            await new Promise<void>(resolve=>setTimeout(resolve,0));
            if(this.disposed)return;
            const start=performance.now(), result=convert(module,index);
            performance.measure("ftm-conversion",{start,end:performance.now()});
            clearTimeout(timer);
            if(performance.now()-start>200) {
                progress();
                await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
                if(this.disposed)return;
            }
            this.commit(result.song.toBase64String(),result.report,result.song.samples);
        } catch(error) { this.error(error); } finally {clearTimeout(timer);}
    }
    private error(error:unknown):void {
        this.frame("Import",[div({role:"alert"},[text(error instanceof Error?error.message:String(error))])],this.close);
    }
    private selected = async ():Promise<void> => {
        const file=this.file.files?.[0]; if(!file)return;
        try {
            if(/\.ftm$/i.test(file.name)) {
                if(!FTM_IMPORT)throw new Error("FamiTracker import is turned off in this alpha. Import a JSON song instead.");
                const module=parse(await file.arrayBuffer()); if(this.disposed)return;
                if(module.tracks.length===1) {await this.importModule(module,0);return;}
                const select=new SelectRow({ariaLabel:"Song",value:"0",options:module.tracks.map((track,i)=>({value:String(i),label:`${i+1}. ${track.name}`}))});
                this.frame("Import FamiTracker",[select.el],()=>{void this.importModule(module,Number(select.value));});
            } else {
                const source=await file.text(); if(this.disposed)return;
                const result=importJson(JSON.parse(source));
                if(!result.losses.length){this.commit(source);return;}
                this.frame("Import",[div({className:"import-report",style: "max-height:50vh;overflow:auto;"},result.losses.map(loss=>div({},[text(loss)])))],()=>this.commit(source));
            }
        } catch(error) {this.error(error);}
    };
    public cleanUp=():void=>{this.disposed=true;this.file.removeEventListener("change",this.selected);};
}
