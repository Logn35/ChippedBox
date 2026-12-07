import { createIcon } from "../ui";
import { html } from "../shell/html";
import type { Prompt } from "./Prompt";

/** Temporary About pop-up (docs/design/handoff-about-popup.md). Opening and closing never touch the song or history. */
export class AboutPrompt implements Prompt {
    public readonly container: HTMLDivElement;
    private readonly close: HTMLButtonElement;
    constructor(private readonly onClose: () => void) {
        const {div, button, text, element} = html;
        this.close = button({variant: "prompt-close", className: "cb-export__close cb-ui-focus", "aria-label": "Close"}, [createIcon("close", 12)]);
        this.close.onclick = () => this.onClose();
        const link = element("a", {href: "https://lognes.net", target: "_blank", rel: "noopener noreferrer", className: "cb-about__link"}, [text("Lognes")]);
        // Patch notes (handoff-changelog.md §4): same tab; the offline build carries the page inline.
        const notes = element("a", {href: "changelog.html", className: "cb-about__link"}, [text("Patch notes")]);
        notes.onclick = event => {
            const inlined = (globalThis as unknown as {__chippedboxAssets?: Record<string, string>}).__chippedboxAssets?.["changelog.html"];
            if (!inlined) return;
            event.preventDefault();
            void fetch(inlined).then(r => r.blob()).then(blob => { location.href = URL.createObjectURL(new Blob([blob], {type: "text/html"})); });
        };
        this.container = div({className: "prompt cb-export cb-about", "aria-label": "About"}, [
            this.close,
            div({className: "cb-about__title"}, [text("ChippedBox (ALPHA)")]),
            div({className: "cb-about__developer"}, [text("Developed by "), link]),
            div({className: "cb-about__message"}, [text("I'll write this out properly later but if you found this, this is a pretty early version of a beepbox mod I'm working on, It's missing a lot of stuff right now so come back later and stuff.")]),
            div({className: "cb-about__notes"}, [notes]),
        ]);
        this.container.addEventListener("keydown", this.onKey);
    }
    public dismiss = (): void => this.onClose();
    private onKey = (event: KeyboardEvent): void => {
        if (event.key !== "Escape") return;
        event.preventDefault(); event.stopPropagation();
        this.onClose();
    };
    public cleanUp(): void {
        this.close.onclick = null;
        this.container.removeEventListener("keydown", this.onKey);
    }
}
