// MIT. Adapted from BeepBox editor/changes.ts and Selection.ts (John Nesky).
import {Change} from "./Change";
import type {SongDocument} from "./SongDocument";
import {Config, Instrument, Pattern} from "../model";
import { NEW_PITCH_DEVICE, makeNewDrumInstrument } from "./default-device";
export class ChangeInstrumentMode extends Change {
    constructor(doc:SongDocument, mode:0|1|2|3|4) {
        super(); const song=doc.song, old=song.instrumentMode;if(old===mode)return;
        const oldPattern=song.patternInstruments;
        if(old===4)for(const c of song.channels)for(const p of c.patterns){p.instruments=[mostUsedInstrument(p)];for(const n of p.notes)delete n.instrument;}
        if(mode===4)for(const c of song.channels)for(const p of c.patterns)for(const n of p.notes)n.instrument=old===0?0:p.instrument;
        song.instrumentMode=mode;
        for(const c of song.channels) {
            c.instruments.length=Math.min(c.instruments.length,song.getMaxInstrumentsPerChannel());
            for(const p of c.patterns) {
                const source=old!==4&&!oldPattern&&song.patternInstruments?c.instruments.map((_,i)=>i):p.instruments;
                p.instruments=[...new Set(source.filter(i=>i<c.instruments.length))].slice(0,song.layeredInstruments&&song.patternInstruments?4:1);
                if(!p.instruments.length)p.instruments=[0];
            }
        }
        doc.recentPatternInstruments=song.channels.map((_,ci)=>song.getPattern(ci,doc.bar)?.instruments.slice() ?? [0]);
        song.instrumentsPerChannel=Math.max(...song.channels.map(c=>c.instruments.length));doc.notifier.changed();this._didSomething();
    }
}
export class ChangeChannelInstrument extends Change {
    constructor(doc:SongDocument, remove:boolean) {
        super();const song=doc.song,c=song.channels[doc.channel],index=doc.getCurrentInstrument();
        if(remove) {
            if(c.instruments.length<=1)return;c.instruments.splice(index,1);
            for(const p of c.patterns) {for(const n of p.notes)if(n.instrument!==undefined)n.instrument=n.instrument===index?Math.min(index,c.instruments.length-1):n.instrument>index?n.instrument-1:n.instrument;p.instruments=p.instruments.filter(i=>i!==index).map(i=>i>index?i-1:i);if(!p.instruments.length)p.instruments=[0];}
            doc.viewedInstrument[doc.channel]=Math.min(index,c.instruments.length-1);
            doc.recentPatternInstruments[doc.channel]=(doc.recentPatternInstruments[doc.channel] ?? [0]).filter(i=>i!==index).map(i=>i>index?i-1:i);
            if(!doc.recentPatternInstruments[doc.channel].length)doc.recentPatternInstruments[doc.channel]=[0];
        } else {
            if(c.instruments.length>=song.getMaxInstrumentsPerChannel())return;
            const i=new Instrument();if(song.getChannelIsDrum(doc.channel))makeNewDrumInstrument(i);else i.switchDevice(NEW_PITCH_DEVICE);i.muted=c.muted;c.instruments.push(i);new ChangeSelectInstrument(doc,c.instruments.length-1);
        }
        song.instrumentsPerChannel=Math.max(...song.channels.map(c=>c.instruments.length));doc.notifier.changed();this._didSomething();
    }
}
export class ChangeSelectInstrument extends Change {
    constructor(doc:SongDocument,index:number) {
        super();const song=doc.song,previous=doc.getCurrentInstrument();let changed=false;doc.viewedInstrument[doc.channel]=index;doc.noteInstrumentMemory[doc.channel]=index;
        if(song.patternInstruments && (!song.layeredInstruments || previous===index)) {
            const current=doc.getCurrentPattern();let list=current?.instruments.slice() ?? doc.recentPatternInstruments[doc.channel]?.slice() ?? [0];
            if(!song.layeredInstruments)list=[index];
            else {list=list.includes(index)?list.filter(i=>i!==index):[...list,index].slice(-4);if(!list.length)list=[0];}
            doc.recentPatternInstruments[doc.channel]=list.slice();
            const selection=doc.instrumentSelection?.() ?? {barStart:doc.bar,barEnd:doc.bar,channelStart:doc.channel,channelEnd:doc.channel};
            for(let ci=selection.channelStart;ci<=selection.channelEnd;ci++) {
                const c=song.channels[ci],seen=new Map<number,number>();
                for(let bar=selection.barStart;bar<=selection.barEnd;bar++) {
                    let num=c.bars[bar];if(!num)continue;
                    if(seen.has(num)){c.bars[bar]=seen.get(num)!;continue;}
                    const original=num;
                    if((selection.barStart!==selection.barEnd||selection.channelStart!==selection.channelEnd)&&c.bars.some((n,b)=>n===num&&(b<selection.barStart||b>selection.barEnd))) {
                        let free=c.patterns.findIndex((p,i)=>!p.notes.length&&!c.bars.includes(i+1));
                        if(free<0)free=c.patterns.findIndex((_,i)=>!c.bars.includes(i+1));
                        if(free<0&&song.patternsPerChannel<Config.patternsPerChannelMax) {free=song.patternsPerChannel++;for(const channel of song.channels)channel.patterns.push(new Pattern());}
                        if(free>=0){changed=true;const clone=new Pattern();clone.notes=c.patterns[num-1].cloneNotes();clone.instruments=c.patterns[num-1].instruments.slice();c.patterns[free]=clone;c.bars[bar]=num=free+1;}
                    }
                    seen.set(original,num);
                    let next=list.filter(i=>i<c.instruments.length);if(!next.length)next=[0];
                    if(JSON.stringify(c.patterns[num-1].instruments)!==JSON.stringify(next))changed=true;
                    c.patterns[num-1].instruments=next;
                }
            }
        }
        doc.notifier.changed();if(changed)this._didSomething();
    }
}

export function mostUsedInstrument(p:Pattern):number {
    const counts=new Map<number,number>();for(const n of p.notes){const i=n.instrument ?? p.instrument;counts.set(i,(counts.get(i) ?? 0)+1);}
    let result=p.instrument, max=0;for(const [i,count] of counts)if(count>max){max=count;result=i;}return result;
}
export function perNoteExitLosesSound(doc:SongDocument,mode=1):boolean {
    return doc.song.instrumentMode===4&&doc.song.channels.some(c=>c.patterns.some(p=>p.notes.some(n=>mode===3?c.instruments.length>1:n.instrument!==(mode===0?0:mostUsedInstrument(p)))));
}
export class ChangeNoteInstrument extends Change {
    constructor(doc:SongDocument, notes:import("../model").Note[], instrument:number){super();for(const n of notes)if(n.instrument!==instrument){n.instrument=instrument;this._didSomething();}doc.notifier.changed();}
}
// interval: a piano roll note-time selection; only notes overlapping it change (whole notes, never split).
export class ChangeSetNotesInstrument extends Change {
    constructor(doc:SongDocument,interval:{start:number;end:number}|null=null){super();if(doc.song.instrumentMode!==4)return;
        const selection=doc.instrumentSelection?.() ?? {barStart:doc.bar,barEnd:doc.bar,channelStart:doc.channel,channelEnd:doc.channel};
        for(let ci=selection.channelStart;ci<=selection.channelEnd;ci++) {
            const c=doc.song.channels[ci],seen=new Map<number,number>();
            for(let b=selection.barStart;b<=selection.barEnd;b++) {
                let num=c.bars[b];if(!num)continue;
                if(seen.has(num)){c.bars[b]=seen.get(num)!;continue;}
                const original=num;
                const boxed=selection.barStart!==selection.barEnd||selection.channelStart!==selection.channelEnd;
                if(boxed&&c.bars.some((n,bar)=>n===num&&(bar<selection.barStart||bar>selection.barEnd))) {
                    let free=c.patterns.findIndex((_,i)=>!c.bars.includes(i+1));
                    if(free<0&&doc.song.patternsPerChannel<Config.patternsPerChannelMax){free=doc.song.patternsPerChannel++;for(const channel of doc.song.channels)channel.patterns.push(new Pattern());}
                    if(free>=0){const clone=new Pattern();clone.notes=c.patterns[num-1].cloneNotes();clone.instruments=c.patterns[num-1].instruments.slice();c.patterns[free]=clone;c.bars[b]=num=free+1;this._didSomething();}
                }
                seen.set(original,num);
                const change=new ChangeNoteInstrument(doc,c.patterns[num-1].notes.filter(n=>!interval||(n.end>interval.start&&n.start<interval.end)),Math.min(doc.getCurrentInstrument(),c.instruments.length-1));
                if(!change.isNoop())this._didSomething();
            }
        }
        doc.notifier.changed();
    }
}
