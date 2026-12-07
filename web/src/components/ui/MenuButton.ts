import { PopupMenu, type PopupMenuEntry } from "./PopupMenu";
import { html } from "../shell/html";
import { createIcon, type UiIconName } from "./icons";

export interface MenuButtonOptions {
	icon: UiIconName;
	label: string;
    entries?: () => readonly PopupMenuEntry[];
    menuWidth?: number;
    showCheckColumn?: boolean;
	onClick?: (e: MouseEvent) => void;
}

export class MenuButton {
	public readonly el: HTMLButtonElement;
    private menu?: PopupMenu;

	constructor(options: MenuButtonOptions) {
		this.el = html.button(
			{
				variant: "menu", type: "button",
				className: "cb-menu-btn cb-ui-focus",
				"aria-label": options.label,
			},
			[
				html.div({ className: "cb-menu-btn__icon" }, [createIcon(options.icon, 26)]),
				html.div({ className: "cb-menu-btn__label" }, [html.text(options.label)]),
			],
		);
        if(options.entries){
            this.el.setAttribute("aria-haspopup","menu");
            this.el.setAttribute("aria-expanded","false");
            const open=()=>{this.menu=new PopupMenu({entries:options.entries!(),width:options.menuWidth,variant:"top",showCheckColumn:options.showCheckColumn});this.menu.openAt(this.el);};
            this.el.addEventListener("click",open);
            this.el.addEventListener("keydown",event=>{if(event.key==="ArrowDown"){event.preventDefault();open();}});
        }
		if (options.onClick) {
			this.el.addEventListener("click", options.onClick);
		}
	}

    public dispose(): void {this.menu?.close();}
}
