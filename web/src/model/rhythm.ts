import type {ContainerSong} from "./container";
export const grids = [3, 4, 6, 8, 12, 24] as const;
export function scaleParts<T extends ContainerSong>(song: T, parts: number): T {
    const factor=parts/song.partsPerBeat;
    return Object.assign(Object.create(Object.getPrototypeOf(song)),{...song,partsPerBeat:parts,channels:song.channels.map(c=>({...c,patterns:c.patterns.map(p=>({...p,instrument:p.instrument,notes:p.notes.map(n=>({...n,start:n.start*factor,end:n.end*factor,pins:n.pins.map(pin=>({...pin,time:pin.time*factor}))}))}))}))});
}
export function fixedParts<T extends ContainerSong>(song: T): T {
    const rhythm=song.rhythm ?? song.partsPerBeat, voicePartsPerBeat=song.voicePartsPerBeat ?? song.partsPerBeat;
    return {...scaleParts(song,24),rhythm,voicePartsPerBeat};
}
export function playbackParts(song: ContainerSong): number {
    const voice=song.voicePartsPerBeat ?? song.partsPerBeat;
    const factor=voice/song.partsPerBeat;
    const exact=song.channels.every(c=>c.patterns.every(p=>p.notes.every(n=>[n.start,n.end,...n.pins.map(pin=>pin.time)].every(t=>Number.isInteger(t*factor)))));
    return exact?voice:24;
}

export function wireParts<T extends ContainerSong>(song:T):T { return scaleParts(song,playbackParts(song)); }

// MIT, John Nesky: BeepBox Config.rhythms and ChangePatternRhythm.
export function snapToGrid(time: number, grid: number): number {
    const step=24/grid, thresholds=grid===3?[5,12,18]:grid===4?[3,9,17,21]:null;
    if(!thresholds)return Math.round(time/step)*step;
    const beat=Math.floor(time/24)*24;
    return beat+thresholds.filter(t=>time-beat>=t).length*step;
}
