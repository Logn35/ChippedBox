/** Shared prompt mounting, focus containment and return focus. */
export class Dialog {
    private static active?: Dialog;
    private content?: HTMLElement;
    constructor(private readonly host: HTMLElement, private readonly returnFocus: () => HTMLElement) {}
    private scope(): HTMLElement {return this.content!.querySelector<HTMLElement>('[role="alertdialog"]')??this.content!;}
    private controls(): HTMLElement[] {
        return Array.from(this.scope().querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
    }
    private trap = (event: FocusEvent): void => {
        const target=event.target as HTMLElement;
        if(this.content&&!this.scope().contains(target)&&!target.closest('.cb-popup-menu'))this.controls()[0]?.focus({preventScroll:true});
    };
    private key = (event: KeyboardEvent): void => {
        if(event.key!=="Tab"||!this.content)return;
        const controls=this.controls(),first=controls[0],last=controls.at(-1);
        if(event.shiftKey&&(document.activeElement===first||!this.scope().contains(document.activeElement))){event.preventDefault();last?.focus({preventScroll:true});}
        else if(!event.shiftKey&&(document.activeElement===last||!this.scope().contains(document.activeElement))){event.preventDefault();first?.focus({preventScroll:true});}
    };
    public show(content: HTMLElement): void {
        if(Dialog.active && Dialog.active!==this)Dialog.active.close();
        Dialog.active=this;
        this.content=content;this.host.hidden=false;this.host.style.display="";this.host.replaceChildren(content);
        content.setAttribute("role",content.getAttribute("role")??"dialog");content.setAttribute("aria-modal","true");
        document.addEventListener("focusin",this.trap);document.addEventListener("keydown",this.key,true);
        const first=content.querySelector<HTMLElement>('[autofocus]')??this.controls()[0];first?.focus({preventScroll:true});
        if(first instanceof HTMLInputElement&&first.type==="text")first.select();
    }
    public close(): void {
        document.removeEventListener("focusin",this.trap);document.removeEventListener("keydown",this.key,true);
        if(Dialog.active===this)Dialog.active=undefined;
        this.content=undefined;this.host.replaceChildren();this.host.hidden=true;this.host.style.display="none";this.returnFocus().focus({preventScroll:true});
    }
}
