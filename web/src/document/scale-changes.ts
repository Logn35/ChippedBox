// MIT, John Nesky and contributors. Selection scale changes.
import {Config, type Pattern} from "../model";
import {Change} from "./Change";
import {ChangeIsolateSelectedPatterns} from "./isolate-selection";
import {activeNoteSelection, overlaps, splitNotes} from "./note-selection";
import type {SongDocument} from "./SongDocument";
export function generateScaleMap(oldScaleFlags: ReadonlyArray<boolean>, newScaleValue: number): number[] {
    const newScaleFlags: ReadonlyArray<boolean> = Config.scaleFlags[newScaleValue];
    const oldScale: number[] = [];
    const newScale: number[] = [];
    for (let i: number = 0; i < 12; i++) {
        if (oldScaleFlags[i]) oldScale.push(i);
        if (newScaleFlags[i]) newScale.push(i);
    }
    const largerToSmaller: boolean = oldScale.length > newScale.length;
    const smallerScale: number[] = largerToSmaller ? newScale : oldScale;
    const largerScale: number[] = largerToSmaller ? oldScale : newScale;

    const roles: string[] = ["root", "second", "second", "third", "third", "fourth", "tritone", "fifth", "sixth", "sixth", "seventh", "seventh", "root"];
    let bestScore: number = Number.MAX_SAFE_INTEGER;
    let bestIndexMap: number[] = [];
    const stack: number[][] = [[0]]; // Root always maps to root.

    while (stack.length > 0) {
        const indexMap: number[] = stack.pop()!;

        if (indexMap.length == smallerScale.length) {
            // Score this mapping.
            let score: number = 0;
            for (let i: number = 0; i < indexMap.length; i++) {
                score += Math.abs(smallerScale[i] - largerScale[indexMap[i]]);
                if (roles[smallerScale[i]] != roles[largerScale[indexMap[i]]]) {
                    // Penalize changing roles.
                    score += 0.75;
                }
            }
            if (bestScore > score) {
                bestScore = score;
                bestIndexMap = indexMap;
            }
        } else {
            // Recursively choose next indices for mapping.
            const lowIndex: number = indexMap[indexMap.length - 1] + 1;
            const highIndex: number = largerScale.length - smallerScale.length + indexMap.length;
            for (let i: number = lowIndex; i <= highIndex; i++) {
                stack.push(indexMap.concat(i));
            }
        }
    }

    const sparsePitchMap: number[][] = [];
    for (let i: number = 0; i < bestIndexMap.length; i++) {
        const smallerScalePitch = smallerScale[i];
        const largerScalePitch = largerScale[bestIndexMap[i]];
        sparsePitchMap[i] = largerToSmaller
            ? [largerScalePitch, smallerScalePitch]
            : [smallerScalePitch, largerScalePitch];
    }

    // To make it easier to wrap around.
    sparsePitchMap.push([12, 12]);
    newScale.push(12);

    let sparseIndex: number = 0;
    const fullPitchMap: number[] = [];
    for (let i: number = 0; i < 12; i++) {
        const oldLow: number = sparsePitchMap[sparseIndex][0];
        const newLow: number = sparsePitchMap[sparseIndex][1];
        const oldHigh: number = sparsePitchMap[sparseIndex + 1][0];
        const newHigh: number = sparsePitchMap[sparseIndex + 1][1];
        if (i == oldHigh - 1) sparseIndex++;

        const transformedPitch: number = (i - oldLow) * (newHigh - newLow) / (oldHigh - oldLow) + newLow;

        let nearestPitch: number = 0;
        let nearestPitchDistance: number = Number.MAX_SAFE_INTEGER;
        for (const newPitch of newScale) {
            let distance: number = Math.abs(newPitch - transformedPitch);
            if (roles[newPitch] != roles[i]) {
                // Again, penalize changing roles.
                distance += 0.1;
            }
            if (nearestPitchDistance > distance) {
                nearestPitchDistance = distance;
                nearestPitch = newPitch;
            }
        }

        fullPitchMap[i] = nearestPitch;
    }

    return fullPitchMap;
}


export class ChangeSnapNotesToScale extends Change {
    constructor(doc: SongDocument) {
        super();
        const s=doc.instrumentSelection?.() ?? {barStart:doc.bar,barEnd:doc.bar,channelStart:doc.channel,channelEnd:doc.channel};
        const patterns=new Set<Pattern>(), flags=Array<boolean>(12).fill(false);flags[0]=true;
        const pitched=(channel:number)=>!doc.song.getChannelIsDrum(channel);
        // Isolate reused patterns before editing a box selection.
        const isolate=new ChangeIsolateSelectedPatterns(doc,s,"No unused pattern available to snap this selection.",pitched);
        if(!isolate.isNoop())this._didSomething();
        for(let ci=s.channelStart;ci<=s.channelEnd;ci++) {
            if(!pitched(ci))continue;
            const channel=doc.song.channels[ci];
            for(const id of new Set(channel.bars.slice(s.barStart,s.barEnd+1)))if(id)patterns.add(channel.patterns[id-1]);
        }
        const mod=(n:number)=>(n%12+12)%12;
        for(const p of patterns)for(const n of p.notes)for(const pitch of n.pitches)for(const pin of n.pins)flags[mod(pitch+pin.interval)]=true;
        const map=generateScaleMap(flags,doc.song.scale), transform=(pitch:number)=>map[mod(pitch)]+pitch-mod(pitch);
        // A note-time selection limits the snap to its contents; the key is still read from the whole patterns.
        const interval=activeNoteSelection(doc);
        if(interval)for(const p of patterns) {
            const notes=splitNotes(p.notes,interval);
            if(notes!==p.notes){p.notes=notes;this._didSomething();}
        }
        for(const p of patterns)for(const n of p.notes) {
            if(interval&&!overlaps(n,interval))continue;
            const pitches=[...new Set(n.pitches.map(transform))];
            let min=0,max=Config.maxPitch;
            for(const pitch of pitches.slice(1)){const diff=pitches[0]-pitch;min=Math.max(min,diff);max=Math.min(max,diff+Config.maxPitch);}
            const pins=n.pins.map(pin=>({...pin,interval:transform(Math.max(min,Math.min(max,pin.interval+n.pitches[0])))-pitches[0]}));
            for(let i=1;i<pins.length-1;) {if(pins[i-1].interval===pins[i].interval&&pins[i].interval===pins[i+1].interval&&pins[i-1].volume===pins[i].volume&&pins[i].volume===pins[i+1].volume)pins.splice(i,1);else i++;}
            if(JSON.stringify([n.pitches,n.pins])!==JSON.stringify([pitches,pins])){n.pitches=pitches;n.pins=pins;this._didSomething();}
        }
        doc.notifier.changed();
    }
}
export class ChangeDetectKey extends Change {
    constructor(doc: SongDocument) {
        super();const song=doc.song, weights=Array<number>(12).fill(0), mod=(n:number)=>(n%12+12)%12;
        const base=Config.keyTransposes[song.key];
        for(let ci=0;ci<song.pitchChannelCount;ci++)for(let bar=0;bar<song.barCount;bar++) {
            const pattern=song.getPattern(ci,bar);if(!pattern)continue;
            for(const n of pattern.notes)for(let i=1;i<n.pins.length;i++) {
                const prev=n.pins[i-1],next=n.pins[i];
                if(prev.interval!==next.interval)continue;
                const duration=next.time-prev.time+Math.max(0,Math.min(song.partsPerBeat,next.time+n.start)-(prev.time+n.start));
                for(const pitch of n.pitches)weights[mod(base+prev.interval+pitch)]+=duration*(next.volume+prev.volume);
            }
        }
        let best=0,bestWeight=0;
        for(let key=0;key<12;key++) {const weight=weights[key]*(3*weights[(key+7)%12]+weights[(key+4)%12]+weights[(key+3)%12]);if(weight>bestWeight){bestWeight=weight;best=key;}}
        if(bestWeight===0)return;
        const key=11-best;if(key===song.key)return;
        const diff=base-Config.keyTransposes[key];
        // Rebase every pitched pattern, including unused patterns. No clamping: key detection must retain absolute pitches.
        for(let ci=0;ci<song.pitchChannelCount;ci++)for(const p of song.channels[ci].patterns)for(const n of p.notes)n.pitches=n.pitches.map(pitch=>pitch+diff);
        song.key=key;doc.notifier.changed();this._didSomething();
    }
}
