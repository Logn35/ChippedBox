import { panelRow } from "./PanelRow";
import { DisclosureButton } from "./DisclosureButton";
import { html } from "../shell/html";
import { type UiIconName } from "./icons";
import { type PopupMenuEntry } from "./PopupMenu";
import { InstrumentDropdown } from "./InstrumentDropdown";

export interface SelectOption {
	value: string;
	label: string;
	icon?: UiIconName;
}

export interface SelectRowOptions {
	label?: string;
	ariaLabel?: string;
	options: ReadonlyArray<SelectOption>;
	value: string;
	wrapClass?: string;

	disclosure?: {
		ariaLabel?: string;
		onClick: () => void;
	};
	/** Optional grouping and actions for the shared popup menu. */
	menuEntries?: ReadonlyArray<PopupMenuEntry>;
	menuWidth?: number;
    menuAccent?: boolean;
	onChange?: (value: string) => void;
}

/** Labelled composition of the shared dropdown; all popup behavior stays there. */
export class SelectRow {
    public readonly el: HTMLDivElement;
    private readonly dropdown: InstrumentDropdown;
    private _value: string;
    constructor(opts: SelectRowOptions) {
        this._value=opts.value;
        
        const entries: readonly PopupMenuEntry[]=opts.menuEntries??opts.options.map(option=>({kind:"item",id:option.value,label:option.label,icon:option.icon}));
        this.dropdown=new InstrumentDropdown({entries:()=>entries,value:()=>this._value,
            ariaLabel:opts.ariaLabel??opts.label??"Select",accent:opts.menuAccent??false,width:opts.menuWidth,
            onChange:value=>{
                const entry=entries.find(e=>e.kind==="item"&&e.id===value);
                if(entry?.kind!=="item")return;
                if(!entry.action)this.setValue(value);
                if(entry.onSelect)entry.onSelect();else opts.onChange?.(value);
            }});
        this.dropdown.el.classList.add("cb-select-wrap__button");
        const wrap=html.div({className:`cb-select-wrap${opts.wrapClass?` ${opts.wrapClass}`:""}`},[this.dropdown.el]);
        const children: Node[]=[];
        if(opts.disclosure)children.push(new DisclosureButton({ariaLabel:opts.disclosure.ariaLabel??"More options",onToggle:()=>opts.disclosure!.onClick()}).el);
        children.push(wrap);
        this.el=panelRow(html.div({className:`cb-select-row${opts.label===undefined?` cb-select-row--bare`:""}`},[
            ...(opts.label===undefined?[]:[html.span({className:"cb-select-row__label"},[html.text(opts.label)])]),
            html.div({className:"cb-select-row__controls"},children)]));
    }
    public get value(): string {return this._value;}
    public setValue(value: string): void {this._value=value;this.dropdown.render();}
}
