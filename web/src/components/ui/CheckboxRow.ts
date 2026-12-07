import { panelRow } from "./PanelRow";
import { Checkbox } from "./Checkbox";
import { html } from "../shell/html";

export interface CheckboxRowOptions {
	label: string;
	checked: boolean;
	onChange?: (checked: boolean) => void;
}

export class CheckboxRow {
	public readonly el: HTMLLabelElement;
	public readonly input: HTMLInputElement;

	constructor(options: CheckboxRowOptions) {
        this.input = new Checkbox({ariaLabel:options.label.replace(/:$/, ""),checked:options.checked,onChange:options.onChange}).el;

		const labelEl = html.span({ className: "cb-checkbox-row__label" }, [html.text(options.label)]);
		this.el = html.element("label", { className: "cb-checkbox-row" }, [labelEl, this.input]) as HTMLLabelElement;
        panelRow(this.el);
	}

	public setChecked(checked: boolean): void {
		this.input.checked = checked;
	}
}
