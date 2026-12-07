import { html } from "../shell/html";
import { createIcon, type UiIconName } from "./icons";
import { PopupMenu, type PopupMenuEntry } from "./PopupMenu";

type Item = Extract<PopupMenuEntry, {kind:"item"}>;
export interface InstrumentDropdownOptions {
    entries: () => ReadonlyArray<PopupMenuEntry>;
    value: () => string | ReadonlyArray<string>;
    onChange: (value: string) => void;
    ariaLabel: string;
    /** Channel-colour text and menu (instrument panel only); neutral otherwise. */
    accent?: boolean;
    width?: number;
    /** Closed control width; popup width is independent. */
    controlWidth?: string;
    
    multi?: boolean;
    icon?: () => UiIconName | undefined;
    /** Header disclosure has no closed value label. */
    disclosure?: boolean;
    compact?: boolean;
    label?: () => string;
    onOpen?: () => void;
}
/** The shared closed control and interaction for every instrument dropdown. */
export class InstrumentDropdown {
    public readonly el: HTMLButtonElement;
    private search = "";
    private lastSearch = 0;
    constructor(private readonly options: InstrumentDropdownOptions) {
        this.el = html.button({variant:"dropdown",type:"button",className:`cb-instrument-dropdown cb-ui-focus${options.accent===true?"":" cb-instrument-dropdown--neutral"}${options.disclosure?" cb-instrument-dropdown--disclosure":""}${options.compact?" cb-instrument-dropdown--compact":""}`,"aria-label":options.ariaLabel,"aria-haspopup":"menu","aria-expanded":"false"});
        if (options.controlWidth) this.el.style.width = options.controlWidth;
        this.el.addEventListener("click",this.open);
        this.el.addEventListener("keydown",this.keyDown);
        this.render();
    }
    private items(): Item[] { return this.options.entries().filter((entry): entry is Item => entry.kind === "item" && !entry.disabled); }
    public render(): void {
        if (this.options.disclosure) { this.el.replaceChildren(createIcon("chevron-down",12)); return; }
        const current=this.options.value();
        // The current value is labelled even when its entry is disabled (hidden device types).
        const item=this.options.entries().find((entry): entry is Item=>entry.kind==="item"&&entry.id===current);
        const icon=this.options.icon?.() ?? item?.icon;
        this.el.replaceChildren(...(icon?[createIcon(icon,16)]:[]),html.span({className:"cb-instrument-dropdown__label"},[html.text(this.options.label?.() ?? item?.label ?? "")]),createIcon("select-arrows",26));
    }
    private open = (): void => {
        this.options.onOpen?.();
        const value=this.options.value(), selected=Array.isArray(value)?value:[value];
        const entries=this.options.entries().map(entry=>entry.kind === "item" ? {...entry,checked:entry.action?undefined:selected.includes(entry.id),onSelect:()=>{this.options.onChange(entry.id);this.render();}} : entry);
        new PopupMenu({entries,variant:this.options.accent===true?"accent":"top",width:this.options.width??170,showCheckColumn:true,initialId:this.options.multi?undefined:selected[0]}).openAt(this.el);
    };
    private keyDown = (event: KeyboardEvent): void => {
        if (event.key === "F4" || event.altKey && ["ArrowDown","ArrowUp"].includes(event.key)) { event.preventDefault();this.open();return; }
        if(this.options.multi || this.options.disclosure) return;
        const items=this.items().filter(entry=>!entry.action&&!entry.disabled);let index=items.findIndex(entry=>entry.id===this.options.value());
        if(["ArrowDown","ArrowRight"].includes(event.key)) index=Math.min(items.length-1,index+1);
        else if(["ArrowUp","ArrowLeft"].includes(event.key)) index=Math.max(0,index-1);
        else if(event.key==="Home") index=0;
        else if(event.key==="End") index=items.length-1;
        else if(event.key.length===1 && event.key!==" " && !event.ctrlKey && !event.metaKey){
            const now=Date.now();this.search=now-this.lastSearch>1000?event.key:this.search+event.key;this.lastSearch=now;
            const found=items.findIndex(entry=>entry.label.toLowerCase().startsWith(this.search.toLowerCase()));if(found>=0)index=found;
        } else return;
        event.preventDefault();event.stopPropagation();
        if(items[index] && items[index].id!==this.options.value()){this.options.onChange(items[index].id);this.render();}
    };
}
