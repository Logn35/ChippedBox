import { html } from "../shell/html";
import { IconButton } from "./IconButton";
import { DisclosureButton } from "./DisclosureButton";

export interface SectionHeaderOptions {
	title: string;
	buttonIcon: "chevron-down" | "plus";
	buttonAriaLabel: string;
	onButtonClick?: (e: MouseEvent) => void;
	disclosure?: {
		ariaLabel?: string;
		onClick: (e: MouseEvent) => void;
	};
}

export class SectionHeader {
	public readonly el: HTMLDivElement;
	public readonly button: IconButton;

	constructor(options: SectionHeaderOptions) {
		const titleEl = html.span({ className: "cb-section-header__title" }, [html.text(options.title)]);
		this.button = new IconButton({
			icon: options.buttonIcon,
			iconSize: options.buttonIcon === "chevron-down" ? 10 : 12,
			ariaLabel: options.buttonAriaLabel,
			onClick: options.onButtonClick,
		});

		const actionsChildren: Node[] = [];
		if (options.disclosure) {
			const disc = new DisclosureButton({ariaLabel:options.disclosure.ariaLabel ?? `${options.title} options`}).el;
			disc.addEventListener("click", options.disclosure.onClick);
			actionsChildren.push(disc);
		}
		actionsChildren.push(this.button.el);

		const actions = html.div({ className: "cb-section-header__actions" }, actionsChildren);
		this.el = html.div({ className: "cb-section-header" }, [titleEl, actions]);
	}
}
