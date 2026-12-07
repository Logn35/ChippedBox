import type { SongDocument } from "../../document/SongDocument";
import { ChangeSongName, ChangeSongAuthor } from "../../document/changes";

// Display-only full-rate scope; see docs/design/oscilloscope-plan.md.
const SCOPE_WINDOW_SECONDS = 0.020;

// Copyright (c) 2012-2022 John Nesky and contributing authors. MIT; see LICENSE.md.
export class TopbarFeatures {
    readonly song = document.createElement("div");
    readonly scope = document.createElement("canvas");
    readonly meter = document.createElement("div");
    private readonly level = document.createElement("div");
    private readonly cap = document.createElement("div");
    private readonly fields: HTMLInputElement[] = [];
    private frame = 0;
    private historic = 0;
    private holdUntil = 0;
    private previousTime = 0;
    private disposed = false;
    private scopeGain = 4;
    constructor(private readonly doc: SongDocument) {
        this.song.className = "cb-topbar__song";

        for (const key of ["name", "author"] as const) {
            const field = document.createElement("input");
            field.type = "text"; field.placeholder = key === "name" ? "Untitled" : "Author";
            field.setAttribute("aria-label", key === "name" ? "Song name" : "Song author");
            field.className = "cb-topbar__song-" + key;
            let cancelled = false;
            field.addEventListener("focus", () => { cancelled = false; field.select(); });
            field.addEventListener("blur", () => {
                if (!cancelled && field.value !== doc.song[key]) doc.record(key === "name" ? new ChangeSongName(doc, field.value) : new ChangeSongAuthor(doc, field.value));
                field.value = doc.song[key];
            });
            for (const event of ["keydown", "keyup", "keypress"]) field.addEventListener(event, e => {
                e.stopPropagation();
                if (event !== "keydown" || (e as KeyboardEvent).isComposing) return;
                if ((e as KeyboardEvent).key === "Escape") { e.preventDefault(); cancelled = true; field.blur(); }
                if ((e as KeyboardEvent).key === "Enter") { e.preventDefault(); field.blur(); }
            });
            this.fields.push(field); this.song.append(field);
        }
        this.scope.className = "cb-topbar__scope";
        this.scope.setAttribute("aria-label", "Stereo oscilloscope");
        this.meter.className = "cb-topbar__meter";
        this.meter.setAttribute("aria-label", "Output level");
        this.level.className = "cb-topbar__meter-level"; this.cap.className = "cb-topbar__meter-cap";
        this.meter.append(this.level, this.cap);
        doc.notifier.watch(this.update); this.update();
        document.addEventListener("visibilitychange", this.visibility);
        window.addEventListener("resize", this.visibility);
        this.visibility();
    }
    private update = (): void => {
        this.fields.forEach((field, i) => { if (document.activeElement !== field) field.value = this.doc.song[i === 0 ? "name" : "author"]; });
    };
    private visibility = (): void => {
        cancelAnimationFrame(this.frame); this.frame = 0;
        const enabled = !this.disposed && !document.hidden && window.innerWidth >= 1101;
        this.doc.synth.setVisualizationEnabled(enabled);
        if (enabled) this.frame = requestAnimationFrame(this.draw);
    };
    private draw = (time: number): void => {
        const v = this.doc.synth.visualization;
        const width = this.scope.clientWidth, height = this.scope.clientHeight;
        const ratio = window.devicePixelRatio || 1;
        if (this.scope.width !== Math.round(width * ratio) || this.scope.height !== Math.round(height * ratio)) {
            this.scope.width = Math.round(width * ratio); this.scope.height = Math.round(height * ratio);
        }
        const ctx = this.scope.getContext("2d");
        if (ctx) {
            const w = this.scope.width, h = this.scope.height;
            ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
            const count = Math.min(v.left.length - 1, Math.round(this.doc.synth.samplesPerSecond * SCOPE_WINDOW_SECONDS));
            const latest = v.left.length - count - 1;
            // Shared trigger preserves stereo phase. Choose the louder channel, including hard pan.
            const source = v.peakLeft >= v.peakRight ? v.left : v.right;
            let start = latest;
            for (let i = latest; i > 0; i--) {
                if (source[i - 1] <= 0 && source[i] > 0) {
                    start = i - 1 + (-source[i - 1]) / (source[i] - source[i - 1]); break;
                }
            }
            let peak = 0;
            for (let i = Math.floor(start); i <= Math.ceil(start + count); i++) peak = Math.max(peak, Math.abs(v.left[i]), Math.abs(v.right[i]));
            const target = Math.min(16, 0.85 / Math.max(0.0001, peak));
            // Immediate gain reduction avoids clipping; slow recovery avoids visual pumping.
            this.scopeGain = target < this.scopeGain ? target : this.scopeGain + (target - this.scopeGain) * 0.08;
            const colors = getComputedStyle(this.scope), pad = Math.max(2, Math.round(2 * ratio));
            const columns = Math.max(2, w - 2 * pad), scale = (h / 2 - pad) * this.scopeGain;
            for (const [data, color] of [[v.right, colors.getPropertyValue("--scope-right")], [v.left, colors.getPropertyValue("--scope-left")]] as const) {
                ctx.strokeStyle = color; ctx.lineWidth = ratio; ctx.lineJoin = "round"; ctx.beginPath();
                for (let x = 0; x < columns; x++) {
                    const position = start + x * count / (columns - 1), i = Math.floor(position), fraction = position - i;
                    const value = data[i] + (data[Math.min(data.length - 1, i + 1)] - data[i]) * fraction;
                    const y = h / 2 - value * scale;
                    if (x === 0) ctx.moveTo(pad + x, y); else ctx.lineTo(pad + x, y);
                    // When compressed, retain every sample's extrema within this physical pixel.
                    if (count > columns) {
                        let lo = value, hi = value;
                        const end = Math.min(data.length - 1, Math.floor(position + count / (columns - 1)));
                        for (let j = i + 1; j <= end; j++) {lo = Math.min(lo, data[j]); hi = Math.max(hi, data[j]);}
                        ctx.lineTo(pad + x, h / 2 - lo * scale); ctx.lineTo(pad + x, h / 2 - hi * scale); ctx.lineTo(pad + x, y);
                    }
                }
                ctx.stroke();
            }
        }
        const peak = Math.min(1, Math.max(v.peakLeft, v.peakRight));
        if (peak >= this.historic) { this.historic = peak; this.holdUntil = time + 50 * 1000 / 60; }
        else if (time > this.holdUntil) this.historic = Math.max(peak, this.historic - Math.min(100, time - this.previousTime) * 0.03 * 60 / 1000);
        this.previousTime = time;
        this.level.style.width = `${peak * 100}%`;
        this.cap.style.left = `calc(${this.historic * 100}% - ${this.historic * 2}px)`;
        this.frame = requestAnimationFrame(this.draw);
    };
    dispose(): void {
        this.disposed = true; cancelAnimationFrame(this.frame); this.doc.synth.setVisualizationEnabled(false);
        this.doc.notifier.unwatch(this.update); document.removeEventListener("visibilitychange", this.visibility); window.removeEventListener("resize", this.visibility);
    }
}
