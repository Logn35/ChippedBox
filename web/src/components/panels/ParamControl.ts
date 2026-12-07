// MIT. Widget lookup is by descriptor hint, independent of instrument type.
import { type ParamDescriptor } from "../../model/devices";
export type ParamWidgetFactory = (param: ParamDescriptor) => HTMLElement;
export function generateParamControls(params: readonly ParamDescriptor[], widgets: Readonly<Record<string, ParamWidgetFactory>>): HTMLElement[] {
    return params.map(param => {
        const factory = widgets[param.widget];
        if (!factory) throw new Error(`Unregistered parameter widget: ${param.widget}`);
        return factory(param);
    });
}
