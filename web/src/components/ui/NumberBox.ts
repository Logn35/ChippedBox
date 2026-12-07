import { html } from "../shell/html";

export interface NumberBoxOptions {
	size?: "standard" | "compact";
	accent?: boolean;
	min: number;
	max: number;
	step?: number;
	value: number;
	decimals?: number;
	/** Accept typed hundredths; pointer/key steps still use step. Integral values omit decimals. */
	allowTypedDecimals?: boolean;
	width?: number;
	ariaLabel?: string;
	onInput?: (value: number) => void;
	onCommit?: (value: number) => void;
}

export class NumberBox {
	public readonly el: HTMLInputElement;
	private readonly min: number;
	private readonly max: number;
	private readonly step: number;
	private readonly decimals: number;
	private readonly allowTypedDecimals: boolean;
	private _value: number;
	private shownValue = "";
	private dragging = false;
	private moved = false;
	private startY = 0;
	private startValue = 0;
	private pointerId: number | null = null;
	/** An arrow-key step is previewed via onInput and committed once on key release (or blur). */
	private arrowPending = false;
	private readonly onInput?: (value: number) => void;
	private readonly onCommit?: (value: number) => void;

	constructor(options: NumberBoxOptions) {
		this.min = options.min;
		this.max = options.max;
		this.step = options.step ?? 1;
		this.decimals = options.decimals ?? 0;
		this.allowTypedDecimals = options.allowTypedDecimals ?? false;
		this._value = this.allowTypedDecimals ? this.clampTyped(options.value) : this.clamp(options.value);
		this.onInput = options.onInput;
		this.onCommit = options.onCommit;

		this.el = html.input({
			type: "text",
			inputMode: "decimal",
			className: `cb-number-box cb-number-box--${options.size ?? "standard"} cb-ui-focus${options.accent ? " cb-number-box--accent" : ""}`,
			"aria-label": options.ariaLabel ?? "",
		});
        this.el.min=String(options.min);this.el.max=String(options.max);
		if (options.width !== undefined) {
			this.el.style.width = `${options.width}px`;
		}
		this.show();

		this.el.addEventListener("pointerdown", this.onPointerDown);
		this.el.addEventListener("pointermove", this.onPointerMove);
		this.el.addEventListener("pointerup", this.onPointerUp);
		this.el.addEventListener("pointercancel", this.onPointerUp);
		this.el.addEventListener("keydown", this.onKeyDown);
		this.el.addEventListener("keyup", this.onKeyUp);
		this.el.addEventListener("blur", this.onBlur);
	}

	public get value(): number {
		return this._value;
	}

	public setValue(value: number): void {
		if (this.dragging) return;
		this._value = this.allowTypedDecimals ? this.clampTyped(value) : this.clamp(value);
		if (document.activeElement !== this.el) {
			this.show();
		}
	}

	private clamp(raw: number): number {
		const clamped = Math.max(this.min, Math.min(this.max, raw));
		const stepped = this.min + Math.round((clamped - this.min) / this.step) * this.step;
		const factor = Math.pow(10, this.decimals);
		return Math.max(this.min, Math.min(this.max, Math.round(stepped * factor) / factor));
	}

	private clampTyped(raw: number): number {
		return Math.max(this.min, Math.min(this.max, Math.round(raw * 100) / 100));
	}

	private show(): void {
		this.el.value = this.allowTypedDecimals ? String(this._value) : this.decimals > 0 ? this._value.toFixed(this.decimals) : String(this._value);
		this.shownValue = this.el.value;
	}

	private onPointerDown = (e: PointerEvent): void => {
		if (e.button !== 0 || document.activeElement === this.el) return;
		this.dragging = true;
		this.moved = false;
		this.startY = e.clientY;
		this.startValue = this.clamp(this._value);
		this.pointerId = e.pointerId;
		this.el.setPointerCapture(e.pointerId);
	};

	private onPointerMove = (e: PointerEvent): void => {
		if (!this.dragging || e.pointerId !== this.pointerId) return;
		const dy = this.startY - e.clientY;
		if (!this.moved && Math.abs(dy) < 3) return;
		this.moved = true;
		e.preventDefault();
		const steps = Math.round(dy / 4);
		const next = this.clamp(this.startValue + steps * this.step);
		if (next !== this._value) {
			this._value = next;
			this.show();
			this.onInput?.(this._value);
		}
	};

	private onPointerUp = (e: PointerEvent): void => {
		if (!this.dragging || e.pointerId !== this.pointerId) return;
		this.dragging = false;
		this.pointerId = null;
		if (this.el.hasPointerCapture(e.pointerId)) {
			this.el.releasePointerCapture(e.pointerId);
		}
		if (this.moved) {
			e.preventDefault();
			this.onCommit?.(this._value);
		} else {
			this.el.focus({preventScroll:true});
			this.el.select();
		}
	};

	private commitText(): void {
		if (this.el.value === this.shownValue) return;
		// Empty text is invalid (Number("") is 0, which would jump to the minimum).
		const typed = this.el.value.trim();
		const parsed = typed === "" ? NaN : Number(typed);
		if (Number.isFinite(parsed)) {
			const next = this.allowTypedDecimals ? this.clampTyped(parsed) : this.clamp(parsed);
			if (next !== this._value) {
				this._value = next;
				this.onInput?.(this._value);
				this.onCommit?.(this._value);
			}
		}
		this.show();
	}

	private onBlur = (): void => {
		this.commitArrow();
		this.commitText();
	};

	private commitArrow(): void {
		if (!this.arrowPending) return;
		this.arrowPending = false;
		this.onCommit?.(this._value);
	}

	private onKeyUp = (e: KeyboardEvent): void => {
		if (e.key === "ArrowUp" || e.key === "ArrowDown") this.commitArrow();
	};

	private onKeyDown = (e: KeyboardEvent): void => {
		e.stopPropagation();
		if (e.key === "Enter") {
			e.preventDefault();
			this.commitArrow();
			this.commitText();
			this.el.blur();
		} else if (e.key === "Escape") {
			e.preventDefault();
			this.show();
			this.el.blur();
		} else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
			e.preventDefault();
			const delta = e.key === "ArrowUp" ? this.step : -this.step;
			const next = this.clamp(this.clamp(this._value) + delta);
			if (next !== this._value) {
				this._value = next;
				this.show();
				this.onInput?.(this._value);
				this.arrowPending = true;
			}
		}
	};
}
