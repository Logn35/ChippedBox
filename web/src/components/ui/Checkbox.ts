export interface CheckboxOptions {
    ariaLabel: string;
    checked?: boolean;
    onChange?: (checked: boolean) => void;
}
export class Checkbox {
    public readonly el = document.createElement("input");
    constructor(options: CheckboxOptions) {
        this.el.type="checkbox";
        this.el.className="cb-checkbox-row__input cb-ui-focus";
        this.el.setAttribute("aria-label",options.ariaLabel);
        this.el.checked=options.checked??false;
        if(options.onChange)this.el.addEventListener("change",()=>options.onChange!(this.el.checked));
    }
}
