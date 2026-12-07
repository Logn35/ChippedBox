import {UndoableChange} from './Change';
import type {SampleEntry, SampleReference} from '../model/samples';
import {validateSamples} from '../model/samples';
/** Future sample consumers expose nullable reference slots to the bank change.
 * The same slots are restored by undo; no descriptor or legacy parameter is invented. */
export interface SampleUser {reference: SampleReference | null}
export interface SampleDocument {song: {samples: SampleEntry[]; channels?: {instruments: import("../model/instrument").Instrument[]}[]}; notifier: {changed(): void}}
class ChangeSampleBank extends UndoableChange {
    constructor(protected doc:SampleDocument, private before:SampleEntry[],private after:SampleEntry[],private slots:SampleUser[]=[],private references:(SampleReference|null)[]=[]) {
        super(false);validateSamples(after);this._didSomething();this._doForwards();
    }
    protected _doForwards():void {this.doc.song.samples=this.after.map(e=>({...e}));for(const slot of this.slots)slot.reference=null;this.doc.notifier.changed();}
    protected _doBackwards():void {this.doc.song.samples=this.before.map(e=>({...e}));this.slots.forEach((s,i)=>s.reference=this.references[i]);this.doc.notifier.changed();}
}
export class ChangeAddSample extends ChangeSampleBank {
    constructor(doc:SampleDocument,entry:SampleEntry){super(doc,doc.song.samples,[...doc.song.samples,entry]);}
}
export class ChangeUpdateSample extends ChangeSampleBank {
    constructor(doc:SampleDocument,id:number,update:Pick<SampleEntry,'url'|'hash'>){if(!doc.song.samples.some(e=>e.id===id))throw Error('Unknown sample');super(doc,doc.song.samples,doc.song.samples.map(e=>e.id===id?{id,...update}:e));}
}
export class ChangeRemoveSample extends ChangeSampleBank {
    constructor(doc:SampleDocument,id:number,users:SampleUser[]=[]){const kitUsers:SampleUser[]=[];
        for(const c of doc.song.channels??[])for(const i of c.instruments)for(const state of [i.state,...i.stash.values()]) {
            const kit=state.params.dpcm_kit as import('../model/dpcm').DpcmKit|undefined;
            kit?.forEach((key,index)=>{if(key)kitUsers.push({get reference(){return kit[index]?.sound??null;},set reference(ref){kit[index]=ref?{...key,sound:ref}:null;}});});
        }
        const slots=[...users,...kitUsers].filter(s=>s.reference?.entry===id);super(doc,doc.song.samples,doc.song.samples.filter(e=>e.id!==id),slots,slots.map(s=>s.reference));}
}
