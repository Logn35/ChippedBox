import { html, svgElement } from "../shell/html";
import { createIcon } from "./icons";
import { SequenceLaneHeader, type SequenceLaneModes } from "./SequenceLaneHeader";

export interface SequenceData {
	values: number[];
	loop?: number;
	release?: number;
}

export interface SequenceLaneOptions {
	title: string;
	min: number;
	max: number;
	/** Optional discrete level labels from bottom to top (e.g. duty: ["12.5%", "25%", "50%", "75%"]). */
	levelLabels?: ReadonlyArray<string>;
	/** Duty uses (v + 1) / 4 height so the lowest level is a full quarter rather than 1 px. */
	isDuty?: boolean;
	barColor?: string;
	releaseColor?: string;
	open?: boolean;
	data: SequenceData;
	onToggleOpen?: (open: boolean) => void;
	onInput?: (data: SequenceData) => void;
	onCommit?: (data: SequenceData) => void;
	/** A mode dropdown in the header (the arpeggio's absolute/fixed/relative). */
	modes?: SequenceLaneModes;
}

// Logical drawing coordinates; physical geometry comes only from SequenceLane CSS tokens.
const GRAPH_W = 183;
const GRAPH_H = 62;
const STRIP_W = 183;
const STRIP_H = 12;

export class SequenceLane {
	public readonly el: HTMLDivElement;
	private readonly header: SequenceLaneHeader;
	private readonly axisEl: HTMLDivElement;
	private readonly graphSvg: SVGSVGElement;
	private readonly stripSvg: SVGSVGElement;
	private readonly countEl: HTMLSpanElement;
	private readonly valuesInput: HTMLInputElement;

	private min: number;
	private max: number;
	private readonly isDuty: boolean;
	private readonly levelLabels?: ReadonlyArray<string>;
	private barColor: string;
	private releaseColor: string;
	private isOpen: boolean;
	private data: SequenceData;
	private readonly clipId: string;

	private readonly onToggleOpen?: (open: boolean) => void;
	private readonly onInput?: (data: SequenceData) => void;
	private readonly onCommit?: (data: SequenceData) => void;

	private graphDrag: {
		pointerId: number;
		mode: "draw" | "loop" | "release";
		lastCol: number;
		startCol: number;
		moved: boolean;
		markerStart: number | undefined;
	} | null = null;

	private stripDrag: {
		pointerId: number;
		handle: "loop" | "release";
		startData: SequenceData;
	} | null = null;

	private static nextClipId = 0;

	constructor(options: SequenceLaneOptions) {
		this.min = options.min;
		this.max = options.max;
		this.isDuty = options.isDuty ?? false;
		this.levelLabels = options.levelLabels;
		this.barColor = options.barColor ?? "var(--accent)";
		this.releaseColor = options.releaseColor ?? "var(--seq-release-stripe)";
		this.isOpen = options.open ?? true;
		this.data = this.cloneData(options.data);
		this.clipId = `cb-seq-clip-${SequenceLane.nextClipId++}`;
		this.onToggleOpen = options.onToggleOpen;
		this.onInput = options.onInput;
		this.onCommit = options.onCommit;

		this.header = new SequenceLaneHeader({title: options.title, open: this.isOpen, modes: options.modes, onToggle: () => {
			this.setOpen(!this.isOpen);
			this.onToggleOpen?.(this.isOpen);
		}});

		this.axisEl = html.div({ className: "cb-seq-lane__axis" });
		this.buildAxisLabels();

		this.graphSvg = svgElement("svg", {
			width: "100%",
			height: "100%",
            preserveAspectRatio: "none",
			viewBox: `0 0 ${GRAPH_W} ${GRAPH_H}`,
			style: "display:block;shape-rendering:crispEdges;",
		}) as SVGSVGElement;
		const graphWrap = html.div({ className: "cb-seq-lane__graph" }, [this.graphSvg]);

		this.stripSvg = svgElement("svg", {
			width: "100%",
			height: "100%",
            preserveAspectRatio: "none",
			viewBox: `0 0 ${STRIP_W} ${STRIP_H}`,
			style: "display:block;",
		}) as SVGSVGElement;
		const stripWrap = html.div({ className: "cb-seq-lane__strip" }, [this.stripSvg]);

		const minusBtn = html.button(
			{ variant: "sequence-step", type: "button", className: "cb-seq-lane__step-btn cb-seq-lane__step-btn--minus cb-ui-focus", "aria-label": "Decrease step count" },
			[createIcon("minus", 10)],
		);
		const plusBtn = html.button(
			{ variant: "sequence-step", type: "button", className: "cb-seq-lane__step-btn cb-seq-lane__step-btn--plus cb-ui-focus", "aria-label": "Increase step count" },
			[createIcon("plus", 10)],
		);
		this.countEl = html.span({ className: "cb-seq-lane__count" });
		this.valuesInput = html.input({
			type: "text",
			className: "cb-seq-lane__values cb-ui-focus",
			"aria-label": `${options.title} values`,
		});

		minusBtn.addEventListener("click", () => this.stepLength(-1));
		plusBtn.addEventListener("click", () => this.stepLength(1));
		this.valuesInput.addEventListener("keydown", this.onValuesKeyDown);
		this.valuesInput.addEventListener("blur", this.onValuesBlur);

		graphWrap.addEventListener("contextmenu", (e) => e.preventDefault());
		graphWrap.addEventListener("pointerdown", this.onGraphPointerDown);
		graphWrap.addEventListener("pointermove", this.onGraphPointerMove);
		graphWrap.addEventListener("pointerup", this.onGraphPointerUp);
		graphWrap.addEventListener("pointercancel", this.onGraphPointerUp);

		stripWrap.addEventListener("pointerdown", this.onStripPointerDown);
		stripWrap.addEventListener("pointermove", this.onStripPointerMove);
		stripWrap.addEventListener("pointerup", this.onStripPointerUp);
		stripWrap.addEventListener("pointercancel", this.onStripPointerUp);

		const body = html.div({ className: "cb-seq-lane__body" }, [
			this.axisEl,
			graphWrap,
			stripWrap,
			minusBtn,
			this.countEl,
			plusBtn,
			this.valuesInput,
		]);

		this.el = html.div(
			{ className: `cb-seq-lane${this.header.hasModes ? " cb-seq-lane--modes" : ""}${this.isOpen ? "" : " cb-seq-lane--closed"}` },
			[this.header.el, body],
		);

		this.render();
	}

	/** Re-reads the mode dropdown's value after the instrument changes. */
	public renderMode(): void { this.header.render(); }

	/** Retitles the lane (e.g. a volume lane that drives a rate). */
	public setTitle(title: string): void {
		this.header.setTitle(title);
		this.valuesInput.setAttribute("aria-label", `${title} values`);
	}

	public setOpen(open: boolean): void {
		this.isOpen = open;
		this.header.setOpen(open);
		this.el.classList.toggle("cb-seq-lane--closed", !open);
	}

	/** Changes the value range (the 2A03 triangle's volume is 0-1); redraws the axis and graph. */
	public setRange(min: number, max: number): void {
		if (min === this.min && max === this.max) return;
		this.min = min; this.max = max;
		this.buildAxisLabels();
		this.render();
	}

	public setData(data: SequenceData): void {
		this.data = this.cloneData(data);
		this.render();
	}

	public setColors(barColor: string, releaseColor: string): void {
		this.barColor = barColor;
		this.releaseColor = releaseColor;
		this.render();
	}

	private cloneData(data: SequenceData): SequenceData {
		const values = data.values.length > 0 ? data.values.slice(0, 64) : [this.min];
		const out: SequenceData = { values };
		if (data.loop !== undefined) {
			out.loop = Math.max(0, Math.min(values.length - 1, Math.trunc(data.loop)));
		}
		if (data.release !== undefined) {
			out.release = Math.max(0, Math.min(values.length - 1, Math.trunc(data.release)));
		}
		return out;
	}

	private buildAxisLabels(): void {
		// Rebuilt by setRange, so drop the previous labels first.
		for (const old of Array.from(this.axisEl.querySelectorAll(".cb-seq-lane__axis-label"))) old.remove();
		const labels: { text: string; top: number }[] = [];
		if (this.levelLabels && this.levelLabels.length === 4) {
			const tops = [2, 18, 33, 49];
			for (let i = 0; i < 4; i++) {
				labels.push({ text: this.levelLabels[3 - i], top: tops[i] });
			}
		} else if (this.min < 0 && this.max > 0) {
			labels.push({ text: `+${this.max}`, top: 1 });
			labels.push({ text: "0", top: 27 });
			labels.push({ text: String(this.min), top: 52 });
		} else {
			labels.push({ text: String(this.max), top: 1 });
			labels.push({ text: String(this.min), top: 52 });
		}

		for (const item of labels) {
			const span = html.span({ className: "cb-seq-lane__axis-label" }, [html.text(item.text)]);
			span.style.top = `${item.top}px`;
			this.axisEl.appendChild(span);
		}
	}

	private colLeft(col: number, n: number): number {
		return Math.round((col * GRAPH_W) / n);
	}

	private colFromClientX(el: Element, clientX: number): number {
		const rect = el.getBoundingClientRect();
		const n = this.data.values.length;
		const ratio = (clientX - rect.left) / Math.max(1, rect.width);
		return Math.max(0, Math.min(n - 1, Math.floor(ratio * n)));
	}

	private valueFromClientY(clientY: number): number {
		const rect = this.graphSvg.getBoundingClientRect();
		const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
		if (this.isDuty) {
			return Math.max(this.min, Math.min(this.max, Math.floor((1 - ratio) * 4)));
		}
		return Math.max(
			this.min,
			Math.min(this.max, Math.round(this.max - ratio * (this.max - this.min))),
		);
	}

	private stepLength(delta: number): void {
		const n = this.data.values.length;
		const nextLen = Math.max(1, Math.min(64, n + delta));
		if (nextLen === n) return;
		const last = this.data.values[n - 1] ?? this.min;
		const nextValues = Array.from({ length: nextLen }, (_, i) => this.data.values[i] ?? last);
		const next: SequenceData = { values: nextValues };
		if (this.data.loop !== undefined) {
			next.loop = Math.min(this.data.loop, nextLen - 1);
		}
		if (this.data.release !== undefined && this.data.release < nextLen - 1) {
			next.release = this.data.release;
		}
		this.data = next;
		this.render();
		this.onInput?.(this.cloneData(this.data));
		this.onCommit?.(this.cloneData(this.data));
	}

	private formatValues(): string {
		const { values, loop, release } = this.data;
		const parts: string[] = [];
		for (let i = 0; i < values.length; i++) {
			if (loop === i) parts.push("|");
			parts.push(String(values[i]));
			if (release === i) parts.push("/");
		}
		return parts.join(" ");
	}

	private commitValuesText(): void {
		const tokens = this.valuesInput.value.match(/-?\d+|[|/]/g) ?? [];
		const values: number[] = [];
		let loop: number | undefined;
		let release: number | undefined;
		for (const token of tokens) {
			if (token === "|") {
				loop = values.length;
			} else if (token === "/") {
				release = Math.max(0, values.length - 1);
			} else if (values.length < 64) {
				const v = Math.max(this.min, Math.min(this.max, Math.round(Number(token))));
				values.push(v);
			}
		}
		if (values.length === 0) {
			this.valuesInput.value = this.formatValues();
			return;
		}
		const next: SequenceData = { values };
		if (loop !== undefined) next.loop = Math.max(0, Math.min(values.length - 1, loop));
		if (release !== undefined && release < values.length - 1) {
			next.release = Math.max(0, release);
		}
		this.data = next;
		this.render();
		this.onInput?.(this.cloneData(this.data));
		this.onCommit?.(this.cloneData(this.data));
	}

	private onValuesKeyDown = (e: KeyboardEvent): void => {
		e.stopPropagation();
		if (e.key === "Enter") {
			e.preventDefault();
			this.commitValuesText();
			this.valuesInput.blur();
		} else if (e.key === "Escape") {
			e.preventDefault();
			this.valuesInput.value = this.formatValues();
			this.valuesInput.blur();
		}
	};

	private onValuesBlur = (): void => {
		this.commitValuesText();
	};

	private onGraphPointerDown = (e: PointerEvent): void => {
		if (e.button !== 0 && e.button !== 2) return;
		e.preventDefault();
		const target = e.currentTarget as HTMLElement;
		target.setPointerCapture(e.pointerId);
		const col = this.colFromClientX(this.graphSvg, e.clientX);
		const mode = e.button === 2 ? (e.shiftKey ? "release" : "loop") : "draw";
		this.graphDrag = {
			pointerId: e.pointerId,
			mode,
			lastCol: -1,
			startCol: col,
			moved: false,
			markerStart: mode === "loop" ? this.data.loop : mode === "release" ? this.data.release : undefined,
		};
		this.applyGraphDrag(e);
	};

	private onGraphPointerMove = (e: PointerEvent): void => {
		if (!this.graphDrag || this.graphDrag.pointerId !== e.pointerId) return;
		e.preventDefault();
		const col = this.colFromClientX(this.graphSvg, e.clientX);
		if (col !== this.graphDrag.startCol) this.graphDrag.moved = true;
		this.applyGraphDrag(e);
	};

	private onGraphPointerUp = (e: PointerEvent): void => {
		if (!this.graphDrag || this.graphDrag.pointerId !== e.pointerId) return;
		const drag = this.graphDrag;
		this.graphDrag = null;
		const target = e.currentTarget as HTMLElement;
		if (target.hasPointerCapture(e.pointerId)) {
			target.releasePointerCapture(e.pointerId);
		}
		if (
			e.type === "pointerup" &&
			(drag.mode === "loop" || drag.mode === "release") &&
			!drag.moved &&
			drag.markerStart === this.colFromClientX(this.graphSvg, e.clientX)
		) {
			if (drag.mode === "loop") delete this.data.loop;
			else delete this.data.release;
			this.render();
			this.onInput?.(this.cloneData(this.data));
		}
		this.onCommit?.(this.cloneData(this.data));
	};

	private applyGraphDrag(e: PointerEvent): void {
		if (!this.graphDrag) return;
		const col = this.colFromClientX(this.graphSvg, e.clientX);
		if (this.graphDrag.mode === "draw") {
			const val = this.valueFromClientY(e.clientY);
			const from = this.graphDrag.lastCol < 0 ? col : this.graphDrag.lastCol;
			const lo = Math.min(from, col);
			const hi = Math.max(from, col);
			for (let i = lo; i <= hi; i++) {
				this.data.values[i] = val;
			}
			this.graphDrag.lastCol = col;
		} else if (this.graphDrag.mode === "loop") {
			this.data.loop = col;
			if (this.data.release !== undefined && this.data.release < col) {
				this.data.release = col < this.data.values.length - 1 ? col : undefined;
			}
		} else {
			if (col >= this.data.values.length - 1) delete this.data.release;
			else this.data.release = col;
		}
		this.render();
		this.onInput?.(this.cloneData(this.data));
	}

	private onStripPointerDown = (e: PointerEvent): void => {
		if (e.button !== 0) return;
		e.preventDefault();
		const target = e.currentTarget as HTMLElement;
		target.setPointerCapture(e.pointerId);

		const n = this.data.values.length;
		const col = this.colFromClientX(this.stripSvg, e.clientX);

		// Fallback when no loop is stored: clicking stores a loop starting at clicked column.
		if (this.data.loop === undefined) {
			this.data.loop = col;
			this.stripDrag = {
				pointerId: e.pointerId,
				handle: "loop",
				startData: this.cloneData(this.data),
			};
			this.render();
			this.onInput?.(this.cloneData(this.data));
			return;
		}

		const rect = this.stripSvg.getBoundingClientRect();
		const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * STRIP_W;
		const loopX = this.colLeft(this.data.loop, n);
		const relCol = this.data.release ?? n - 1;
		const relX = this.colLeft(relCol + 1, n);

		const distLoop = Math.abs(x - (loopX + 3));
		const distRel = Math.abs(x - (relX - 3));
		const handle: "loop" | "release" = distLoop <= distRel ? "loop" : "release";

		this.stripDrag = {
			pointerId: e.pointerId,
			handle,
			startData: this.cloneData(this.data),
		};
		this.applyStripDrag(col);
	};

	private onStripPointerMove = (e: PointerEvent): void => {
		if (!this.stripDrag || this.stripDrag.pointerId !== e.pointerId) return;
		e.preventDefault();
		const col = this.colFromClientX(this.stripSvg, e.clientX);
		this.applyStripDrag(col);
	};

	private onStripPointerUp = (e: PointerEvent): void => {
		if (!this.stripDrag || this.stripDrag.pointerId !== e.pointerId) return;
		this.stripDrag = null;
		const target = e.currentTarget as HTMLElement;
		if (target.hasPointerCapture(e.pointerId)) {
			target.releasePointerCapture(e.pointerId);
		}
		this.onCommit?.(this.cloneData(this.data));
	};

	private applyStripDrag(col: number): void {
		if (!this.stripDrag) return;
		const n = this.data.values.length;
		if (this.stripDrag.handle === "loop") {
			const maxLoop = this.data.release ?? n - 1;
			this.data.loop = Math.max(0, Math.min(maxLoop, col));
		} else {
			const minRel = this.data.loop ?? 0;
			const clamped = Math.max(minRel, Math.min(n - 1, col));
			if (clamped >= n - 1) delete this.data.release;
			else this.data.release = clamped;
		}
		this.render();
		this.onInput?.(this.cloneData(this.data));
	}

	private render(): void {
		this.renderGraph();
		this.renderStrip();
		this.countEl.textContent = String(this.data.values.length);
		if (document.activeElement !== this.valuesInput) {
			this.valuesInput.value = this.formatValues();
		}
	}

	private renderGraph(): void {
		const { values, loop, release } = this.data;
		const n = values.length;
		const range = Math.max(1, this.max - this.min);
		const nodes: SVGElement[] = [];

		// Value row lines behind bars.
		if (this.isDuty) {
			for (let k = 1; k < 4; k++) {
				const y = Math.round((k * GRAPH_H) / 4);
				nodes.push(svgElement("line", { x1: 0, x2: GRAPH_W, y1: y, y2: y, stroke: "var(--seq-row-line)", "stroke-width": 1 }));
			}
		} else if (range <= 16) {
			for (let v = this.min + 1; v < this.max; v++) {
				const y = Math.round(GRAPH_H - ((v - this.min) / range) * GRAPH_H);
				nodes.push(svgElement("line", { x1: 0, x2: GRAPH_W, y1: y, y2: y, stroke: "var(--seq-row-line)", "stroke-width": 1 }));
			}
		} else {
			const divisions = 4;
			for (let k = 1; k < divisions; k++) {
				const y = Math.round((k * GRAPH_H) / divisions);
				nodes.push(svgElement("line", { x1: 0, x2: GRAPH_W, y1: y, y2: y, stroke: "var(--seq-row-line)", "stroke-width": 1 }));
			}
		}

		// Solid blocks with pixel-snapped edges.
		const defsChildren: SVGElement[] = [];
		const stripeNodes: SVGElement[] = [];
		for (let i = 0; i < n; i++) {
			const v = Math.max(this.min, Math.min(this.max, values[i]));
			const x0 = this.colLeft(i, n);
			const x1 = this.colLeft(i + 1, n);
			const w = Math.max(1, x1 - x0);
			const h = this.isDuty
				? Math.max(1, Math.round(((v + 1) / 4) * GRAPH_H))
				: Math.max(1, Math.round(((v - this.min) / range) * GRAPH_H));
			const y = GRAPH_H - h;

			nodes.push(svgElement("rect", { x: x0, y, width: w, height: h, fill: this.barColor }));

			if (release !== undefined && i > release) {
				const cid = `${this.clipId}-${i}`;
				defsChildren.push(svgElement("clipPath", { id: cid }, [svgElement("rect", { x: x0, y, width: w, height: h })]));
				for (let sy = -w; sy < GRAPH_H + w; sy += 9) {
					stripeNodes.push(
						svgElement("path", {
							d: `M ${x0} ${sy + w} L ${x1} ${sy}`,
							stroke: this.releaseColor,
							"stroke-width": 2,
							"clip-path": `url(#${cid})`,
						}),
					);
				}
			}
		}

		if (defsChildren.length > 0) {
			nodes.push(svgElement("defs", {}, defsChildren));
			nodes.push(...stripeNodes);
		}

		// Loop & release lines only once moved in from edge.
		if (loop !== undefined && loop > 0) {
			const lx = this.colLeft(loop, n);
			nodes.push(svgElement("line", { x1: lx, x2: lx, y1: 0, y2: GRAPH_H, stroke: "#ffffff", "stroke-width": 1 }));
			nodes.push(svgElement("rect", { x: lx + 1, y: 0, width: 2, height: 6, fill: "#ffffff" }));
		}
		if (release !== undefined && release < n - 1) {
			const rx = this.colLeft(release + 1, n);
			nodes.push(svgElement("line", { x1: rx, x2: rx, y1: 0, y2: GRAPH_H, stroke: "#ffffff", "stroke-width": 1 }));
			nodes.push(svgElement("rect", { x: Math.max(0, rx - 3), y: 0, width: 2, height: 6, fill: "#ffffff" }));
		}

		this.graphSvg.replaceChildren(...nodes);
	}

	private renderStrip(): void {
		const { values, loop, release } = this.data;
		const n = values.length;
		const nodes: SVGElement[] = [];

		// Fallback: missing loop renders empty strip with no handles.
		if (loop !== undefined) {
			const loopX = this.colLeft(loop, n);
			const endX = release !== undefined ? this.colLeft(release + 1, n) : STRIP_W;

			if (endX > loopX) {
				nodes.push(
					svgElement("rect", {
						x: loopX,
						y: 1,
						width: endX - loopX,
						height: 10,
						fill: "var(--loop)",
					}),
				);
			} else if (loopX < STRIP_W) {
				// Song has loop > release: display loop tail without rewriting.
				nodes.push(
					svgElement("rect", {
						x: loopX,
						y: 1,
						width: STRIP_W - loopX,
						height: 10,
						fill: "var(--loop)",
					}),
				);
			}

			if (release !== undefined && release < n - 1) {
				const relX = this.colLeft(release + 1, n);
				if (STRIP_W > relX) {
					nodes.push(
						svgElement("rect", {
							x: relX,
							y: 1,
							width: STRIP_W - relX,
							height: 10,
							fill: "var(--release)",
						}),
					);
				}
			}

			// Left handle (left edge at loopX, clamped inside 183px strip)
			const leftHandleX = Math.max(0, Math.min(STRIP_W - 6, loopX));
			nodes.push(
				svgElement("rect", {
					x: leftHandleX,
					y: 1,
					width: 6,
					height: 10,
					rx: 2,
					fill: "#ffffff",
				}),
			);

			// Right handle (right edge at releaseX or STRIP_W)
			const rightHandleX = Math.max(0, Math.min(STRIP_W - 6, endX - 6));
			nodes.push(
				svgElement("rect", {
					x: rightHandleX,
					y: 1,
					width: 6,
					height: 10,
					rx: 2,
					fill: "#ffffff",
				}),
			);
		}

		this.stripSvg.replaceChildren(...nodes);
	}
}
