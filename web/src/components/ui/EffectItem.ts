import { Box } from "./Box";
import { Bracket } from "./Bracket";

export interface EffectItemOptions {
    title: string;
    controls: HTMLElement[];
}

/** The control count chooses the shared container; callers supply controls only. */
export class EffectItem {
    public readonly el: HTMLElement;
    constructor(options: EffectItemOptions) {
        this.el = options.controls.length === 1
            ? new Bracket(options.controls).el
            : new Box({title:options.title, children:options.controls}).el;
        this.el.classList.add("cb-effect-item");
    }
}
