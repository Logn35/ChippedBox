import { svgElement } from "../shell/html";

export type UiIconName =
	| "select-arrows"
	| "file"
	| "edit"
	| "options"
	| "about"
	| "prev-bar"
	| "play"
	| "pause"
	| "next-bar"
	| "volume"
	| "disclosure"
	| "chevron-down"
	| "plus"
	| "minus"
	| "close"
	| "check"
	| "arrow-up"
	| "arrow-down"
	| "copy"
	| "paste"
	| "export"
	| "import"
	| "chip"
	| "fm"
	| "2a03"
	| "vrc6"
	| "noise"
	| "noise-2a03"
	| "layers";

function path(d: string, attrs: Record<string, string | number> = {}): SVGElement {
	return svgElement("path", { d, fill: "currentColor", ...attrs });
}

export function createIcon(name: UiIconName, size = 16): SVGSVGElement {
	switch (name) {
		case "select-arrows":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path("M9 10H17L13 5L9 10ZM9 16H17L13 21L9 16Z"),
			]) as SVGSVGElement;
		case "file":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path("M7 21V5H15L19 9V21H7ZM8 20H18V10H14V6H8V20Z"),
			]) as SVGSVGElement;
		case "edit":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path("M5 21L6 17L9 20L5 21ZM7 16L15 8L18 11L10 19L7 16ZM16 7L18 5H19L21 7V8L19 10L16 7Z"),
			]) as SVGSVGElement;
		case "options":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path(
					"M18.78 11.4L20.93 12.06V13.94L18.78 14.6L17.85 16.53L18.68 18.61L17.21 19.78L15.36 18.52L13.27 18.99L12.15 20.94L10.32 20.52L10.16 18.28L8.47995 16.95L6.26995 17.28L5.44995 15.59L7.09995 14.07V11.93L5.44995 10.41L6.26995 8.72L8.47995 9.05L10.16 7.72L10.32 5.48L12.15 5.06L13.27 7.01L15.36 7.48L17.21 6.22L18.68 7.39L17.85 9.47M15.92 13.67V12.33L15.35 11.13L14.3 10.3L13 10L11.7 10.3L10.65 11.13L10.08 12.33V13.67L10.65 14.87L11.7 15.7L13 16L14.3 15.7L15.35 14.87L15.92 13.67Z",
				),
			]) as SVGSVGElement;
		case "about":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path(
					"M13 5C17.42 5 21 8.58 21 13C21 17.42 17.42 21 13 21C8.58 21 5 17.42 5 13C5 8.58 8.58 5 13 5ZM13 6.5C9.41 6.5 6.5 9.41 6.5 13C6.5 16.59 9.41 19.5 13 19.5C16.59 19.5 19.5 16.59 19.5 13C19.5 9.41 16.59 6.5 13 6.5ZM12 12H14V17H12V12ZM12 8.8H14V10.6H12V8.8Z",
				),
			]) as SVGSVGElement;
		case "prev-bar":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path("M7 7H9V19H7V7ZM19 7V19L10 13L19 7Z"),
			]) as SVGSVGElement;
		case "play":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path("M8 5V21L21 13L8 5Z"),
			]) as SVGSVGElement;
		case "pause":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				svgElement("rect", { x: 8, y: 6, width: 3.5, height: 14, fill: "currentColor" }),
				svgElement("rect", { x: 14.5, y: 6, width: 3.5, height: 14, fill: "currentColor" }),
			]) as SVGSVGElement;
		case "next-bar":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path("M17 7H19V19H17V7ZM7 7V19L16 13L7 7Z"),
			]) as SVGSVGElement;
		case "volume":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 26 26", fill: "none" }, [
				path(
					"M4 16V10H8L13 5V21L8 16H4ZM15 11L16 10C16.4314 10.9413 16.6548 11.9646 16.6548 13C16.6548 14.0354 16.4314 15.0587 16 16L15 15C15.2631 14.0173 15.2631 12.9827 15 12V11ZM18 8L19 7C20.1047 8.80635 20.6893 10.8826 20.6893 13C20.6893 15.1174 20.1047 17.1937 19 19L18 18C18.868 16.4766 19.3245 14.7534 19.3245 13C19.3245 11.2466 18.868 9.52345 18 8Z",
				),
			]) as SVGSVGElement;
		case "disclosure":
			return svgElement("svg", { width: 6, height: 4, viewBox: "0 0 6 4", fill: "none" }, [
				path("M0 0H6L3 4L0 0Z"),
			]) as SVGSVGElement;
		case "chevron-down":
			return svgElement("svg", { width: 10, height: 6, viewBox: "0 0 10 6", fill: "none" }, [
				path("M0 0H10L5 6L0 0Z"),
			]) as SVGSVGElement;
		case "plus":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 12 12", fill: "none" }, [
				path("M5 1H7V5H11V7H7V11H5V7H1V5H5V1Z"),
			]) as SVGSVGElement;
		case "minus":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 12 12", fill: "none" }, [
				path("M1 5H11V7H1V5Z"),
			]) as SVGSVGElement;
		case "close":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 12 12", fill: "none" }, [
				path("M2.2 1L6 4.8L9.8 1L11 2.2L7.2 6L11 9.8L9.8 11L6 7.2L2.2 11L1 9.8L4.8 6L1 2.2L2.2 1Z"),
			]) as SVGSVGElement;
		case "check":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 12 12", fill: "none" }, [
				path("M1.5 6.2L2.7 5L4.8 7.1L9.5 2.4L10.7 3.6L4.8 9.5L1.5 6.2Z"),
			]) as SVGSVGElement;
		case "arrow-up":
			return svgElement("svg", { width: 7, height: 5, viewBox: "0 0 7 5", fill: "none" }, [
				path("M0.5 4.5H6.5L3.5 0.5L0.5 4.5Z"),
			]) as SVGSVGElement;
		case "arrow-down":
			return svgElement("svg", { width: 7, height: 5, viewBox: "0 0 7 5", fill: "none" }, [
				path("M0.5 0.5H6.5L3.5 4.5L0.5 0.5Z"),
			]) as SVGSVGElement;
		case "copy":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M2 2H10V4H4V12H2V2ZM6 6H14V14H6V6Z"),
			]) as SVGSVGElement;
		case "paste":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M2 3H5V1H11V3H14V7H12V5H4V13H7V15H2V3ZM9 9H15V15H9V9Z"),
			]) as SVGSVGElement;
		case "export":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M1 10V15H15V10H13V13H3V10H1ZM8 10L4 6H7V1H9V6H12L8 10Z"),
			]) as SVGSVGElement;
		case "import":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M1 10V15H15V10H13V13H3V10H1ZM8 1L12 5H9V10H7V5H4L8 1Z"),
			]) as SVGSVGElement;
		case "chip":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				svgElement("path", {
					d: "M2 13V3H8V13H14V3",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "2",
					"stroke-linecap": "square",
					"stroke-linejoin": "miter",
				}),
			]) as SVGSVGElement;
		case "fm":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				svgElement("circle", { cx: 8, cy: 8, r: 1.8, fill: "currentColor" }),
				svgElement("path", {
					d: "M5.2 5.2Q3 8 5.2 10.8M10.8 5.2Q13 8 10.8 10.8M3 3Q-1 8 3 13M13 3Q17 8 13 13",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "1.4",
					"stroke-linecap": "round",
					"stroke-linejoin": "miter",
				}),
			]) as SVGSVGElement;
		case "2a03":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M4 1H12V15H4Z M1 3H3V5H1Z M1 7H3V9H1Z M1 11H3V13H1Z M13 3H15V5H13Z M13 7H15V9H13Z M13 11H15V13H13Z"),
			]) as SVGSVGElement;
		case "vrc6":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M0.5 10C1.6 7.2 2.6 6.2 4.6 5.8C6.6 5.4 7.3 4 8.2 1.5H12C11 4.2 10 5.4 8 5.8C6 6.2 5.3 7.4 4.3 10ZM4 14.5C5.1 11.7 6.1 10.7 8.1 10.3C10.1 9.9 10.8 8.5 11.7 6H15.5C14.5 8.7 13.5 9.9 11.5 10.3C9.5 10.7 8.8 11.9 7.8 14.5Z"),
				svgElement("path", {
					d: "M14.8 11C12.8 11 12 12.2 12 13.6",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "1.2",
					"stroke-linecap": "round",
					"stroke-linejoin": "miter",
				}),
				svgElement("circle", { cx: 13.6, cy: 13.9, r: 1.5, fill: "none", stroke: "currentColor", "stroke-width": "1.2" }),
			]) as SVGSVGElement;
		case "noise":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M2 2h3v3H2zM8 2h3v3H8zM5 5h3v3H5zM11 5h3v3h-3zM2 8h3v3H2zM8 8h3v3H8zM5 11h3v3H5zM11 11h3v3h-3z"),
			]) as SVGSVGElement;
		case "noise-2a03":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				path("M0 0h3v3H0zM6 0h3v3H6zM3 3h3v3H3zM9 3h3v3H9zM0 6h3v3H0zM6 6h3v3H6zM3 9h3v3H3zM10.5 9H14.5V16H10.5ZM9 9.8H10.5V11H9ZM9 11.9H10.5V13.1H9ZM9 14H10.5V15.2H9ZM14.5 9.8H16V11H14.5ZM14.5 11.9H16V13.1H14.5ZM14.5 14H16V15.2H14.5Z"),
			]) as SVGSVGElement;
		case "layers":
			return svgElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none" }, [
				svgElement("path", {
					d: "M8 1.5L14.5 4.8L8 8.1L1.5 4.8ZM1.5 8.3L8 11.6L14.5 8.3M1.5 11.4L8 14.7L14.5 11.4",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "1.5",
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
				}),
			]) as SVGSVGElement;
	}
}
