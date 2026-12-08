import { panelRow } from "./PanelRow";
import { DisclosureButton } from "./DisclosureButton";
import { html } from "../shell/html";
import { NumberBox } from "./NumberBox";
import { Slider } from "./Slider";

export interface SliderNumberRowOptions {
	accent?: boolean;
	label: string;
	min: number;
	max: number;
	step?: number;
	decimals?: number;
	allowTypedDecimals?: boolean;
	value: number;
	centerTick?: boolean;
	disclosure?: {
		ariaLabel?: string;
		onClick: () => void;
	};
	onInput?: (value: number) => void;
	onCommit?: (value: number) => void;
	/** Makes the label a help link (BeepBox "tip" labels): clicking or Enter/Space calls it. */
	onLabelClick?: () => void;
}

export class SliderNumberRow {
	public readonly el: HTMLDivElement;
	public readonly numberBox: NumberBox;
	public readonly slider: Slider;

	constructor(options: SliderNumberRowOptions) {
		const labelEl = html.span({ className: "cb-slider-number-row__label" }, [html.text(options.label)]);
		const onLabelClick = options.onLabelClick;
		if (onLabelClick) {
			labelEl.classList.add("tip");
			labelEl.setAttribute("role", "button");
			labelEl.tabIndex = 0;
			labelEl.addEventListener("click", () => onLabelClick());
			labelEl.addEventListener("keydown", event => {
				if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onLabelClick(); }
			});
		}

		const cleanLabel = options.label.replace(/:$/, "");
		this.numberBox = new NumberBox({size:"compact",accent:options.accent,
			min: options.min,
			max: options.max,
			step: options.step,
			decimals: options.decimals,
			allowTypedDecimals: options.allowTypedDecimals,
			value: options.value,
			ariaLabel: `${cleanLabel} value`,
			onInput: (v) => {
				this.slider.setValue(v);
				options.onInput?.(v);
			},
			onCommit: (v) => {
				this.slider.setValue(v);
				options.onCommit?.(v);
			},
		});
		this.numberBox.el.classList.add("cb-slider-number-row__box");

		this.slider = new Slider({accent:options.accent,
			min: options.min,
			max: options.max,
			step: options.step,
			value: options.value,
			
			centerTick: options.centerTick,
			ariaLabel: cleanLabel,
			onInput: (v) => {
				this.numberBox.setValue(v);
				options.onInput?.(v);
			},
			onCommit: (v) => {
				this.numberBox.setValue(v);
				options.onCommit?.(v);
			},
		});
		this.slider.el.classList.add("cb-slider-number-row__slider");

		const children: Node[] = [labelEl, this.numberBox.el];
		if (options.disclosure) {
            const disc = new DisclosureButton({ariaLabel:options.disclosure.ariaLabel ?? "More options",onToggle:()=>options.disclosure!.onClick()}).el;
            disc.classList.add("cb-slider-number-row__disclosure");
			children.push(disc);
		}
		children.push(this.slider.el);

		this.el = html.div({ className: "cb-slider-number-row" }, children);
        panelRow(this.el);
	}

	public setValue(value: number): void {
		if (this.slider.dragging) return;
		this.numberBox.setValue(value);
		this.slider.setValue(value);
	}
}
