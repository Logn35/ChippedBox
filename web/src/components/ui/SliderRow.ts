import { panelRow } from "./PanelRow";
import { html } from "../shell/html";
import { Slider, type SliderMarker } from "./Slider";

export interface SliderRowOptions {
	accent?: boolean;
	label: string;
	min: number;
	max: number;
	step?: number;
	value: number;
	centerTick?: boolean;
	markers?: ReadonlyArray<SliderMarker>;
	onInput?: (value: number) => void;
	onCommit?: (value: number) => void;
}

export class SliderRow {
	public readonly el: HTMLDivElement;
	public readonly slider: Slider;

	constructor(options: SliderRowOptions) {
		this.slider = new Slider({accent:options.accent,
			min: options.min,
			max: options.max,
			step: options.step,
			value: options.value,
			centerTick: options.centerTick,
			markers: options.markers,
			ariaLabel: options.label.replace(/:$/, ""),
			onInput: options.onInput,
			onCommit: options.onCommit,
		});
		const labelEl = html.span({ className: "cb-slider-row__label" }, [html.text(options.label)]);
		this.el = html.div({ className: "cb-slider-row" }, [labelEl, this.slider.el]);
        panelRow(this.el);
	}

	public setValue(value: number): void {
		this.slider.setValue(value);
	}
}
