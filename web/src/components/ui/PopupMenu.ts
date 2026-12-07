import { html } from "../shell/html";
import { createIcon, type UiIconName } from "./icons";

export type PopupMenuEntry =
	| { kind: "divider" }
	| {
			kind: "heading";
			label: string;
			large?: boolean;
	  }
	| {
			kind: "item";
			id: string;
			label: string;
			shortcut?: string;
            action?: boolean;
			checked?: boolean;
			disabled?: boolean;
			icon?: UiIconName;
			onSelect?: () => void;
	  };

export interface PopupMenuOptions {
	entries: ReadonlyArray<PopupMenuEntry>;
	width?: number;
	variant?: "default" | "accent" | "legacy-accent" | "top";
	showCheckColumn?: boolean;
	initialId?: string;
	onClose?: () => void;
}

export class PopupMenu {
	public readonly el: HTMLDivElement;
	private static current: PopupMenu | null = null;
	private triggerEl: HTMLElement | null = null;
	private readonly itemButtons: HTMLButtonElement[] = [];
	private readonly entryByButton = new Map<HTMLButtonElement, Extract<PopupMenuEntry, { kind: "item" }>>();
	private activeIndex = -1;
	private readonly initialId?: string;
	private isOpen = false;
	private anchorEl: HTMLElement | null = null;
	private readonly top: boolean;
	private readonly onClose?: () => void;

	constructor(options: PopupMenuOptions) {
		this.onClose = options.onClose;
		this.initialId = options.initialId;
		this.top = options.variant === "top";
		const hasCheckColumn =
			options.showCheckColumn ?? options.entries.some((e) => e.kind === "item" && e.checked !== undefined);

		this.el = html.div({
			className: `cb-popup-menu${options.variant === "accent" ? " cb-popup-menu--accent" : options.variant === "legacy-accent" ? " cb-popup-menu--legacy-accent" : this.top ? " cb-popup-menu--top" : ""}${hasCheckColumn ? " cb-popup-menu--checks" : ""}`,
			role: "menu",
			tabIndex: -1,
		});
		this.el.style.width = `${options.width ?? 260}px`;

		for (const entry of options.entries) {
			if (entry.kind === "divider") { this.el.appendChild(html.div({className:"cb-popup-menu__divider",role:"separator"})); continue; }
			if (entry.kind === "heading") {
				if (this.top && this.el.childElementCount && this.el.lastElementChild?.getAttribute("role") !== "separator") this.el.appendChild(html.div({className:"cb-popup-menu__divider",role:"separator"}));
				const heading = html.div(
					{
						className: `cb-popup-menu__heading${entry.large ? " cb-popup-menu__heading--lg" : ""}`,
						role: "presentation",
					},
					[html.text(entry.label)],
				);
				this.el.appendChild(heading);
				continue;
			}

			const children: Node[] = [];
			if (hasCheckColumn) {
				const check = html.span({ className: "cb-popup-menu__check" });
				if (entry.checked) {
					check.appendChild(createIcon("check", 12));
				}
				children.push(check);
			}
			if (entry.icon) {
				children.push(html.span({ className: "cb-popup-menu__icon" }, [createIcon(entry.icon, 16)]));
			}
			children.push(html.span({ className: "cb-popup-menu__label" }, [html.text(entry.label)]));

			if (entry.shortcut) children.push(html.span({className:"cb-popup-menu__shortcut"}, [html.text(entry.shortcut)]));
			const btn = html.button(
				{
					variant: "menu-item", type: "button",
					className: "cb-popup-menu__item",
					"data-menu-id": entry.id,
					role: entry.checked !== undefined ? "menuitemcheckbox" : "menuitem",
					"aria-checked": entry.checked !== undefined ? (entry.checked ? "true" : "false") : "",
				},
				children,
			);
			btn.disabled = entry.disabled ?? false;
			if (btn.disabled && !this.top) { btn.style.opacity = "0.4"; btn.style.cursor = "default"; }
			const idx = this.itemButtons.length;
			btn.addEventListener("mouseenter", () => this.setActiveIndex(idx));
			btn.addEventListener("click", (e) => {
				e.stopPropagation();
				this.pick(btn);
			});
			this.itemButtons.push(btn);
			this.entryByButton.set(btn, entry);
			this.el.appendChild(btn);
		}

		this.el.addEventListener("keydown", this.onKeyDown);
	}

	public openAt(anchor: HTMLElement): void {
		const previous = PopupMenu.current;
		if (previous?.anchorEl === anchor) { previous.close(); return; }
		previous?.close();
		PopupMenu.current = this;
		this.triggerEl = anchor.matches("button") ? anchor : anchor.querySelector<HTMLElement>("button");
		this.triggerEl?.classList.add("cb-dropdown-open");
		this.triggerEl?.setAttribute("aria-expanded", "true");
		const rect = anchor.getBoundingClientRect();
		this.anchorEl = anchor;
		if (this.el.classList.contains("cb-popup-menu--accent")) {
			const style = getComputedStyle(anchor);
			for (const token of ["--accent", "--accent-dim"]) this.el.style.setProperty(token, style.getPropertyValue(token));
		}
		// A dropdown's menu is never narrower than the dropdown it opens from.
		this.el.style.minWidth = `${rect.width}px`;
		this.openAtPoint(rect.left, rect.bottom + (this.top ? 4 : 2));
	}

	public openAtPoint(x: number, y: number): void {
		if (!this.isOpen) {
			document.body.appendChild(this.el);
			this.isOpen = true;
			document.addEventListener("pointerdown", this.onDocPointerDown, true);
			document.addEventListener("keydown", this.onDocKeyDown, true);
		}
		this.el.style.left = `${Math.round(x)}px`;
		this.el.style.top = `${Math.round(y)}px`;

		if(this.top)this.el.style.setProperty("--menu-top",`${Math.round(y)}px`);
		const menuRect = this.el.getBoundingClientRect();
		if (!this.top && this.anchorEl && y + menuRect.height > window.innerHeight - 4) {
			y = Math.max(4, this.anchorEl.getBoundingClientRect().top - menuRect.height - 2);
		}
		const maxX = Math.max(4, window.innerWidth - menuRect.width - 4);
		const maxY = Math.max(4, window.innerHeight - menuRect.height - 4);
		this.el.style.left = `${Math.round(Math.min(Math.max(4, x), maxX))}px`;
		this.el.style.top = `${Math.round(Math.min(Math.max(4, y), maxY))}px`;

		this.el.focus({preventScroll:true});
		if (this.itemButtons.length > 0) {
			const current = this.itemButtons.findIndex(b => b.dataset.menuId === this.initialId && !b.disabled);
			this.setActiveIndex(current >= 0 ? current : this.itemButtons.findIndex(b => !b.disabled));
		}
	}

	public close(): void {
		if (!this.isOpen) return;
		this.isOpen = false;
		if (PopupMenu.current === this) PopupMenu.current = null;
		this.triggerEl?.classList.remove("cb-dropdown-open");
		this.triggerEl?.setAttribute("aria-expanded", "false");
		document.removeEventListener("pointerdown", this.onDocPointerDown, true);
		document.removeEventListener("keydown", this.onDocKeyDown, true);
		this.el.remove();
		this.setActiveIndex(-1);
		(this.anchorEl?.querySelector<HTMLElement>("button") ?? this.anchorEl)?.focus({preventScroll:true});
		this.anchorEl = null;
		this.onClose?.();
	}

	private setActiveIndex(index: number): void {
        if (index >= 0 && this.itemButtons[index]?.disabled) return;
		if (this.activeIndex >= 0 && this.activeIndex < this.itemButtons.length) {
			this.itemButtons[this.activeIndex].classList.remove("cb-popup-menu__item--active");
		}
		this.activeIndex = index;
		if (index >= 0 && index < this.itemButtons.length) {
			this.itemButtons[index].classList.add("cb-popup-menu__item--active");
		}
	}

	private move(direction: number): void {
		for(let step=1;step<=this.itemButtons.length;step++){const i=(this.activeIndex+direction*step+this.itemButtons.length)%this.itemButtons.length;if(!this.itemButtons[i].disabled){this.setActiveIndex(i);this.itemButtons[i].scrollIntoView({block:"nearest"});break;}}
	}

	private pick(btn: HTMLButtonElement): void {
		if (btn.disabled) return;
		const entry = this.entryByButton.get(btn);
		this.close();
		entry?.onSelect?.();
	}

	private onDocPointerDown = (e: PointerEvent): void => {
		const target = e.target as Node | null;
		if (target && (this.el.contains(target) || this.anchorEl?.contains(target))) return;
		this.close();
	};

	private onDocKeyDown = (e: KeyboardEvent): void => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			this.close();
		}
	};

	private onKeyDown = (e: KeyboardEvent): void => {
		if (e.key === "Tab") { this.close(); return; }
		if (!this.itemButtons.length) return;
		if (e.key === "ArrowDown") {
			e.preventDefault();
			this.move(1);
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			this.move(-1);
		} else if (e.key === "Home") {
			e.preventDefault();
			const current = this.itemButtons.findIndex(b => b.dataset.menuId === this.initialId && !b.disabled);
			this.setActiveIndex(current >= 0 ? current : this.itemButtons.findIndex(b => !b.disabled));
		} else if (e.key === "End") {
			e.preventDefault();
			this.setActiveIndex(this.itemButtons.map(b => !b.disabled).lastIndexOf(true));
		} else if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			if (this.activeIndex >= 0) {
				this.pick(this.itemButtons[this.activeIndex]);
			}
		}
	};
}
