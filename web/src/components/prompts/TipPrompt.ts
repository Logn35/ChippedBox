// MIT. Help text for a labelled setting, worded as in BeepBox's TipPrompt.
import type { SongDocument } from "../../document/SongDocument";
import { html } from "../shell/html";
import { createIcon } from "../ui";
import type { Prompt } from "./Prompt";

const {button, div, text} = html;

const TIPS = {
    pitchShift: {title: "Pitch Shift", paragraphs: [
        "This setting makes instruments play higher or lower pitches than the ones displayed in the pattern editor. Be careful that you don't confuse yourself!",
        "You can combine this with envelopes to bend pitch over time, or play multiple simultaneous instruments with different pitch shifts for interesting layered sounds.",
        "The intervals created by this setting are in \"just intonation\" which means they stay in phase with the original pitch instead of shifting in and out of phase over time. If you want the shifting, add the detune effect!",
    ]},
    detune: {title: "Detune", paragraphs: [
        "This setting slightly adjusts the frequency of notes played by the instrument. You can use a little bit to add a pleasing shifting sound similar to the \"unison\" feature when combined with other instruments. If you use too much, then the instrument may sound unpleasantly out-of-tune.",
    ]},
} as const;

export type TipName = keyof typeof TIPS;

/** Help pop-up for a setting. Reuses the About pop-up's shared prompt pieces (close button, title, message); closing goes back in history like BeepBox's tips. */
export class TipPrompt implements Prompt {
    private readonly _closeButton: HTMLButtonElement = button({variant: "prompt-close", className: "cb-export__close cb-ui-focus", "aria-label": "Close"}, [createIcon("close", 12)]);
    public readonly container: HTMLDivElement;

    constructor(private readonly _doc: SongDocument, name: TipName) {
        const tip = TIPS[name];
        this.container = div({className: "prompt cb-export cb-about", "aria-label": tip.title}, [
            this._closeButton,
            div({className: "cb-about__title"}, [text(tip.title)]),
            ...tip.paragraphs.map(paragraph => div({className: "cb-about__message"}, [text(paragraph)])),
        ]);
        this._closeButton.addEventListener("click", this._close);
    }

    private _close = (): void => {
        this._doc.undo();
    };

    public cleanUp = (): void => {
        this._closeButton.removeEventListener("click", this._close);
    };
}
