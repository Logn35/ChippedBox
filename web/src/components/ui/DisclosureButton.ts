import { html } from "../shell/html";
import { createIcon } from "./icons";

export interface DisclosureButtonOptions {
    ariaLabel: string;
    content?: HTMLElement;
    onToggle?: (open: boolean) => void;
}
/** Shared round disclosure; only a user opening starts the dropFader transition. */
export class DisclosureButton {
    public readonly el: HTMLButtonElement;
    private open = false;
    private available = true;
    private timer?: ReturnType<typeof setTimeout>;
    constructor(private readonly options: DisclosureButtonOptions) {
        this.el = html.button({variant:"disclosure",type:"button",className:"cb-disclosure-btn cb-ui-focus","aria-label":options.ariaLabel,"aria-expanded":"false"},[createIcon("disclosure",6)]);
        for(const row of this.rows()) row.classList.add("dropFader");
        if(options.content) options.content.hidden=true;
        this.el.addEventListener("click",()=>{this.setOpen(!this.open,true);options.onToggle?.(this.open);});
    }
    private rows(): HTMLElement[] { return Array.from(this.options.content?.children ?? []) as HTMLElement[]; }
    public setAvailable(available: boolean): void {
        if(this.available===available)return;
        this.available=available;this.el.hidden=!available;
        if(this.options.content)this.options.content.hidden=!available||!this.open;
    }
    public setOpen(open: boolean, userClick = false): void {
        if(this.open===open)return;
        this.open=open;clearTimeout(this.timer);
        this.el.setAttribute("aria-expanded",String(open));
        this.el.classList.toggle("cb-disclosure-btn--open",open);
        const content=this.options.content;
        if(!content)return;
        const rows=this.rows();
        if(!open){for(const row of rows)row.style.opacity="0";content.hidden=true;return;}
        for(const row of rows){row.style.transition=userClick?"":"none";row.style.opacity=userClick?"0":"1";}
        content.hidden=!this.available;
        if(userClick){
            // Commit display + opacity 0 before the next task starts the fade.
            content.getBoundingClientRect();
            this.timer=setTimeout(()=>{if(this.open)for(const row of rows)row.style.opacity="1";},0);
        }
    }
}
