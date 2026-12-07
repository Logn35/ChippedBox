import { createIcon } from "../ui";
import { html } from "../shell/html";
import { NEWER_LINK_NOTICE } from "../../model";
import type { Prompt } from "./Prompt";

/**
 * Shown over the blank song when a link from BeepBox 3.0+ (or an old unmarked
 * ChippedBox build) was opened (docs/design/handoff-newer-link-popup.md).
 * Built like the About pop-up: opening and closing never touch the song or history.
 */
export class NewerLinkPrompt implements Prompt {
    public readonly container: HTMLDivElement;
    private readonly close: HTMLButtonElement;
    private readonly ok: HTMLButtonElement;
    constructor(private readonly onClose: () => void) {
        const {div, button, text} = html;
        this.close = button({variant: "prompt-close", className: "cb-export__close cb-ui-focus", "aria-label": "Close"}, [createIcon("close", 12)]);
        this.ok = button({variant: "prompt", className: "cb-ui-focus", type: "button", autofocus: "autofocus"}, [text("OK")]);
        this.close.onclick = this.ok.onclick = () => this.onClose();
        this.container = div({className: "prompt cb-export cb-about cb-about--notice", role: "alertdialog", "aria-label": "Can't open this link"}, [
            this.close,
            div({className: "cb-about__title"}, [text("Can't open this link")]),
            div({className: "cb-about__message"}, [text(NEWER_LINK_NOTICE)]),
            div({className: "cb-about__buttons"}, [this.ok]),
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
        this.close.onclick = this.ok.onclick = null;
        this.container.removeEventListener("keydown", this.onKey);
    }
}
