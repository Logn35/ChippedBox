import { HIDDEN_DEVICES, HIDE_BASIC_NOISE } from "../../document/default-device";
import { EffectItem } from "../ui/EffectItem";
import { SliderRow } from "../ui/SliderRow";
import { ChangeReverb } from "../../document/changes";
import { Box } from "../ui/Box";
import { SectionBox } from "../ui/SectionBox";

// Standing decision: enable only once the envelope feature and rows are designed.
const ENVELOPES_ENABLED = false;
import { panelRow } from "../ui/PanelRow";
import { DisclosureButton } from "../ui/DisclosureButton";
import { CheckboxRow } from "../ui/CheckboxRow";
import { SelectRow } from "../ui/SelectRow";
import { InstrumentDropdown } from "../ui/InstrumentDropdown";
import {ChangeChannelInstrument, ChangeSelectInstrument, ChangeSetNotesInstrument} from "../../document/instrumentModes";
import {activeNoteSelection} from "../../document/note-selection";
import {isTextEntryTarget} from "../shell/text-entry";
import { DpcmPanel } from "./DpcmPanel";
import { SequenceLane } from "../ui/SequenceLane";
import { type PopupMenuEntry } from "../ui/PopupMenu";
import { SliderNumberRow } from "../ui/SliderNumberRow";
import { createIcon, type UiIconName } from "../ui/icons";
import { Change, ChangeGroup, ChangeSequence, UndoableChange } from "../../document/Change";
import { copyInstrument, pasteInstrument, loadSelective, showNotice } from "../../document/instrument-clipboard";
import type { Instrument } from "../../model/instrument";
// MIT. Descriptor-generated instrument controls, retaining the legacy shell DOM.
import { html } from "../shell/html";
import { Config } from "../../model";
import { deviceRegistry, descriptor, type ParamDescriptor } from "../../model/devices";
import { ChangeInstrumentParam, readParam } from "../../document/ChangeInstrumentParam";
import { ChangeInstrumentDevice } from "../../document/ChangeInstrumentDevice";
import type { SongDocument } from "../../document/SongDocument";
import { Slider, type SliderMarker } from "../ui/Slider";
import { Checkbox } from "../ui/Checkbox";
import { defaultModClock } from "../../document/modulators";
import type { Modulator } from "../../model/devices";

type SequenceItem = {id:string;key:number;neutral:number;name:string;keys?:number[]};
const ARPEGGIO_MODES = ["arpeggio","arpeggio_fixed","arpeggio_relative"];
const ARPEGGIO_MODE_LABELS = ["Absolute","Fixed","Relative"];
import { customWidgets } from "./customWidgets";
const {div, span, text, input, button} = html;
type Device = typeof deviceRegistry.devices[number];
interface Row { kind: string; param?: string; control_style?: string; group?: string; count?: number; params?: string[]; label_override?: string | null; css_class: string; visible_when?: {param: string; values: number[]} }
const label = (s: string): HTMLSpanElement => span({}, [text(s)]);
export class DevicePanel {
    public readonly container = div({className: "instrument-settings-grid"});
    private readonly left = div({className: "cb-instrument-column cb-instrument-left"});
    private readonly mixBox = new Box({title:"Mix"});
    private readonly soundBox = new Box({title:"Sound"});
    private readonly right = div({className: "cb-instrument-column cb-instrument-right"});
    private readonly tabs = div({className: "cb-instrument-tabs"});
    private readonly effectRows = new Map<number, HTMLElement>();
    private readonly session = new Map<string, Map<string, unknown>>();
    private readonly instrumentIds = new WeakMap<Instrument, number>();
    private nextInstrumentId = 0;
    private readonly visibilityHistory = new Map<number, string[]>();
    private cache(): Map<string, unknown> {
        let identity=this.instrumentIds.get(this.instrument);
        if(identity===undefined)this.instrumentIds.set(this.instrument,identity=this.nextInstrumentId++);
        const key=`${identity}/${this.instrument.state.device}`;
        let c=this.session.get(key);
        if(!c){
            this.session.set(key,c=new Map());
            const d=deviceRegistry.devices.find(d=>d.key===this.instrument.state.device)!;
            // Import existing values once; subsequent dropdown edits never toggle visibility.
            for(const id of this.effects)if((id==="reverb"||d.params.some(u=>u.param===id)) && (id==="reverb"?this.doc.song.reverb:this.value(id))!==this.neutral(d,id))c.set("enabled:"+id,true);
        }
        return c;
    }
    private rememberVisibility():void {
        const entries:string[]=[];
        this.doc.song.channels.forEach((channel,ci)=>channel.instruments.forEach((instrument,ii)=>{
            const identity=this.instrumentIds.get(instrument);
            if(identity===undefined)return;
            for(const device of deviceRegistry.devices)for(const key of this.session.get(`${identity}/${device.key}`)?.keys()??[])
                if(key.startsWith("enabled:"))entries.push(`${ci}/${ii}/${device.key}:${key}`);
        }));
        this.visibilityHistory.set(history.state?.sequenceNumber??0,entries);
    }
    private restoreVisibility=():void=>{
        const entries=this.visibilityHistory.get(history.state?.sequenceNumber??0);
        if(entries)this.doc.song.channels.forEach((channel,ci)=>channel.instruments.forEach((instrument,ii)=>{
            let identity=this.instrumentIds.get(instrument);
            if(identity===undefined)this.instrumentIds.set(instrument,identity=this.nextInstrumentId++);
            for(const device of deviceRegistry.devices){
                const key=`${identity}/${device.key}`,prefix=`${ci}/${ii}/${device.key}:`;
                let cache=this.session.get(key);
                if(cache)for(const flag of [...cache.keys()])if(flag.startsWith("enabled:"))cache.delete(flag);
                for(const entry of entries)if(entry.startsWith(prefix)){
                    if(!cache)this.session.set(key,cache=new Map());
                    cache.set(entry.slice(prefix.length),true);
                }
            }
        }));
        this.doc.notifier.changed();this.doc.notifier.notifyWatchers();this.render();
    };
    private dpcm?: DpcmPanel;
    private readonly effects = ["transition", "pitch_shift", "detune", "chorus", "effect", "filter", "reverb"];
    private readonly effectList = div({className:"cb-effect-list"});
    private sectionMenu(title: string, entries: () => PopupMenuEntry[]): HTMLButtonElement {
        const dropdown = new InstrumentDropdown({ariaLabel:title+" menu",entries,value:()=>entries().flatMap(e=>e.kind==="item"&&e.checked?[e.id]:[]),accent:true,multi:true,disclosure:true,
            onChange:id=>{const entry=entries().find(e=>e.kind==="item"&&e.id===id);if(entry?.kind==="item")entry.onSelect?.();}});
        return dropdown.el;
    }

    private readonly globalUpdateCount: number;
    private readonly updates: (() => void)[] = [];
    private readonly deviceUpdates = new Map<number, (() => void)[]>();
    private readonly sections = new Map<number, HTMLElement[]>();
    private readonly panels = new Map<number, HTMLElement>();
    private get instrument() { return this.doc.song.channels[this.doc.channel].instruments[this.doc.getCurrentInstrument()]; }
    private value(id: string): number { return Number(readParam(this.instrument, id)); }
    /** Pitch type menu: hidden devices (chip, FM) appear only as the disabled current type. */
    private typeEntries():PopupMenuEntry[]{
        const item=(d:Device):PopupMenuEntry=>({kind:"item",id:d.id,label:d.label,icon:deviceIcon(d.id),disabled:HIDDEN_DEVICES.has(d.id)});
        const shown=deviceRegistry.devices.filter(d=>d.id!=="noise"&&(!HIDDEN_DEVICES.has(d.id)||d.key===this.instrument.state.device));
        const synths=shown.filter(d=>d.id==="chip"||d.id==="fm"),chips=shown.filter(d=>!synths.includes(d));
        return [...(synths.length?[{kind:"heading",label:"Synths"} as PopupMenuEntry,...synths.map(item),{kind:"divider"} as PopupMenuEntry]:[]),{kind:"heading",label:"Hardware chips"},...chips.map(item)];
    }
    private change(id: string, value: number | boolean) { return new ChangeInstrumentParam(this.doc, this.doc.channel, this.doc.getCurrentInstrument(), id, value); }
    constructor(private readonly doc: SongDocument, private readonly openPrompt: (name: string) => void) {
        this.container.append(div({className:"cb-instrument-bar"}, [label("Instrument:"), this.tabs]), div({className:"cb-instrument-columns"}, [this.left, this.right]));
        this.left.append(div({className:"cb-panel-heading"},[text("Instrument Settings")]));
        const typeDropdown = new InstrumentDropdown({
            ariaLabel:"Instrument type", accent:true,
            entries:()=>this.doc.song.getChannelIsDrum(this.doc.channel)
                ? [0,1].filter(value=>value===1||!HIDE_BASIC_NOISE||this.value("noise_type")===0).map(value=>({kind:"item",id:"noise-"+value,label:value?"2A03 noise":"Basic noise",icon:value?"noise-2a03":"noise",disabled:value===0&&HIDE_BASIC_NOISE}))
                : this.typeEntries(),
            value:()=>this.doc.song.getChannelIsDrum(this.doc.channel)?"noise-"+this.value("noise_type"):deviceRegistry.devices.find(d=>d.key===this.instrument.state.device)!.id,
            onChange:id=>{
                this.rememberVisibility();
                if(id.startsWith("noise-")){
                    const change=new ChangeSequence();
                    change.append(this.change("noise_type",Number(id.slice(6))));
                    const noise=deviceRegistry.devices.find(d=>d.key===this.instrument.state.device)!;
                    for(const effect of this.effects)if(effect in this.instrument.state.params)change.append(this.change(effect,this.neutral(noise,effect)));
                    this.doc.record(change);
                }else this.doc.record(new ChangeInstrumentDevice(this.doc,this.doc.channel,this.doc.getCurrentInstrument(),deviceRegistry.devices.find(d=>d.id===id)!.key));
                // Reverb belongs to the song; changing an instrument does not change it.
                for(const effect of this.effects)if(effect!=="reverb")this.cache().delete("enabled:"+effect);
                requestAnimationFrame(()=>this.rememberVisibility());this.doc.notifier.notifyWatchers();
            },
        });
        typeDropdown.el.classList.add("cb-type-picker");
        this.left.append(this.mixBox.el, this.soundBox.el);
        this.soundBox.content.append(panelRow(div({className:"selectRow"},[label("Type:"),typeDropdown.el])));
        this.updates.push(()=>typeDropdown.render());
        const mixer = (field: "volume" | "pan", sign = 1) => {
            let target: Instrument | undefined, oldValue = 0, change: Change | undefined;
            return {
                onInput: (value: number) => {
                    if (!target) { target = this.instrument; oldValue = target[field]; }
                    change = new class extends Change {
                        constructor() { super(); if (oldValue !== value * sign) this._didSomething(); }
                    }();
                    target[field] = value * sign;
                    this.doc.setProspectiveChange(change);
                    this.doc.notifier.changed();
                    this.doc.notifier.notifyWatchers();
                },
                onCommit: (_value: number) => {
                    if (change) this.doc.record(change);
                    target = undefined; change = undefined;
                    this.render();
                },
            };
        };
        const volume = new SliderNumberRow({accent:true,label:"Volume:",min:-25,max:25,value:0,centerTick:true,...mixer("volume")});
        const pan = new SliderNumberRow({accent:true,label:"Pan:",min:0,max:Config.panMax,value:Config.panCenter,centerTick:true,...mixer("pan")});
        this.mixBox.content.append(volume.el,pan.el);
        this.updates.push(()=>{volume.setValue(this.instrument.volume);pan.setValue(this.instrument.pan);});
        const effectEntries=():PopupMenuEntry[]=>{
            const d=deviceRegistry.devices.find(d=>d.key===this.instrument.state.device)!;
            return ([["Tone",["filter"]],["Pitch",["transition","pitch_shift","detune","effect"]],["Space",["chorus","reverb"]]] as [string,string[]][]).flatMap(([group,ids],index)=>[...(index?[{kind:"divider"} as PopupMenuEntry]:[]),{kind:"heading",label:group} as PopupMenuEntry,...ids.filter(id=>this.hosts(d,id)).map((id):PopupMenuEntry=>({kind:"item",id,label:id==="reverb"?"Reverb":descriptor(id).name}))]);
        };
        const effectsDropdown=new InstrumentDropdown({ariaLabel:"Effects menu",entries:effectEntries,accent:true,multi:true,disclosure:true,
            value:()=>{const d=deviceRegistry.devices.find(d=>d.key===this.instrument.state.device)!;return this.effects.filter(id=>this.hosts(d,id)&&this.effectEnabled(d,id));},
            onChange:id=>{
                const d=deviceRegistry.devices.find(d=>d.key===this.instrument.state.device)!,neutral=this.neutral(d,id);
                this.rememberVisibility();
                const cache=this.cache(),enabled=this.effectEnabled(d,id),wasExplicit=cache.has("enabled:"+id);
                if(enabled)cache.set(id,(id==="reverb"?this.doc.song.reverb:this.value(id)));
                if(id==="reverb"){
                    const change=new ChangeGroup();
                    change.append(new SessionToggle(this.doc,cache,"enabled:"+id,wasExplicit,!enabled));
                    change.append(new ChangeReverb(this.doc,this.doc.song.reverb,enabled?0:Number(cache.get(id)??1)));
                    this.doc.record(change);
                    requestAnimationFrame(()=>this.rememberVisibility());this.doc.notifier.changed();this.render();return;
                }
                const change=new ChangeSequence();
                change.append(new SessionToggle(this.doc,cache,"enabled:"+id,wasExplicit,!enabled));
                const value=Number(enabled?neutral:cache.get(id)??this.effective(d,id).default);
                change.append(this.change(id,value));
                this.doc.record(change);requestAnimationFrame(()=>this.rememberVisibility());this.doc.notifier.changed();this.render();
            },
        });
        this.right.append(div({className:"cb-panel-header"},[span({},[text("Effects")]),effectsDropdown.el]));
        this.right.append(this.effectList);
        let reverbChange: ChangeReverb | undefined, reverbStart=0;
        const reverb=new SliderRow({accent:true,label:"Reverb:",min:0,max:Config.reverbRange-1,value:0,
            onInput:value=>{if(!reverbChange)reverbStart=this.doc.song.reverb;reverbChange=new ChangeReverb(this.doc,reverbStart,value);this.doc.setProspectiveChange(reverbChange);},
            onCommit:()=>{if(reverbChange)this.doc.record(reverbChange);reverbChange=undefined;}});
        const reverbItem=new EffectItem({title:"Reverb",controls:[reverb.el]});reverbItem.el.dataset.effect="reverb";
        this.updates.push(()=>{reverb.setValue(this.doc.song.reverb);reverbItem.el.hidden=!this.cache().has("enabled:reverb");});
        this.globalUpdateCount=this.updates.length;
        for (const d of deviceRegistry.devices) {
            const panel=div({className:"cb-device-controls"});
            const effectPanel=div({className:"cb-effect-controls"});
            this.panels.set(d.key,panel);this.effectRows.set(d.key,effectPanel);this.soundBox.content.append(panel);this.effectList.append(effectPanel);
            const start=this.updates.length;
            const sweepRows=div({className:"cb-wave-extra"});
            const advanced=html.element("details",{className:"instrument-advanced"},[html.element("summary",{},[text("Advanced")])]);
            const groups=(d.rows as Row[]).filter(r=>r.kind==="group"&&r.group!=="feedback");
            for(const row of d.rows){
                if(row.kind==="indexed"){this.indexed(d,row,panel);continue;}
                if(row.kind==="group"){continue;}
                if(row.kind!=="param"||!row.param||row.param==="volume"||row.param==="noise_type")continue;
                const sweep=d.id==="2a03_pulse"&&row.param.startsWith("sweep_");
                if(d.id==="fm"&&row.param==="feedback_type"){panel.append(this.param(d,"feedback_type","Feedback","selectRow",openPrompt),this.param(d,"feedback_amplitude","Level","selectRow",openPrompt),this.param(d,"feedback_envelope","Envelope","selectRow",openPrompt));continue;}
                const control=sweep?this.sweepRow(d,row.param):this.param(d,row.param,row.label_override,row.css_class,openPrompt);
                if(this.effects.includes(row.param)){
                    const item=new EffectItem({title:descriptor(row.param).name,controls:[control]});
                    item.el.dataset.effect=row.param;effectPanel.append(item.el);const id=row.param;
                    this.updates.push(()=>{item.el.hidden=!this.effectEnabled(d,id)||!this.hosts(d,id);});
                }else if(sweep)sweepRows.append(control);else if(this.effective(d,row.param).advanced)advanced.append(control);else panel.append(control);
            }
            if(d.id==="2a03_pulse"){
                const wave=panel.querySelector<HTMLElement>('.selectRow')!;
                const arrow=new DisclosureButton({ariaLabel:"Wave options",content:sweepRows});
                wave.insertBefore(arrow.el,wave.children[1]);wave.after(sweepRows);
                this.updates.push(()=>arrow.setAvailable(this.value("pulse_waveform")===0));
            }
            for(const id of this.effects){const control=effectPanel.querySelector<HTMLElement>(`[data-effect="${id}"]`);if(control)effectPanel.append(control);}
            if(advanced.children.length>1){panel.append(advanced);this.updates.push(()=>{advanced.hidden=!Array.from(advanced.children).slice(1).some(c=>(c as HTMLElement).style.display!=="none");});}
            if(groups.length){
                const lanes=div({className:"cb-sequences"});
                const items: SequenceItem[]=[];
                const section=new SectionBox({title:"Sequences",glyph:"\u25bc",buttonLabel:"Sequences menu",cornerButton:this.sectionMenu("Sequences",()=>items.filter(t=>this.laneApplies(t.id)).map(t=>({kind:"item",id:t.id,label:t.name,checked:this.mods().some(m=>(t.keys??[t.key]).includes(m.target)),onSelect:()=>{
                    // Arpeggio: one menu item for all three FT modes; it removes whichever are present and restores the last-used mode.
                    if(t.keys){const keys=t.keys,present=this.mods().filter(m=>keys.includes(m.target));
                        if(present.length){this.cache().set("seq:arpeggio",structuredClone(present));this.doc.record(this.changeMods(this.mods().filter(m=>!keys.includes(m.target))));}
                        else this.doc.record(this.changeMods([...this.mods(),...((this.cache().get("seq:arpeggio") as Modulator[]|undefined)??[{target:t.key,clock:defaultModClock(),values:[t.neutral],loop:0}])]));
                        return;}
                    const old=this.mods().find(m=>m.target===t.key);let list=this.mods().filter(m=>m.target!==t.key);
                    if(old)this.cache().set("seq:"+t.key,structuredClone(old));else list=[...list,(this.cache().get("seq:"+t.key) as Modulator|undefined)??{target:t.key,clock:defaultModClock(),values:[t.id==="volume4"&&this.instrument.state.device===4&&this.value("pulse_waveform")===1?1:t.neutral],loop:0}];
                    this.doc.record(this.changeMods(list));
                }})))});section.content.append(lanes);
                this.left.append(section.el);
                const sections=this.sections.get(d.key)??[];sections.push(section.el);this.sections.set(d.key,sections);
                for(const row of groups)this.sequence(d,row,lanes,items);
                this.updates.push(()=>{section.setEmpty(!Array.from(lanes.children).some(lane=>!(lane as HTMLElement).hidden));section.el.hidden=(d.id==="noise"&&this.value("noise_type")!==1)||(d.id==="2a03_pulse"&&this.value("pulse_waveform")===2);});
            }
            if(d.id==="2a03_pulse"){const editor=this.dpcm=new DpcmPanel(this.doc,()=>openPrompt("samples"));panel.append(editor.el);this.left.append(editor.sampleBox.el);const sections=this.sections.get(d.key)??[];sections.push(editor.sampleBox.el);this.sections.set(d.key,sections);this.updates.push(()=>{editor.el.hidden=this.value("pulse_waveform")!==2;editor.sampleBox.el.hidden=this.instrument.state.device!==d.key||editor.el.hidden;if(!editor.el.hidden)editor.render();advanced.hidden=advanced.hidden||!editor.el.hidden;});}
            this.deviceUpdates.set(d.key,this.updates.slice(start));
        }
        this.effectList.append(reverbItem.el);
        const envelopes = new SectionBox({title:"Envelopes",glyph:"+",buttonLabel:"Add envelope"});
        envelopes.el.classList.add("cb-envelopes-section");
        envelopes.el.hidden = !ENVELOPES_ENABLED;
        this.right.append(envelopes.el);
        const footer=div({className:"cb-instrument-footer"});
        for(const [name,action] of [["Copy",()=>this.copyInstrument()],["Paste",()=>this.pasteInstrument()]] as const){const b=button({variant:"footer",type:"button",className:"cb-ui-focus"},[createIcon(name.toLowerCase() as UiIconName),text(name)]);b.addEventListener("click",action);footer.append(b);}
        for(const [name,icon,prompt] of [["Export","export","exportInstrument"],["Import","import","importInstrument"]] as const){const b=button({variant:"footer",type:"button",className:"cb-ui-focus"},[createIcon(icon),text(name)]);b.addEventListener("click",()=>openPrompt(prompt));footer.append(b);}
        this.container.append(footer);
        this.tabs.addEventListener("keydown",e=>{
            if(e.ctrlKey||e.metaKey||e.altKey)return;
            const count=this.doc.song.channels[this.doc.channel].instruments.length,current=this.doc.getCurrentInstrument();
            let index:number;
            if(e.shiftKey&&/^Digit[0-9]$/.test(e.code))index=(Number(e.code.slice(-1))||10)-1;
            else if(e.key==="ArrowRight")index=(current+1)%count;
            else if(e.key==="ArrowLeft")index=(current+count-1)%count;
            else return;
            e.preventDefault();if(index>=count)return;
            // Shift+digit with piano roll notes selected (per-note mode) also gives them the instrument, as from the editor.
            const noteSel=e.shiftKey&&this.doc.song.instrumentMode===4?activeNoteSelection(this.doc):null;
            if(noteSel){const group=new ChangeGroup();group.append(new ChangeSelectInstrument(this.doc,index));group.append(new ChangeSetNotesInstrument(this.doc,noteSel));this.doc.record(group);}
            else this.doc.record(new ChangeSelectInstrument(this.doc,index));
            requestAnimationFrame(()=>this.tabs.querySelector<HTMLButtonElement>(`[aria-label="Instrument ${index+1}"]`)?.focus());
        });
        // Keys stay inside the panel only while typing, or when one of its controls already used them (tab arrows, slider arrows).
        // Everything else reaches the editor, so Z undoes right after dragging a slider here.
        this.container.addEventListener("keydown",e=>{if(e.defaultPrevented||isTextEntryTarget(e.target))e.stopPropagation();});
        document.addEventListener("keydown",this.clipboardKey,true);window.addEventListener("popstate",this.restoreVisibility);
    }
    private neutral(d:Device,id:string):number{return id==="reverb"?0:id==="chorus"?0:id==="filter"||id==="transition"||id==="effect"?0:Number(this.effective(d,id).default);}
    private effectEnabled(d:Device,id:string):boolean{return this.cache().has("enabled:"+id);}
    /** Whether the current instrument can use the effect; the descriptor's enabled_when excludes DPCM from the pitch effects. */
    private hosts(d:Device,id:string):boolean{
        if(id==="reverb")return true;
        if(!d.params.some(u=>u.param===id))return false;
        const cond=deviceRegistry.effects.find(e=>e.id===id)?.enabled_when;
        return !cond||!d.params.some(u=>u.param===cond.param)||cond.values.includes(this.value(cond.param));
    }
    private mods():Modulator[]{return (readParam(this.instrument,"modulators") as Modulator[])??[];}
    private changeMods(list:Modulator[],gesture?:object):ChangeInstrumentParam{return new ChangeInstrumentParam(this.doc,this.doc.channel,this.doc.getCurrentInstrument(),"modulators",list,gesture);}
    private clipboardKey=(e:KeyboardEvent):void=>{if(!e.shiftKey||e.ctrlKey||e.metaKey||this.doc.prompt||(e.target as HTMLElement).closest("input,textarea,select,[role=menu]"))return;if(e.code==="KeyC"||e.code==="KeyV"){e.preventDefault();e.stopImmediatePropagation();if(e.code==="KeyC")this.copyInstrument();else this.pasteInstrument();}};
    public copyInstrument():void{copyInstrument(this.doc);}
    /** Silent when the clipboard is empty or for the other channel kind; lists dropped fields when the clipboard came from another mod. */
    public pasteInstrument(selective=false):void{
        const result=pasteInstrument(this.doc,undefined,selective?loadSelective():undefined);
        if(!result.error&&result.losses.length)showNotice(this.doc,"Instrument Imported",result.losses);
    }
    private sweepRow(d:Device,id:string):HTMLElement {
        const p=this.effective(d,id);
        const name=({sweep_enable:"Sweep",sweep_period:"Period",sweep_shift:"Shift",sweep_negate:"Negate",sweep_channel:"Negate as"} as Record<string,string>)[id];
        let row:HTMLElement;
        if(p.kind==="bool"){
            const control=new CheckboxRow({label:name+":",checked:false,onChange:value=>this.doc.record(this.change(id,value))});
            this.updates.push(()=>control.setChecked(!!readParam(this.instrument,id)));row=control.el;
        }else if(p.kind==="enum"){
            const control=new SelectRow({label:name+":",menuAccent:true,value:String(this.value(id)),options:p.labels.map((label,index)=>({label,value:String(index)})),menuEntries:p.labels.map((label,index)=>({kind:"item",id:String(index),label})),onChange:value=>this.doc.record(this.change(id,Number(value)))});
            this.updates.push(()=>control.setValue(String(this.value(id))));row=control.el;
        }else{
            let gesture:object={},change:ChangeInstrumentParam|undefined;
            const control=new SliderNumberRow({accent:true,label:name+":",min:p.min,max:p.max,value:this.value(id),
                onInput:value=>{change=new ChangeInstrumentParam(this.doc,this.doc.channel,this.doc.getCurrentInstrument(),id,value,gesture);this.doc.setProspectiveChange(change);},
                onCommit:()=>{if(change)this.doc.record(change);change=undefined;gesture={};},
            });
            this.updates.push(()=>control.setValue(this.value(id)));row=control.el;
        }
        row.dataset.paramRow=id;return panelRow(row);
    }
    private param(d: Device, id: string, override: string | null | undefined, css: string, openPrompt: (name: string) => void): HTMLElement {
        const p = this.effective(d, id);
        // Detune (JummBox-style): cents with a typed box and a notch at 0, which is no detune at all.
        if(id==="detune"){
            let gesture:object|undefined,pending:ChangeInstrumentParam|undefined;
            const row=new SliderNumberRow({accent:true,label:(override??p.name)+":",min:p.min,max:p.max,value:this.value(id),centerTick:true,onLabelClick:()=>openPrompt("detune"),
                onInput:value=>{gesture??={};pending=new ChangeInstrumentParam(this.doc,this.doc.channel,this.doc.getCurrentInstrument(),id,value,gesture);this.doc.setProspectiveChange(pending);},
                onCommit:()=>{if(pending)this.doc.record(pending);pending=undefined;gesture=undefined;}});
            row.el.dataset.paramRow=id;
            this.updates.push(()=>{if(!gesture)row.setValue(this.value(id));row.slider.el.title=`${this.value(id)} cent(s)`;});
            const use=d.params.find(u=>u.param===id)!,cond=use.visible_when??p.visible_when;
            const wrapped=panelRow(row.el);this.updates.push(()=>{wrapped.style.display=!cond||cond.values.includes(this.value(cond.param))?"":"none";});
            return wrapped;
        }
        if(id==="feedback_amplitude"){
            const p=this.effective(d,id);let gesture:object|undefined,pending:ChangeInstrumentParam|undefined;
            const row=new SliderNumberRow({accent:true,label:(override??p.name)+":",min:p.min,max:p.max,value:this.value(id),onInput:value=>{gesture??={};pending=new ChangeInstrumentParam(this.doc,this.doc.channel,this.doc.getCurrentInstrument(),id,value,gesture);this.doc.setProspectiveChange(pending);},onCommit:()=>{if(pending)this.doc.record(pending);pending=undefined;gesture=undefined;}});
            this.updates.push(()=>row.setValue(this.value(id)));return row.el;
        }
        const row = panelRow(div({className: css}));
        const name = override ?? p.name;
        const caption = label(name + (p.kind === "bool" ? ":" : ": "));
        const tip = ({chorus: "chorus", pitch_shift: "pitchShift", detune: "detune"} as Record<string, string>)[id];
        if (tip) {
            caption.classList.add("tip");
            caption.setAttribute("role", "button");
            caption.tabIndex = 0;
            caption.addEventListener("click", () => openPrompt(tip));
            caption.addEventListener("keydown", event => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openPrompt(tip); }
            });
        }
        row.append(caption);
        if (p.widget.startsWith("custom:")) {
            const factory = customWidgets[p.widget.slice(7)];
            if (!factory) throw new Error(`Unregistered widget ${p.widget}`);
            row.append(factory(p, this.doc));
        } else if (p.kind === "enum") {
            const order = p.labels.map((_, i) => i);
            if (id === "chorus") order.unshift(order.pop()!);
            const menu = this.dropdown(id, order.map(i => p.labels[i]), () => order.indexOf(this.value(id)), index => {
                if(this.effects.includes(id))this.rememberVisibility();
                this.doc.record(this.change(id, order[index]));
                if(this.effects.includes(id))requestAnimationFrame(()=>this.rememberVisibility());
            });
            row.append(div({className: "selectContainer"}, [menu.el]));
        } else if (p.kind === "bool") {
            row.classList.add("cb-checkbox-row");
            const box = new Checkbox({ariaLabel:name}).el; row.append(box);
            box.addEventListener("change", () => this.doc.record(this.change(id, box.checked)));
            this.updates.push(() => { box.checked = !!readParam(this.instrument, id); });
        } else {
            const slider = this.parameterSlider(d, id, name);
            row.append(slider.el); this.updates.push(() => slider.setValue(this.value(id)));
            // BeepBox's hover text, and its octave and fifth marks on pitch shift.
            if (id === "pitch_shift") this.updates.push(() => {
                slider.el.title = `${this.value(id) - Number(p.default)} semitone(s)`;
                slider.setMarkers(pitchShiftMarkers(this.doc.showFifth));
            });
        }
        const use = d.params.find(u => u.param === id)!;
        const cond = use.visible_when ?? p.visible_when;
        this.updates.push(() => { row.style.display = !cond || cond.values.includes(this.value(cond.param)) ? "" : "none"; });
        return row;
    }
    private dropdown(id: string, labels: readonly string[], value: () => number, onChange: (index: number) => void, title = id, controlWidth?: string): InstrumentDropdown {
        const entries=():PopupMenuEntry[]=>{
            const result:PopupMenuEntry[]=[];
            const groups:Record<string,Record<number,string>>={filter:{1:"Sustain",4:"Decay"},effect:{1:"Vibrato",4:"Tremolo"},chorus:{6:"Intervals"},feedback_type:{0:"Itself",9:"Between operators"}};
            const headings=id.endsWith("envelope")?{3:"Flare",6:"Pluck",9:"Swell",12:"Tremolo"}:groups[id]??{};
            labels.forEach((label,index)=>{
                if(headings[index]){if(index)result.push({kind:"divider"});result.push({kind:"heading",label:headings[index]});}
                if(id==="chorus"&&index===9)result.push({kind:"divider"});
                result.push({kind:"item",id:String(index),label});
            });return result;
        };
        const dropdown=new InstrumentDropdown({entries,value:()=>String(value()),onChange:index=>{onChange(Number(index));this.doc.notifier.notifyWatchers();},ariaLabel:title,accent:true,controlWidth});
        dropdown.el.dataset.param=id;
        this.updates.push(()=>dropdown.render());
        return dropdown;
    }

    private effective(d: Device, id: string): ParamDescriptor {
        const p = descriptor(id), u = d.params.find(u => u.param === id)!;
        return {...p, kind: p.kind === "int" && (u.labels ?? p.labels).length ? "enum" : p.kind, min: u.min ?? p.min, max: u.max ?? p.max, labels: u.labels ?? p.labels, default: u.default ?? p.default};
    }
    private indexed(d: Device, row: Row, target: HTMLElement): void {
        const group = div({className: "cb-fm-operators"}); target.append(group);
        group.append(div({className: "operatorRow cb-fm-headings"}, [div({}, []), div({}, [text("Freq:")]), div({}, [text("Volume:")]), div({}, [text("Envelope:")])]));
        for (let i = 0; i < (row.count ?? 0); i++) this.operator(d, `operators.${i}.`, i, row.css_class, group);
    }
    private parameterSlider(d: Device, id: string, label: string): Slider {
        const p = this.effective(d, id);
        let gesture: object | undefined, pending: ChangeInstrumentParam | undefined;
        return new Slider({accent:true,min:p.min,max:p.max,value:Number(p.default),ariaLabel:label,
            onInput:value=>{if(!gesture&&this.effects.includes(id))this.rememberVisibility();gesture??={};pending=this.change(id,value);pending.gestureId=gesture;this.doc.setProspectiveChange(pending);},
            onCommit:()=>{if(pending)this.doc.record(pending);pending=undefined;gesture=undefined;if(this.effects.includes(id))requestAnimationFrame(()=>this.rememberVisibility());}});
    }
    private operator(d: Device, prefix: string, index: number, css: string, target: HTMLElement): void {
        const frequency = this.dropdown(prefix+"frequency", this.effective(d, prefix+"frequency").labels,()=>this.value(prefix+"frequency"),value=>this.doc.record(this.change(prefix+"frequency",value)),"Frequency","var(--fm-frequency-width)");
        const slider = this.parameterSlider(d, prefix+"amplitude", "Volume");
        const envelope = this.dropdown(prefix+"envelope", this.effective(d, prefix+"envelope").labels,()=>this.value(prefix+"envelope"),value=>this.doc.record(this.change(prefix+"envelope",value)),"Envelope","var(--fm-envelope-width)");
        const envHolder = div({className:"selectContainer cb-fm-envelope"},[envelope.el]);
        const element = panelRow(div({className:css},[div({className:"cb-fm-index"},[text((index+1)+".")]),div({className:"selectContainer cb-fm-frequency"},[frequency.el]),slider.el,envHolder]));
        target.append(element);
        this.updates.push(()=>{
            slider.setValue(this.value(prefix+"amplitude"));envHolder.classList.toggle("cb-fm-muted",this.value(prefix+"amplitude")===0);
            const carrier=index<Config.operatorCarrierCounts[this.value("algorithm")];element.classList.toggle("cb-fm-carrier",carrier);
            const name=(carrier?"Voice ":"Modulator ")+(index+1);
            frequency.el.title=name+" Frequency";slider.el.setAttribute("aria-label",name+(carrier?" Volume":" Amplitude"));envelope.el.title=name+" Envelope";
        });
    }
    /** The saw (pulse_waveform 1) has no duty; only the saw has the volume high bit. */
    private laneApplies(id:string):boolean{return id==="duty"?this.value("pulse_waveform")!==1:id!=="saw_volume_high"||this.value("pulse_waveform")===1;}
    private sequence(d:Device,row:Row,target:HTMLElement,items:SequenceItem[]):void{
        const id=({duty_seq:"duty",volume_seq:"volume4",pitch_seq:"pitch_coarse",hi_pitch_seq:"pitch_fine",arp_seq:"arpeggio",period_pitch_seq:"period_pitch",period_hi_pitch_seq:"period_hi_pitch",arp_fixed_seq:"arpeggio_fixed",arp_relative_seq:"arpeggio_relative",noise_mode_seq:"noise_mode",saw_high_seq:"saw_volume_high"} as Record<string,string>)[row.group!];
        const spec=deviceRegistry.mod_targets.find(t=>t.id===id)!;
        const duty=id==="duty"?this.effective(d,"wave"):null;
        const neutral=id==="duty"&&d.id==="vrc6"?0:spec.neutral;
        // The hardware devices have FT's three arpeggio modes. Songs keep them as three targets (old songs unchanged);
        // the panel shows each present one as an "Arpeggio" lane with a mode dropdown, and one menu item for all three.
        const arpModes=d.id!=="noise"&&ARPEGGIO_MODES.includes(id)?ARPEGGIO_MODES.map(m=>deviceRegistry.mod_targets.find(t=>t.id===m)!):null;
        const title=arpModes?"Arpeggio":spec.name;
        if(!arpModes)items.push({id,key:spec.key,neutral,name:title});
        else if(id==="arpeggio")items.push({id,key:spec.key,neutral,name:title,keys:arpModes.map(t=>t.key)});
        const modes=arpModes?{labels:ARPEGGIO_MODE_LABELS,value:()=>ARPEGGIO_MODES.indexOf(id),
            disabled:(i:number)=>this.mods().some(m=>m.target===arpModes[i].key),
            // Switching mode keeps the steps, loop and release (as FamiTracker does), clamped to the new mode's range.
            onChange:(i:number)=>{const from=this.mods().find(m=>m.target===spec.key),to=arpModes[i];if(!from||to.key===spec.key||this.mods().some(m=>m.target===to.key))return;
                this.doc.record(this.changeMods([...this.mods().filter(m=>m!==from),{...from,target:to.key,values:from.values.map(v=>Math.max(to.min,Math.min(to.max,v)))}]));}}:undefined;
        let gesture:object|undefined;let pending:ChangeInstrumentParam|undefined;
        const lane=new SequenceLane({title,modes,min:spec.min,max:duty?.max??spec.max,isDuty:id==="duty",levelLabels:duty?.labels,data:{values:[neutral]},
            onInput:data=>{gesture??={};const old=this.mods().find(m=>m.target===spec.key);const m={...old,target:spec.key,clock:old?.clock??defaultModClock(),...data};delete m.loop;delete m.release;if(data.loop!==undefined)m.loop=data.loop;if(data.release!==undefined)m.release=data.release;
                pending=this.changeMods([...this.mods().filter(m=>m.target!==spec.key),m],gesture);this.doc.setProspectiveChange(pending);},
            onCommit:()=>{if(pending)this.doc.record(pending);pending=undefined;gesture=undefined;}});
        lane.el.dataset.target=id;target.append(lane.el);
        this.updates.push(()=>{const m=this.mods().find(m=>m.target===spec.key);lane.el.hidden=!m||!this.laneApplies(id);
            // The saw has no duty: its FT volume level selects the accumulator rate (2 x level).
            // The 2A03 triangle has no volume levels: any value above 0 plays at full volume.
            if(id==="volume4"&&d.id==="vrc6")lane.setTitle(this.value("pulse_waveform")===1?"Volume (rate)":spec.name);
            // Its sequence is therefore 0 (silent) or 1 (on); older values above 1 show and play as 1.
            const onOff=id==="volume4"&&d.id==="2a03_pulse"&&this.value("pulse_waveform")===1;
            if(id==="volume4"&&d.id==="2a03_pulse"){lane.setTitle(onOff?"Volume (on/off)":spec.name);lane.setRange(spec.min,onOff?1:spec.max);}
            if(m&&!gesture)lane.setData(onOff?{...m,values:m.values.map(v=>v>0?1:0)}:m);lane.renderMode();});
    }

    public render(): void {
        const i = this.instrument, d = deviceRegistry.devices.find(d => d.key === i.state.device)!;
        for (const [key, panel] of this.panels) panel.style.display = key === d.key ? "" : "none";
        for(const [key,panel] of this.effectRows)panel.hidden=key!==d.key;
        for(const [key,sections] of this.sections)for(const section of sections)section.hidden=key!==d.key;
        const song=this.doc.song,c=song.channels[this.doc.channel],pattern=this.doc.getCurrentPattern();
        this.tabs.parentElement!.hidden=song.instrumentMode===0;this.tabs.closest(".instrument-settings-grid")?.classList.toggle("cb-no-instrument-bar",song.instrumentMode===0);
        this.tabs.replaceChildren(...c.instruments.map((_,index)=>{const b=button({variant:"instrument-tab",type:"button",className:[c.instruments.length>1&&index===this.doc.getCurrentInstrument()?"selected":"",song.layeredInstruments&&song.patternInstruments&&!(pattern?.instruments ?? this.doc.recentPatternInstruments[this.doc.channel] ?? [0]).includes(index)?"deactivated":"",(song.instrumentMode===2&&(pattern?.instruments ?? this.doc.recentPatternInstruments[this.doc.channel] ?? [0]).includes(index)||song.instrumentMode===4&&pattern?.notes.some(n=>(n.instrument ?? 0)===index))?"used":""].join(" "), "aria-label":"Instrument "+(index+1)},[text(String(index+1))]);b.addEventListener("click",()=>this.doc.record(new ChangeSelectInstrument(this.doc,index)));return b;}));
        for(const [remove,label,glyph] of [[true,"Remove instrument","×"],[false,"Add instrument","+"]] as const) {
            const b=button({variant:"instrument-action",type:"button",className:"cb-instrument-action","aria-label":label},[text(glyph)]);b.disabled=remove?c.instruments.length===1:c.instruments.length>=song.getMaxInstrumentsPerChannel();b.addEventListener("click",()=>this.doc.record(new ChangeChannelInstrument(this.doc,remove)));if(!b.disabled)this.tabs.append(b);
        }
        for(const update of this.updates.slice(0,this.globalUpdateCount))update();
        for (const update of this.deviceUpdates.get(d.key)!) update();
    }
    public dispose(): void { this.dpcm?.dispose(); window.removeEventListener("popstate",this.restoreVisibility); document.removeEventListener("keydown",this.clipboardKey,true); }
}

/** BeepBox marks the octaves, and the fifths when "Highlight Fifth Notes" is on. */
function pitchShiftMarkers(fifths:boolean):SliderMarker[]{
    return [...[0,.5,1].map(ratio=>({ratio,kind:"octave"} as const)),...(fifths?[7/24,19/24].map(ratio=>({ratio,kind:"fifth"} as const)):[])];
}

class SessionToggle extends UndoableChange {
 constructor(private readonly doc:SongDocument,private readonly cache:Map<string,unknown>,private readonly key:string,private readonly before:boolean,private readonly after:boolean){super(false);this._doForwards();if(before!==after)this._didSomething();}
 private apply(value:boolean):void{if(value)this.cache.set(this.key,true);else this.cache.delete(this.key);this.doc.notifier.changed();}
 protected _doForwards():void{this.apply(this.after);}
 protected _doBackwards():void{this.apply(this.before);}
}
function deviceIcon(id:string):UiIconName { return id==="fm"?"fm":id==="noise"?"noise":id==="vrc6"?"vrc6":id==="2a03_pulse"?"2a03":"chip"; }
