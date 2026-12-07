import { html } from "../shell/html";
import { createIcon, type UiIconName } from "./icons";

export interface IconButtonOptions {
	icon: UiIconName;
	iconSize?: number;
	variant?: "default" | "close" | "sample-preview" | "neutral";
    width?: number;
	ariaLabel: string;
	title?: string;
	onClick?: (e: MouseEvent) => void;
}

export class IconButton {
	public readonly el: HTMLButtonElement;
    private iconSize: number;

	constructor(options: IconButtonOptions) {
		this.iconSize = options.iconSize ?? 12;
		this.el = html.button(
			{
				variant: options.variant === "close" ? "prompt-close" : "icon", type: "button",
				className: `cb-icon-btn cb-ui-focus${options.variant && options.variant!=="default" && options.variant!=="close" ? " cb-icon-btn--"+options.variant : ""}`,
				"aria-label": options.ariaLabel,
				title: options.title ?? options.ariaLabel,
			},
			[createIcon(options.icon, options.iconSize ?? 12)],
		);
		if (options.width !== undefined) this.el.style.width = `${options.width}px`;
		if (options.onClick) {
			this.el.addEventListener("click", options.onClick);
		}
	}
    public setIcon(icon: UiIconName): void { this.el.replaceChildren(createIcon(icon, this.iconSize)); }
}
