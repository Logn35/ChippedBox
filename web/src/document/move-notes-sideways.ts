import { Config, Song, Pattern, type Note } from "../model";
import type { TrackSelection } from "../components/editors/TrackEditor";

/** Clip a shifted note, interpolating boundary pins and normalizing its initial pitch. */
export function fragment(note: Note, shiftedStart: number, start: number, end: number): Note {
    const offset = start-shiftedStart, length=end-start;
    const sample = (time:number) => {
        const right=note.pins.findIndex(p=>p.time>=time);
        const b=note.pins[right<0 ? note.pins.length-1 : right], a=note.pins[Math.max(0,right-1)];
        const ratio=b.time===a.time ? 0 : (time-a.time)/(b.time-a.time);
        return {time:time-offset,interval:Math.round(a.interval+(b.interval-a.interval)*ratio),volume:Math.round(a.volume+(b.volume-a.volume)*ratio)};
    };
    const pins=[sample(offset),...note.pins.filter(p=>p.time>offset&&p.time<offset+length).map(p=>({...p,time:p.time-offset})),sample(offset+length)];
    const pitch=pins[0].interval;
    return {...note,start,end,pitches:note.pitches.map(p=>p+pitch),pins:pins.map(p=>({...p,interval:p.interval-pitch})),continuesLastPattern:start===0&&(shiftedStart<0||!!note.continuesLastPattern)};
}

/** Work on a copy: allocation limits fail atomically, and untouched bar references stay intact. */
export function moveNotesSideways(source: Song, beats: number, strategy: string, selection?: TrackSelection): string {
    const song=new Song(source.toBase64String()), size=song.beatsPerBar*24;
    const shift=Math.round(Math.max(-song.beatsPerBar,Math.min(song.beatsPerBar,beats))*24);
    if (!shift) return song.toBase64String();
    const range=selection ?? {barStart:0,barEnd:song.barCount-1,channelStart:0,channelEnd:song.getChannelCount()-1};
    // Whole-song overflow retains edge notes by adding leading/trailing bars as needed.
    let leading=0,trailing=0;
    if (!selection && strategy==="overflow") {
        for (const c of source.channels) {
            const first=c.patterns[c.bars[0]-1], last=c.patterns[c.bars[source.barCount-1]-1];
            if (first?.notes.some(n=>n.start+shift<0)) leading=1;
            if (last?.notes.some(n=>n.end+shift>size)) trailing=1;
        }
        if (song.barCount+leading+trailing>Config.barCountMax) throw Error("Moving notes would exceed the song bar limit.");
        for (const c of song.channels) {if(leading)c.bars.unshift(0);if(trailing)c.bars.push(0);}
        song.barCount+=leading+trailing;song.loopStart+=leading;
    }
    for (let ci=range.channelStart;ci<=range.channelEnd;ci++) {
        const old=source.channels[ci], channel=song.channels[ci];
        if (strategy==="wrapAround" && !selection) {
            for (const pattern of channel.patterns) {
                pattern.notes=pattern.notes.flatMap(n=>{
                    const shifted=((n.start+shift)%size+size)%size, result:Note[]=[];
                    for (const base of [shifted-size,shifted]) {
                        const start=Math.max(0,base),end=Math.min(size,base+n.end-n.start);
                        if (end>start) result.push(fragment(n,base,start,end));
                    }
                    return result;
                }).sort((a,b)=>a.start-b.start);
            }
            continue;
        }
        const first=range.barStart+leading,last=range.barEnd+leading+trailing;
        const targets=new Map<number,Pattern>();
        for(let b=first;b<=last;b++) {channel.bars[b]=0;targets.set(b,new Pattern());}
        for(let b=range.barStart;b<=range.barEnd;b++) {
            const pattern=old.patterns[old.bars[b]-1];if(!pattern)continue;
            for(const n of pattern.notes) {
                const start=n.start+shift, end=n.end+shift;
                for(let relative=Math.floor(start/size);relative<Math.ceil(end/size);relative++) {
                    const targetBar=strategy==="wrapAround" ? b+leading : b+leading+relative;
                    const target=targets.get(targetBar);if(!target)continue;
                    const base=start-relative*size,lo=Math.max(0,base),hi=Math.min(size,end-relative*size);
                    if(!target.notes.length)target.instruments=pattern.instruments.slice();
                    if(hi>lo)target.notes.push(fragment(n,base,lo,hi));
                }
            }
        }
        // Reserve patterns used outside the selection. Reuse equal patterns before allocating.
        const reserved=new Set(channel.bars.filter(Boolean));
        for(const [bar,pattern] of targets) {
            pattern.notes.sort((a,b)=>a.start-b.start);if(!pattern.notes.length)continue;
            const signature=JSON.stringify(pattern);
            let index=channel.patterns.findIndex(p=>JSON.stringify(p)===signature);
            if(index<0) {
                index=channel.patterns.findIndex((p,i)=>!reserved.has(i+1)&&!p.notes.length);
                if(index<0)index=channel.patterns.findIndex((_,i)=>!reserved.has(i+1));
                if(index<0)index=channel.patterns.length;
                if(index>=Config.patternsPerChannelMax)throw Error("Moving notes would exceed the channel pattern limit.");
                channel.patterns[index]=pattern;
            }
            channel.bars[bar]=index+1;reserved.add(index+1);
        }
    }
    song.patternsPerChannel=Math.max(song.patternsPerChannel,...song.channels.map(c=>c.patterns.length));
    for(const c of song.channels)while(c.patterns.length<song.patternsPerChannel)c.patterns.push(new Pattern());
    return song.toBase64String();
}
