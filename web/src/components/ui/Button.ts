/** Every button look is selected by data; layout stays with its caller. */
export type ButtonVariant = "prompt" | "prompt-close" | "footer" | "instrument-tab" | "instrument-action" | "zoom-in" | "zoom-out" | "sample-row" | "dpcm-octave" | "dpcm-preview" | "dpcm-key" | "dpcm-trim" | "sequence-step" | "sequence-header" | "icon" | "disclosure" | "dropdown" | "menu" | "menu-item" | "link";
export function button(attributes: Record<string, string | number> & { variant?: ButtonVariant } = {}, children: Node[] = []): HTMLButtonElement {
    const el = document.createElement("button");
    el.type = "button";
    const { variant = "prompt", ...rest } = attributes;
    for (const [key, value] of Object.entries(rest)) {
        if (key === "style" || key.includes("-")) el.setAttribute(key, String(value));
        else Reflect.set(el, key, value);
    }
    el.dataset.buttonVariant = variant;
    el.classList.add("cb-ui-focus", "cb-button--" + variant);
    const classes: Partial<Record<ButtonVariant,string>> = { "zoom-in":"zoomInButton", "zoom-out":"zoomOutButton", "sequence-step":"cb-seq-lane__step-btn" };
    if(classes[variant])el.classList.add(classes[variant]!);
    el.append(...children);
    return el;
}
