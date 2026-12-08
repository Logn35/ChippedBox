import { html } from "../shell/html";
import { InstrumentDropdown } from "./InstrumentDropdown";

/** A mode choice beside the lane title (the arpeggio's absolute/fixed/relative); disabled modes are greyed. */
export interface SequenceLaneModes {
	labels: ReadonlyArray<string>;
	value: () => number;
	disabled?: (index: number) => boolean;
	onChange: (index: number) => void;
}

export interface SequenceLaneHeaderOptions {
	title: string;
	open: boolean;
	modes?: SequenceLaneModes;
	onToggle: () => void;
}

/**
 * The shared sequence lane header: disclosure arrow and title, plus an optional mode dropdown.
 * With a dropdown the header is taller (--seq-mode-header-height) so the dropdown has a gap below it.
 */
export class SequenceLaneHeader {
	public readonly el: HTMLDivElement;
	private readonly button: HTMLButtonElement;
	private readonly arrow: HTMLSpanElement;
	private readonly titleText: Text;
	private readonly dropdown?: InstrumentDropdown;

	constructor(options: SequenceLaneHeaderOptions) {
		this.titleText = html.text(options.title) as Text;
		this.arrow = html.span({}, [html.text(options.open ? "▾" : "▸")]);
		this.button = html.button(
			{
				variant: "sequence-header", type: "button",
				className: "cb-seq-lane__header cb-ui-focus",
				"aria-expanded": options.open ? "true" : "false",
			},
			[this.arrow, this.titleText],
		);
		this.button.addEventListener("click", options.onToggle);
		const modes = options.modes;
		if (modes) {
			this.dropdown = new InstrumentDropdown({
				entries: () => modes.labels.map((label, i) => ({kind: "item" as const, id: String(i), label, disabled: i !== modes.value() && !!modes.disabled?.(i)})),
				value: () => String(modes.value()), onChange: id => modes.onChange(Number(id)),
				ariaLabel: `${options.title} mode`, accent: true, compact: true, width: 120,
			});
			this.dropdown.el.classList.add("cb-seq-header__mode");
		}
		this.el = html.div(
			{ className: `cb-seq-header${this.dropdown ? " cb-seq-header--modes" : ""}` },
			this.dropdown ? [this.button, this.dropdown.el] : [this.button],
		);
	}

	public get hasModes(): boolean { return !!this.dropdown; }

	public setTitle(title: string): void { this.titleText.data = title; }

	public setOpen(open: boolean): void {
		this.arrow.textContent = open ? "▾" : "▸";
		this.button.setAttribute("aria-expanded", open ? "true" : "false");
	}

	/** Re-reads the mode dropdown's value after the instrument changes. */
	public render(): void { this.dropdown?.render(); }
}
