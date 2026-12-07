// MIT. Escape hatch for controls that cannot use the descriptor widgets. No production uses.
import type { ParamDescriptor } from "../../model/devices";
import type { SongDocument } from "../../document/SongDocument";
export const customWidgets: Readonly<Record<string, (param: ParamDescriptor, doc: SongDocument) => HTMLElement>> = {};
