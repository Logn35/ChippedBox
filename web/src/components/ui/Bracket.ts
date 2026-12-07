import { html } from "../shell/html";

/** Open-sided member of the shared Box family. */
export class Bracket {
    public readonly el: HTMLDivElement;
    constructor(children: Node[] = []) {
        this.el = html.div({className:"cb-bracket"}, children);
    }
}
