import { Box } from "./Box";
import { button } from "./Button";

export interface SectionBoxOptions {
    title: string;
    glyph: "\u25bc" | "+";
    buttonLabel: string;
    cornerButton?: HTMLButtonElement;
    onClick?: () => void;
    children?: Node[];
}

/** Box with a persistent corner action; empty sections reserve only the line/action. */
export class SectionBox extends Box {
    public readonly cornerButton: HTMLButtonElement;
    constructor(options: SectionBoxOptions) {
        super({title: options.title, children: options.children});
        this.el.classList.add("cb-section-box");
        this.cornerButton = options.cornerButton ?? button({variant: "icon", "aria-label": options.buttonLabel});
        this.cornerButton.classList.add("cb-section-box__button");
        if (!options.cornerButton) this.cornerButton.textContent = options.glyph;
        if (options.onClick) this.cornerButton.addEventListener("click", options.onClick);
        this.el.append(this.cornerButton);
        this.setEmpty(!options.children?.length);
    }
    public setEmpty(empty: boolean): void {
        this.el.classList.toggle("cb-section-box--empty", empty);
        this.content.hidden = empty;
    }
}
