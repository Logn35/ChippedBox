/** Standard 26 px control row; containers use the shared 30 px cadence. */
export function panelRow<T extends HTMLElement>(element: T): T {
    element.classList.add("cb-panel-row");
    return element;
}
