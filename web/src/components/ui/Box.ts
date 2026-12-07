import { html } from "../shell/html";

export interface BoxOptions {
	title: string;
	children?: Node[];
}

export class Box {
	public readonly el: HTMLFieldSetElement;
	public readonly content: HTMLDivElement;
	private readonly legend: HTMLLegendElement;

	constructor(options: BoxOptions) {
		this.legend = html.element("legend", { className: "cb-box__legend" }, [html.text(options.title)]) as HTMLLegendElement;
		this.content = html.div({className: "cb-box__content"}, options.children ?? []);
		this.el = html.element("fieldset", { className: "cb-box" }, [
			this.legend,
			this.content,
		]) as HTMLFieldSetElement;
	}

	public setTitle(title: string): void {
		this.legend.textContent = title;
	}
}
