// MIT. Which key presses belong to a text field rather than to the editor's shortcuts.
// Sliders, buttons and checkboxes are not text entry: shortcuts such as Z (undo) stay live
// right after dragging a slider (as in BeepBox).

/** True when the key press is typing into a text box, select, editable area or open menu. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.closest("textarea, select, [contenteditable=true], [role=menu]") !== null
        || (target instanceof HTMLInputElement && !["checkbox", "radio", "range", "button"].includes(target.type));
}
