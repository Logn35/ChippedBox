/** Legacy key codes include Firefox and numeric keypad aliases. Track handles its own keys first. */
export const shortcuts = [
 {codes:[51], action:'rhythm3', alt:true}, {codes:[52], action:'rhythm4', alt:true},
 {codes:[54], action:'rhythm6', alt:true}, {codes:[56], action:'rhythm8', alt:true},
 {codes:[48,49], action:'rhythmFree', alt:true}, {codes:[50], action:'rhythm12', alt:true},
 {codes:[78], action:'nextPattern', modified:true}, {codes:[87], action:'sideways'},
 {codes:[77], action:'mute'}, {codes:[83], action:'solo'},
 {codes:[13], action:'insert'}, {codes:[8], action:'delete'},
 {codes:[70], action:'seekStart'}, {codes:[72], action:'seekBar'}, {codes:[76], action:'songLength'},
 {codes:[32], action:'play'}, {codes:[90], action:'undo', modified:true},
 {codes:[89], action:'redo', modified:true}, {codes:[67], action:'copy', modified:true}, {codes:[88], action:'cut', modified:true},
 {codes:[86], action:'paste', modified:true}, {codes:[219], action:'previous'},
 {codes:[221], action:'next'}, {codes:[189,173,109], action:'down'},
 {codes:[187,61,107], action:'up'},
] as const;
type Action = typeof shortcuts[number]['action'];
export function runShortcut(event: KeyboardEvent, actions: Record<Action, () => void>): void {
 const modified = event.ctrlKey || event.metaKey || event.altKey;
 const entry = shortcuts.find(entry => (entry.codes as readonly number[]).includes(event.keyCode));
 if (!entry) return;
 if ('alt' in entry ? !event.altKey || event.ctrlKey || event.metaKey : event.altKey || (modified && !('modified' in entry && entry.modified))) return;
 actions[entry.action](); event.preventDefault();
}
