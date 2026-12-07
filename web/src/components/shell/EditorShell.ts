import { InstrumentPanel } from "../panels/InstrumentPanel";
import { html } from "./html";
const {div, span, text} = html;
export interface ShellNodes {
 _instrumentSettingsGroup: HTMLElement;
 _patternArea: HTMLElement;
 _promptContainer: HTMLElement;
 _topbar: HTMLElement;
 _trackArea: HTMLElement;
}
export function EditorShell(props: ShellNodes): HTMLDivElement {
 return div({className: "beepboxEditor cb-ui-root", tabIndex: "0"}, [
			props._topbar,
			props._patternArea,
			div({className: "editor-widget-column settings-area"}, [
				InstrumentPanel(props),
			]),
			props._trackArea,
			props._promptContainer,
		]); }
