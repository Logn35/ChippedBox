// MIT. Device switching snapshots state and only the stash entry changed by the switch.
import { UndoableChange } from "./Change";
import type { SongDocument } from "./SongDocument";
import { Instrument, cloneState, clearEffects, type StashedDevice } from "../model/instrument";
export class ChangeInstrumentDevice extends UndoableChange {
    private readonly instrument: Instrument;
    private readonly old = new Instrument();
    private readonly next = new Instrument();
    private readonly stashKey: number;
    private readonly oldCached?: StashedDevice;
    private readonly nextCached?: StashedDevice;
    constructor(private readonly doc: SongDocument, channel: number, index: number, device: number) {
        super(false);
        this.instrument = doc.song.channels[channel].instruments[index];
        this.old.copy(this.instrument);
        this.next.copy(this.instrument);
        this.stashKey = this.instrument.state.device;
        this.oldCached = this.cloneCached(this.instrument.stash.get(this.stashKey));
        this.next.switchDevice(device);
        clearEffects(this.next.state);
        this.nextCached = this.cloneCached(this.next.stash.get(this.stashKey));
        this.old.stash.clear(); this.next.stash.clear();
        if (this.old.state.device !== device) { this._doForwards(); this._didSomething(); }
    }
    private cloneCached(value?: StashedDevice): StashedDevice | undefined {
        return value ? {...cloneState(value), volume:value.volume} : undefined;
    }
    private apply(snapshot: Instrument, cached?: StashedDevice): void {
        const stash = this.instrument.stash;
        this.instrument.copy(snapshot);
        this.instrument.stash = stash;
        if (cached) stash.set(this.stashKey, this.cloneCached(cached)!);
        else stash.delete(this.stashKey);
        this.doc.notifier.changed();
    }
    protected _doForwards(): void { this.apply(this.next, this.nextCached); }
    protected _doBackwards(): void { this.apply(this.old, this.oldCached); }
}
