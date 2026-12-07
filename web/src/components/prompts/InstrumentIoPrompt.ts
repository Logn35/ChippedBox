import type {SongDocument} from "../../document/SongDocument";
import {SELECTIVE_FIELDS, instrumentJson, loadSelective, notice, pasteInstrument, saveSelective, showNotice} from "../../document/instrument-clipboard";
import {INSTRUMENT_FLAVORS, instrumentJsonText, type InstrumentFlavor} from "../../model/instrument-json";
import {CheckboxRow, SelectRow, createIcon} from "../ui";
import {Checkbox} from "../ui/Checkbox";
import {html} from "../shell/html";
import {COMPACT_KEY, readCompact, save} from "./ExportPrompt";
import type {Prompt} from "./Prompt";

const FLAVOR_KEY = "chippedbox.instrumentExportFlavor";
const FLAVOR_LABELS: Record<InstrumentFlavor, string> = {
    ChippedBox: "ChippedBox (also loads in BeepBox)", BeepBox: "BeepBox", JummBox: "JummBox", UltraBox: "UltraBox",
};
export type InstrumentIoKind = "selectivePaste" | "exportInstrument" | "importInstrument" | "instrumentNotice";

/** Prompt content for selective paste, instrument export/import and the dropped-fields notice; the editor supplies the Dialog. */
export class InstrumentIoPrompt implements Prompt {
    public readonly container: HTMLDivElement;
    private readonly disposers: (() => void)[] = [];
    constructor(doc: SongDocument, kind: InstrumentIoKind) {
        const {div, button, text, input, textarea} = html;
        const close = button({variant: "prompt-close", className: "cb-export__close cb-ui-focus", "aria-label": "Close"}, [createIcon("close", 12)]);
        close.onclick = () => doc.undo();
        const error = div({role: "alert"});
        const titles = {selectivePaste: "Selective Paste", exportInstrument: "Export Instrument", importInstrument: "Import Instrument", instrumentNotice: notice.title};
        const content: HTMLElement[] = [];
        const buttons: HTMLElement[] = [];
        const finish = (): void => {
            // Nothing was lost: just close. Otherwise the same dialog lists what the import dropped.
            doc.prompt = null;
        };
        if (kind === "selectivePaste") {
            const settings = loadSelective();
            content.push(div({}, [text("Alt+V pastes only the checked parts of the copied instrument into the current instrument.")]));
            for (const {key, label} of SELECTIVE_FIELDS) content.push(new CheckboxRow({label: label + ":", checked: settings[key], onChange: v => { settings[key] = v; }}).el);
            const okay = button({variant: "prompt"}, [text("Okay")]);
            okay.onclick = () => { saveSelective(settings); doc.undo(); };
            buttons.push(okay);
        } else if (kind === "exportInstrument") {
            let flavor = ((): InstrumentFlavor => { try { const v = localStorage.getItem(FLAVOR_KEY); if (INSTRUMENT_FLAVORS.includes(v as InstrumentFlavor)) return v as InstrumentFlavor; } catch { /* default */ } return "ChippedBox"; })();
            const name = input({type: "text", className: "cb-export__name", "aria-label": "File name", value: "ChippedBox-Instrument", maxlength: 250});
            const select = new SelectRow({ariaLabel: "Instrument format", value: flavor, wrapClass: "cb-export__select",
                options: INSTRUMENT_FLAVORS.map(f => ({value: f, label: FLAVOR_LABELS[f]})),
                onChange: v => { flavor = v as InstrumentFlavor; try { localStorage.setItem(FLAVOR_KEY, flavor); } catch { /* ignore */ } }});
            const compact = new Checkbox({ariaLabel: "Compact JSON", checked: readCompact(), onChange: v => { try { localStorage.setItem(COMPACT_KEY, v ? "1" : "0"); } catch { /* ignore */ } }}).el;
            content.push(div({className: "cb-export__row"}, [div({className: "cb-export__label"}, [text("File name:")]), name]), select.el,
                div({className: "cb-export__row"}, [div({className: "cb-export__label"}, [text("Compact JSON:")]), compact]));
            const exportButton = button({variant: "prompt"}, [text("Export")]);
            exportButton.onclick = () => {
                const body = instrumentJsonText(instrumentJson(doc, flavor), compact.checked);
                save(new Blob([body], {type: "application/json"}), (name.value.replace(/[\+\*\$\?\|\{\}\\/<>#%!`&'"=:@]/g, "").trim() || "instrument") + ".json");
                doc.undo();
            };
            buttons.push(exportButton);
        } else if (kind === "importInstrument") {
            const file = input({type: "file", accept: ".json,application/json", hidden: "hidden", "aria-label": "Instrument file"});
            const area = textarea({className: "cb-export__name", rows: 6, "aria-label": "Instrument JSON", placeholder: "Paste instrument JSON here, or choose a file"});
            const choose = button({variant: "prompt"}, [text("Choose File…")]);
            choose.onclick = () => file.click();
            file.onchange = async () => { const f = file.files?.[0]; if (f) area.value = await f.text(); file.value = ""; };
            content.push(div({}, [text("Loads a ChippedBox, BeepBox, JummBox or UltraBox instrument into the current instrument.")]), area, choose, file);
            const okay = button({variant: "prompt"}, [text("Import")]);
            okay.onclick = () => {
                if (!area.value.trim()) { error.textContent = "Choose a file or paste instrument JSON first."; return; }
                finish();
                const result = pasteInstrument(doc, area.value, undefined, true);
                if (result.error) { doc.prompt = "importInstrument"; error.textContent = result.error; }
                else if (result.losses.length) showNotice(doc, "Instrument Imported", result.losses);
            };
            buttons.push(okay);
        } else {
            content.push(div({}, [text(notice.title === "Instrument Imported" ? "Some settings have no ChippedBox equivalent:" : "The file could not be used:")]), ...notice.lines.map(l => div({className: "cb-export__row"}, [text("• " + l)])));
            const okay = button({variant: "prompt"}, [text("Okay")]);
            okay.onclick = () => doc.undo();
            buttons.push(okay);
        }
        this.container = div({className: "prompt cb-export"}, [close, div({className: "cb-export__title"}, [text(titles[kind])]), ...content, error, div({className: "cb-export__buttons"}, buttons)]);
        this.disposers.push(() => { close.onclick = null; for (const b of buttons) (b as HTMLButtonElement).onclick = null; });
    }
    public cleanUp(): void { for (const dispose of this.disposers) dispose(); }
}
