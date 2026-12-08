import { html } from "../shell/html";

export interface SliderMarker {
	ratio: number;
	kind: "octave" | "fifth";
}

export interface SliderOptions {
	accent?: boolean;
	min: number;
	max: number;
	step?: number;
	value: number;

	width?: number;
	centerTick?: boolean;
	markers?: ReadonlyArray<SliderMarker>;
	ariaLabel?: string;
	onInput?: (value: number) => void;
	onCommit?: (value: number) => void;
}

export class Slider {
	public readonly el: HTMLDivElement;
	private readonly track: HTMLDivElement;
	private readonly thumb: HTMLDivElement;
	private readonly min: number;
	private readonly max: number;
	private readonly step: number;
	private _value: number;
	private pointerId: number | null = null;
	private readonly onInput?: (value: number) => void;
	private readonly onCommit?: (value: number) => void;

	constructor(options: SliderOptions) {
		this.min = options.min;
		this.max = options.max;
		this.step = options.step ?? 1;
		this._value = this.clampAndSnap(options.value);
		this.onInput = options.onInput;
		this.onCommit = options.onCommit;

		this.track = html.div({ className: "cb-slider__track" });
		if (options.centerTick) {
			this.track.appendChild(html.div({ className: "cb-slider__center-tick" }));
		}
		this.setMarkers(options.markers ?? []);

		this.thumb = html.div({ className: "cb-slider__thumb" });
		this.el = html.div(
			{
				className: `cb-slider${options.accent ? " cb-slider--accent" : ""}`,
				tabIndex: 0,
				role: "slider",
				"aria-label": options.ariaLabel ?? "",
				"aria-valuemin": String(this.min),
				"aria-valuemax": String(this.max),
				"aria-valuenow": String(this._value),
			},
			[this.track, this.thumb],
		);
		if (options.width !== undefined) {
			this.el.style.width = `${options.width}px`;
		}

		this.el.addEventListener("pointerdown", this.onPointerDown);
		this.el.addEventListener("pointermove", this.onPointerMove);
		this.el.addEventListener("pointerup", this.onPointerUp);
		this.el.addEventListener("pointercancel", this.onPointerUp);
		this.el.addEventListener("keydown", this.onKeyDown);

		this.render();
	}

	public get value(): number {
		return this._value;
	}

	public get dragging(): boolean { return this.pointerId !== null; }

	public setValue(value: number): void {
		if (this.dragging) return;
		this._value = this.clampAndSnap(value);
		this.render();
	}

	/** Replaces the marks on the track. */
	public setMarkers(markers: ReadonlyArray<SliderMarker>): void {
		this.track.querySelectorAll(".cb-slider__marker").forEach(old => old.remove());
		for (const marker of markers) {
			const mark = html.div({ className: `cb-slider__marker cb-slider__marker--${marker.kind}` });
			mark.style.left = `calc(var(--size-3px) + (100% - var(--size-6px)) * ${marker.ratio})`;
			this.track.appendChild(mark);
		}
	}

	private clampAndSnap(raw: number): number {
		const clamped = Math.max(this.min, Math.min(this.max, raw));
		const stepped = this.min + Math.round((clamped - this.min) / this.step) * this.step;
		return Math.max(this.min, Math.min(this.max, Number(stepped.toFixed(6))));
	}

	private valueFromClientX(clientX: number): number {
		const rect = this.track.getBoundingClientRect();
		const inset = this.thumb.getBoundingClientRect().width / 2;
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left - inset) / Math.max(1, rect.width - inset * 2)));
		return this.clampAndSnap(this.min + ratio * (this.max - this.min));
	}

	private onPointerDown = (e: PointerEvent): void => {
		if (e.button !== 0) return;
		e.preventDefault();
		this.el.focus({preventScroll:true});
		this.pointerId = e.pointerId;
		this.el.setPointerCapture(e.pointerId);
		const next = this.valueFromClientX(e.clientX);
		if (next !== this._value) {
			this._value = next;
			this.render();
		}
		this.onInput?.(this._value);
	};

	private onPointerMove = (e: PointerEvent): void => {
		if (this.pointerId !== e.pointerId) return;
		e.preventDefault();
		const next = this.valueFromClientX(e.clientX);
		if (next !== this._value) {
			this._value = next;
			this.render();
			this.onInput?.(this._value);
		}
	};

	private onPointerUp = (e: PointerEvent): void => {
		if (this.pointerId !== e.pointerId) return;
		this.pointerId = null;
		if (this.el.hasPointerCapture(e.pointerId)) {
			this.el.releasePointerCapture(e.pointerId);
		}
		this.onCommit?.(this._value);
	};

	private onKeyDown = (e: KeyboardEvent): void => {
		let next: number | null = null;
		if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = this._value - this.step;
		else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = this._value + this.step;
		else if (e.key === "Home") next = this.min;
		else if (e.key === "End") next = this.max;
		if (next === null) return;
		e.preventDefault();
		e.stopPropagation();
		const snapped = this.clampAndSnap(next);
		if (snapped !== this._value) {
			this._value = snapped;
			this.render();
			this.onInput?.(this._value);
			this.onCommit?.(this._value);
		}
	};

	private render(): void {
		const span = this.max - this.min;
		const ratio = span > 0 ? (this._value - this.min) / span : 0;
		this.thumb.style.left = `calc(var(--size-3px) + (100% - var(--size-6px)) * ${ratio})`;
		this.el.setAttribute("aria-valuenow", String(this._value));
	}
}
