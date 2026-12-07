import { html, svgElement } from "../shell/html";
import type { ShellNodes } from "../shell/EditorShell";
const {div, span, text} = html;

/** Legacy DOM shape; mounted and invalidated by the Solid shell. */
export function InstrumentPanel(props: ShellNodes): HTMLDivElement { return div({className: "editor-instrument-settings instrument-settings-area"}, [
                        props._instrumentSettingsGroup,
						]); }
