import { html } from "../shell/html";

export class Divider {
	public readonly el: HTMLHRElement;

	constructor() {
		this.el = html.element("hr", { className: "cb-divider" }) as HTMLHRElement;
	}
}
