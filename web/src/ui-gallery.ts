import "./styles/tokens.css";
import "./styles/legacy.css";
import "./styles/page.css";
import "./styles/ui.css";
import "./styles/dpcm.css";
import * as UI from "./components/ui";
import { button, type ButtonVariant } from "./components/ui/Button";
import { Checkbox } from "./components/ui/Checkbox";
import { Dialog } from "./components/ui/Dialog";
import { DisclosureButton } from "./components/ui/DisclosureButton";
import { InstrumentDropdown } from "./components/ui/InstrumentDropdown";
import { panelRow } from "./components/ui/PanelRow";
import { TopbarFeatures } from "./components/ui/TopbarFeatures";
import { SongDocument } from "./document/SongDocument";

// Each renderable source file has exactly one entry (excluding barrels/helpers). Layout belongs to the gallery; component
// appearance and interaction belong entirely to the public UI APIs and app CSS.
type Variant = { name: string; el: HTMLElement | SVGSVGElement; afterMount?: () => void; dispose?: () => void };
type Entry = { name: string; render: () => Variant[] };
const status = document.querySelector<HTMLOutputElement>("#gallery-status")!;
let currentSection: HTMLElement | null = null;
let currentVariant: string | undefined;
for (const event of ["click", "input", "change", "blur", "focusin", "keydown", "pointerdown"]) document.addEventListener(event, e => {
    const section = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-component]") : null;
    if(section) { currentSection = section; currentVariant = (e.target as Element).closest<HTMLElement>("[data-variant]")?.dataset.variant; }
}, true);
const report = (value: unknown) => {
    const output = currentSection?.querySelector<HTMLOutputElement>("output") ?? status;
    const variant = currentVariant;
    output.value = (variant ? variant + ": " : "") + (typeof value === "string" ? value : JSON.stringify(value));
};
const events = { onInput: (value: number) => report({ input: value }), onCommit: (value: number) => report({ commit: value }) };
const text = (value: string) => document.createTextNode(value);
function container(...children: Node[]): HTMLDivElement { const el = document.createElement("div"); el.append(...children); return el; }
function action(label: string, onClick = () => report(label), look: ButtonVariant = "prompt"): HTMLButtonElement { const el = button({variant:look}, [text(label)]); el.addEventListener("click", onClick); return el; }
function variant(name: string, el: Variant["el"], extra: Partial<Variant> = {}): Variant { return { name, el, ...extra }; }
function disabled<T extends HTMLButtonElement | HTMLInputElement>(el: T): T { el.disabled = true; return el; }
const long = "A very long instrument or parameter name that exceeds the available space";
const entries = (): UI.PopupMenuEntry[] => [
    { kind: "heading", label: "Synths", large: true },
    { kind: "item", id: "chip", label: "Chip", icon: "chip", checked: true, shortcut: "C", onSelect: () => report("chip") },
    { kind: "item", id: "fm", label: "FM", icon: "fm", checked: false, onSelect: () => report("fm") },
    { kind: "divider" }, { kind: "heading", label: "More" },
    { kind: "item", id: "long", label: long, onSelect: () => report("long") },
    { kind: "item", id: "disabled", label: "Unavailable", disabled: true },
];
const channelNames = ["pitch1", "pitch2", "pitch3", "pitch4", "pitch5", "pitch6", "pitch7", "pitch8", "noise1", "noise2", "noise3", "noise4"];
function channels(render: () => Variant): Variant[] { return channelNames.map(channel => {
    const v = render(), wrap = container(v.el); wrap.className = "cb-gallery-channel";
    wrap.style.setProperty("--accent", `var(--${channel}-primary-channel)`);
    wrap.style.setProperty("--accent-dim", `var(--${channel}-secondary-channel)`);
    return { ...v, name: channel + " / " + v.name, el: wrap };
}); }
function dropdown(accent: boolean, options: Partial<ConstructorParameters<typeof InstrumentDropdown>[0]> = {}): InstrumentDropdown {
    let value: string | readonly string[] = options.multi ? ["chip", "fm"] : "chip";
    return new InstrumentDropdown({ entries, value: () => value, ariaLabel: "Instrument", accent,
        onChange: next => { value = options.multi ? (Array.isArray(value) && value.includes(next) ? value.filter(v => v !== next) : [...value, next]) : next; report({ change: value }); }, ...options });
}

function sliderVariants(kind: "Slider" | "SliderRow" | "SliderNumberRow"): Variant[] {
    return [-12, 0, 12].map(value => {
        const opts = { min: -12, max: 12, value, label: "Pitch:", ariaLabel: "Pitch", centerTick: true, ...events };
        return variant(value === -12 ? "Minimum" : value === 12 ? "Maximum" : "Midpoint", new UI[kind](opts).el);
    });
}
const iconNames: UI.UiIconName[] = ["select-arrows","file","edit","options","about","prev-bar","play","pause","next-bar","volume","disclosure","chevron-down","plus","minus","close","check","arrow-up","arrow-down","copy","paste","export","import","chip","fm","2a03","vrc6","noise","noise-2a03","layers"];
export const registry: Entry[] = [
    {name:"KeyDropdownRow",render:()=>[variant("Sample key",new UI.KeyDropdownRow({keyLabel:"C",onKeyClick:()=>report("C"),entries,value:()=>"chip",ariaLabel:"Sample for C",accent:true,onChange:report}).el)]},
    {name:"Bracket",render:()=>[variant("Single control",new UI.Bracket([new UI.SliderRow({label:"Reverb:",min:0,max:10,value:4,accent:true,...events}).el]).el)]},
    {name:"EffectItem",render:()=>[variant("One control",new UI.EffectItem({title:"Reverb",controls:[new UI.SliderRow({label:"Reverb:",min:0,max:10,value:4,accent:true,...events}).el]}).el),variant("Several controls",new UI.EffectItem({title:"Example",controls:[new UI.CheckboxRow({label:"First",checked:true}).el,new UI.CheckboxRow({label:"Second",checked:false}).el]}).el)]},
    { name: "Box", render: () => [variant("Default", new UI.Box({ title: "Effects", children: [new UI.CheckboxRow({ label: "Aliasing", checked: false, onChange: report }).el] }).el), variant("Long title", new UI.Box({ title: long }).el)] },
    { name: "Button", render: () => ([
        ["prompt", "Prompts / Export, Import, Close", "Export"],
        ["prompt-close", "Prompt corner / Close", "×"],
        ["link", "Export channel list / All, None", "All"],
        ["footer", "Instrument footer / Copy, Paste, Export, Import", "Copy"],
        ["instrument-tab", "Instrument bar / instrument number", "1"],
        ["instrument-action", "Instrument bar / add, remove", "+"],
        ["zoom-in", "Piano roll / zoom in", ""], ["zoom-out", "Piano roll / zoom out", ""],
        ["sample-row", "Samples list / more actions", "⋯"],
        ["dpcm-octave", "DPCM / previous, next octave", "◀"],
        ["dpcm-preview", "DPCM / preview key", "▶"],
        ["dpcm-key", "DPCM / sample key", "C"],
        ["dpcm-trim", "DPCM / trim handle", ""],
        ["sequence-step", "Sequence lane / add, remove step", "+"],
    ] as [ButtonVariant,string,string][]).flatMap(([look,where,label]) => [false,true].map(off => {
        const el = action(label, () => report(where), look); el.disabled = off; el.setAttribute("aria-label",where);
        if(look==="footer")el.prepend(UI.createIcon("copy",16));
        const frame=container(el); frame.style.cssText="position:relative;min-height:40px;--notice-text:var(--text);--notice-button:var(--widget)";
        // Position is gallery layout; visual styling comes from the selected shared variant.
        el.style.position="relative";el.style.inset="auto";
        return variant(where+(off?" / disabled":""),frame);
    })) },
    { name: "Checkbox", render: () => [false, true].flatMap(checked => [variant(String(checked), new Checkbox({ ariaLabel: "Enabled", checked, onChange: report }).el), variant(`${checked} disabled`, disabled(new Checkbox({ ariaLabel: "Disabled", checked }).el))]) },
    { name: "CheckboxRow", render: () => [variant("Unchecked", new UI.CheckboxRow({ label: "Aliasing", checked: false, onChange: report }).el), variant("Checked", new UI.CheckboxRow({ label: "Aliasing", checked: true, onChange: report }).el), variant("Long label", new UI.CheckboxRow({ label: long, checked: false, onChange: report }).el)] },
    { name: "Dialog", render: () => ["Export options", "Import options"].map(title => {
        const host = container(); host.className = "promptContainer"; host.hidden = true; host.style.display = "none";
        const overlay=container(host);overlay.className="beepboxEditor cb-ui-root cb-gallery-dialogs";overlay.hidden=true;document.body.append(overlay);
        const trigger = action("Open "+title, () => { overlay.hidden=false;dialog.show(content);report("Dialog open"); });
        const dialog = new Dialog(host, () => trigger);
        const shut=()=>{dialog.close();overlay.hidden=true;report("Dialog closed");};
        host.addEventListener("click",e=>{if(e.target===host)shut();});
        const close = action("Close",shut);
        const heading=document.createElement("h2");heading.className="cb-export__title";heading.textContent=title;
        const content = container(heading, new UI.NumberBox({ min: 0, max: 10, value: 5, ...events }).el, close); content.className = "prompt cb-export";
        content.setAttribute("aria-label",title);
        content.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();shut();}},true);
        return variant(title+" / open to inspect",trigger, { dispose: () => { dialog.close();overlay.remove(); } });
    }) },
    { name: "DisclosureButton", render: () => [false, true].map(open => {
        const content = container(new UI.SliderRow({ label: "Fade row:", min: 0, max: 10, value: 5, ...events }).el, new UI.CheckboxRow({ label: "More options", checked: true, onChange: report }).el);
        const control = new DisclosureButton({ ariaLabel: "More options", content, onToggle: report }); control.setOpen(open);
        return variant(open ? "Open / click to close" : "Closed / click to see fade", container(control.el, content));
    }) },
    { name: "Divider", render: () => [variant("Between sections", container(text("Before"), new UI.Divider().el, text("After")))] },
    { name: "IconButton", render: () => [variant("Neutral transport",new UI.IconButton({icon:"play",variant:"neutral",width:47,iconSize:21,ariaLabel:"Play",onClick:()=>report("Play")}).el),variant("Section header / menu, add", new UI.IconButton({ icon: "plus", ariaLabel: "Add", onClick: () => report("Add") }).el), variant("Prompt corner / Close", new UI.IconButton({ icon: "close", variant:"close", ariaLabel: "Close", onClick: () => report("Close") }).el), variant("Samples prompt / Preview", new UI.IconButton({icon:"play",variant:"sample-preview",ariaLabel:"Preview",onClick:()=>report("Preview")}).el), variant("Disabled", disabled(new UI.IconButton({ icon: "minus", ariaLabel: "Remove" }).el))] },
    { name: "icons", render: () => iconNames.map(name => variant(name, container(...[10, 16, 26].map(size => UI.createIcon(name, size))))) },
    { name: "InstrumentDropdown", render: () => [variant("Neutral / click to open", dropdown(false).el), variant("Accent", dropdown(true).el), variant("Long text", dropdown(true, { label: () => long }).el), variant("Compact", dropdown(true, { compact: true }).el), variant("Multi select", dropdown(true, { multi: true, label: () => "Chip + FM" }).el), variant("Disclosure", dropdown(true, { disclosure: true }).el), variant("Disabled", disabled(dropdown(false).el)), ...channels(() => variant("Accent", dropdown(true).el))] },
    { name: "MenuButton", render: () => (["file", "edit", "options", "about"] as const).map(icon => {const control = new UI.MenuButton({ icon, label: icon, entries }); return variant(icon + " / click to open", control.el, { dispose: () => control.dispose() });}) },
    { name: "NumberBox", render: () => [-25, 0, 25, 0.25].map(value => variant(value.toFixed(2), new UI.NumberBox({ min: -25, max: 25, value, decimals: 2, step: 0.01, ariaLabel: "Value", ...events }).el)).concat([variant("Compact",new UI.NumberBox({min:0,max:10,value:0,size:"compact",...events}).el),variant("Disabled", disabled(new UI.NumberBox({ min: 0, max: 10, value: 5 }).el))]) },
    { name: "PanelRow", render: () => [variant("Standard cadence", panelRow(container(document.createTextNode("Standard 26 px row"))))] },
    { name: "PopupMenu", render: () => (["default", "accent", "top"] as const).map(style => {
        const menu = new UI.PopupMenu({ entries: entries(), variant: style, width: 260, onClose: () => report("Menu closed") });
        const trigger = action("Open " + style, () => { menu.openAt(trigger); report("Menu open"); });
        return variant(style + " / closed; click for open", trigger, { dispose: () => menu.close() });
    }).concat([(() => {
        const nested: UI.PopupMenuEntry[] = [...entries(), { kind: "divider" }, { kind: "submenu", id: "more", label: "More options", entries: [
            { kind: "item", id: "subFirst", label: "First", shortcut: "1", onSelect: () => report("first") },
            { kind: "item", id: "subSecond", label: "Second", onSelect: () => report("second") },
        ] }];
        const menu = new UI.PopupMenu({ entries: nested, variant: "top", width: 260, onClose: () => report("Menu closed") });
        const trigger = action("Open submenu", () => { menu.openAt(trigger); report("Menu open"); });
        return variant("submenu / closed; click for open", trigger, { dispose: () => menu.close() });
    })()]) },
    { name: "SectionBox", render: () => [
        variant("Sequences empty", new UI.SectionBox({title:"Sequences",glyph:"\u25bc",buttonLabel:"Sequences menu",onClick:()=>report("Sequences menu")}).el),
        variant("Sequences one lane", new UI.SectionBox({title:"Sequences",glyph:"\u25bc",buttonLabel:"Sequences menu",children:[new UI.SequenceLane({title:"Duty",min:0,max:3,isDuty:true,data:{values:[0,1]},onCommit:report}).el]}).el),
        variant("One 26px row", new UI.SectionBox({title:"Section",glyph:"+",buttonLabel:"Add item",children:[panelRow(action("Shared row"))]}).el),
        variant("Envelopes empty", new UI.SectionBox({title:"Envelopes",glyph:"+",buttonLabel:"Add envelope",onClick:()=>report("Add envelope")}).el),
    ] },
    { name: "SectionHeader", render: () => [variant("Menu", new UI.SectionHeader({ title: "Effects", buttonIcon: "chevron-down", buttonAriaLabel: "Effects menu", onButtonClick: () => report("Effects menu") }).el), variant("Add + disclosure", new UI.SectionHeader({ title: "Envelopes", buttonIcon: "plus", buttonAriaLabel: "Add envelope", onButtonClick: () => report("Add"), disclosure: { onClick: () => report("Disclosure") } }).el), variant("Long title", new UI.SectionHeader({ title: long, buttonIcon: "plus", buttonAriaLabel: "Add" }).el)] },
    { name: "SelectRow", render: () => [variant("Neutral", new UI.SelectRow({ label: "Wave:", value: "chip", options: [], menuEntries: entries(), onChange: report }).el), variant("Accent + disclosure", new UI.SelectRow({ label: "Wave:", value: "chip", options: [], menuEntries: entries(), menuAccent: true, onChange: report, disclosure: { onClick: () => report("Disclosure") } }).el), variant("Long / bare", new UI.SelectRow({ value: "long", options: [], menuEntries: entries(), onChange: report }).el)] },
    { name: "SequenceLane", render: () => [variant("Volume / loop + release", new UI.SequenceLane({ title: "Volume", min: 0, max: 15, data: { values: [0, 8, 15, 10, 4], loop: 1, release: 3 }, onInput: report, onCommit: report, onToggleOpen: report }).el), variant("Duty", new UI.SequenceLane({ title: "Duty", min: 0, max: 3, isDuty: true, levelLabels: ["12.5%", "25%", "50%", "75%"], data: { values: [0, 1, 2, 3] }, onInput: report, onCommit: report }).el), variant("Signed / closed", new UI.SequenceLane({ title: "Pitch", min: -12, max: 12, open: false, data: { values: [-12, 0, 12] }, onInput: report, onCommit: report, onToggleOpen: report }).el), variant("Empty", new UI.SequenceLane({ title: "Empty", min: 0, max: 15, data: { values: [] }, onInput: report, onCommit: report }).el), ...channels(() => variant("Volume", new UI.SequenceLane({ title: "Volume", min: 0, max: 15, data: { values: [0, 8, 15] }, onInput: report, onCommit: report }).el)), variant("Arpeggio with mode dropdown", new UI.SequenceLane({ title: "Arpeggio", min: -48, max: 48, modes: { labels: ["Absolute", "Fixed", "Relative"], value: () => 0, disabled: i => i === 2, onChange: report }, data: { values: [0, 4, 7] }, onInput: report, onCommit: report, onToggleOpen: report }).el)] },
    { name: "SequenceLaneHeader", render: () => [variant("Title", new UI.SequenceLaneHeader({ title: "Volume", open: true, onToggle: () => report("Toggle") }).el), variant("Closed", new UI.SequenceLaneHeader({ title: "Pitch", open: false, onToggle: () => report("Toggle") }).el), variant("Mode dropdown", new UI.SequenceLaneHeader({ title: "Arpeggio", open: true, modes: { labels: ["Absolute", "Fixed", "Relative"], value: () => 1, disabled: i => i === 2, onChange: report }, onToggle: () => report("Toggle") }).el)] },
    { name: "Slider", render: () => [variant("Accent", new UI.Slider({min:0,max:10,value:5,accent:true,...events}).el),...sliderVariants("Slider"), variant("Octave + fifth markers", new UI.Slider({ min: -12, max: 12, value: 0, markers: [{ ratio: 0, kind: "octave" }, { ratio: 0.5, kind: "octave" }, { ratio: 7 / 24, kind: "fifth" }, { ratio: 1, kind: "octave" }], ...events }).el), variant("Markers set after construction", (() => { const slider = new UI.Slider({ min: 0, max: 24, value: 12, ...events }); slider.setMarkers([{ ratio: 0, kind: "octave" }, { ratio: 19 / 24, kind: "fifth" }]); return slider.el; })()), ...channels(() => variant("Midpoint", new UI.Slider({ min: 0, max: 10, value: 5, ...events }).el))] },
    { name: "SliderRow", render: () => [...sliderVariants("SliderRow"), variant("Long label", new UI.SliderRow({ label: long, min: 0, max: 10, value: 5, ...events }).el)] },
    { name: "SliderNumberRow", render: () => [...sliderVariants("SliderNumberRow"), variant("Decimals + disclosure", new UI.SliderNumberRow({ label: "Pan:", min: -1, max: 1, step: 0.01, decimals: 2, value: 0.25, disclosure: { onClick: () => report("Disclosure") }, ...events }).el)] },
    { name: "TopbarFeatures", render: () => {
        // Use the real document/engine, including undoable metadata edits.
        const doc = new SongDocument(); doc.displayBrowserUrl = false;
        const features = new TopbarFeatures(doc), controls = container(features.song, features.scope, features.meter);
        controls.className = "cb-gallery-topbar";
        doc.notifier.watch(() => report({ name: doc.song.name, author: doc.song.author }));
        features.song.addEventListener("focusout", () => doc.notifier.notifyWatchers());
        const populated = action("Set long metadata", () => { doc.song.name = long.slice(0, 64); doc.song.author = "Component gallery author"; doc.notifier.changed(); doc.notifier.notifyWatchers(); });
        const empty = action("Clear metadata", () => { doc.song.name = ""; doc.song.author = ""; doc.notifier.changed(); doc.notifier.notifyWatchers(); });
        const levels = [0, 0.5, 1].map(peak => action("Scope / meter " + peak, () => {
            const data = doc.synth.visualization;
            for(let i = 0; i < data.left.length; i++) { data.left[i] = peak * Math.sin(i * 0.08); data.right[i] = peak * 0.5 * Math.sin(i * 0.08 + 0.4); }
            data.peakLeft = peak; data.peakRight = peak * 0.5;
            report({ fixturePeak: peak });
        }));
        return [variant("Editable metadata / public visualization data fixtures (min, mid, max)", container(controls, populated, empty, ...levels), { afterMount: () => { void doc.synth.ready.catch(error => { throw error; }); }, dispose: () => { features.dispose(); doc.dispose(); } })];
    } },
];

const cleanups: (() => void)[] = [];
const root = document.querySelector("#gallery-root")!;
for (const entry of registry) {
    const section = document.createElement("section"); section.className = "cb-gallery-component"; section.dataset.component = entry.name;
    const title = document.createElement("h2"); title.textContent = entry.name;
    const output = document.createElement("output"); output.className = "cb-gallery-status"; output.setAttribute("aria-live", "polite"); output.value = "Ready: interact with a variant";
    const cards = container(); cards.className = "cb-gallery-pages";
    section.append(title, output, cards); root.append(section);
    const variants = entry.render();
    for (const v of variants) {
        const card = document.createElement("section"); card.className = "cb-gallery-card"; card.dataset.variant = v.name;
        const label = document.createElement("h3"); label.textContent = v.name;
        const frame = container(v.el);
        if (["Box", "CheckboxRow", "DisclosureButton", "Divider", "InstrumentDropdown", "PanelRow", "SectionHeader", "SelectRow", "SectionBox", "SequenceLane", "SequenceLaneHeader", "Slider", "SliderRow", "SliderNumberRow"].includes(entry.name)) frame.className = "cb-instrument-column";
        const surface = container(frame); surface.className = "beepboxEditor cb-ui-root cb-gallery-surface";
        card.append(label, surface); cards.append(card); if(v.dispose)cleanups.push(v.dispose);
    }
    for (const v of variants) v.afterMount?.();
}
status.value = "All " + registry.length + " UI files. Hover or Tab to inspect native states; click menus and dialogs to open.";
window.addEventListener("pagehide", () => cleanups.forEach(dispose => dispose()));
document.documentElement.dataset.galleryReady = "true";
