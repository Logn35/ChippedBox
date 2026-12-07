import { panelRow } from "./PanelRow";
import { html } from "../shell/html";
import { InstrumentDropdown, type InstrumentDropdownOptions } from "./InstrumentDropdown";

export interface KeyDropdownRowOptions extends InstrumentDropdownOptions {
    keyLabel: string;
    onKeyClick: () => void;
}
/** Standard key + sample row, using the shared parameter cadence. */
export class KeyDropdownRow {
    readonly el: HTMLDivElement;
    readonly key: HTMLButtonElement;
    readonly dropdown: InstrumentDropdown;
    constructor(options: KeyDropdownRowOptions) {
        this.key = html.button({variant:"dpcm-key",className:"cb-key-dropdown-row__key"},[html.text(options.keyLabel)]);
        this.key.onclick = options.onKeyClick;
        this.dropdown = new InstrumentDropdown(options);
        this.dropdown.el.classList.add("cb-key-dropdown-row__dropdown");
        this.el = panelRow(html.div({className:"cb-key-dropdown-row"},[this.key,this.dropdown.el]));
    }
}
