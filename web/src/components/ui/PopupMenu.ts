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
	  }
	| {
			kind: "submenu";
			id: string;
			label: string;
			entries: ReadonlyArray<PopupMenuEntry>;
	  };

type Choice = Extract<PopupMenuEntry, { kind: "item" | "submenu" }>;

/** How long another row must stay hovered before it replaces an open submenu, so a diagonal move toward the submenu keeps it open. */
const SUBMENU_SWITCH_DELAY = 300;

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
	private readonly entryByButton = new Map<HTMLButtonElement, Choice>();
	private activeIndex = -1;
	private readonly initialId?: string;
	private isOpen = false;
	private anchorEl: HTMLElement | null = null;
	private readonly top: boolean;
	private readonly onClose?: () => void;
	private readonly options: PopupMenuOptions;
	private parentMenu: PopupMenu | null = null;
	private submenu: PopupMenu | null = null;
	private submenuButton: HTMLButtonElement | null = null;
	private submenuScrollTop = 0;
	private switchTimer = 0;

	constructor(options: PopupMenuOptions) {
		this.options = options;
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
				if (entry.kind === "item" && entry.checked) {
					check.appendChild(createIcon("check", 12));
				}
				children.push(check);
			}
			if (entry.kind === "item" && entry.icon) {
				children.push(html.span({ className: "cb-popup-menu__icon" }, [createIcon(entry.icon, 16)]));
			}
			children.push(html.span({ className: "cb-popup-menu__label" }, [html.text(entry.label)]));

			if (entry.kind === "submenu") children.push(html.span({className:"cb-popup-menu__shortcut cb-popup-menu__arrow", "aria-hidden":"true"}, [html.text("\u25b8")]));
			else if (entry.shortcut) children.push(html.span({className:"cb-popup-menu__shortcut"}, [html.text(entry.shortcut)]));
			const checked = entry.kind === "item" ? entry.checked : undefined;
			const btn = html.button(
				{
					variant: "menu-item", type: "button",
					className: "cb-popup-menu__item",
					"data-menu-id": entry.id,
					role: checked !== undefined ? "menuitemcheckbox" : "menuitem",
					"aria-checked": checked !== undefined ? (checked ? "true" : "false") : "",
				},
				children,
			);
			if (entry.kind === "submenu") { btn.setAttribute("aria-haspopup", "menu"); btn.setAttribute("aria-expanded", "false"); }
			btn.disabled = entry.kind === "item" && (entry.disabled ?? false);
			if (btn.disabled && !this.top) { btn.style.opacity = "0.4"; btn.style.cursor = "default"; }
			const idx = this.itemButtons.length;
			btn.addEventListener("mouseenter", () => this.hover(idx));
			btn.addEventListener("click", (e) => {
				e.stopPropagation();
				this.pick(btn);
			});
			this.itemButtons.push(btn);
			this.entryByButton.set(btn, entry);
			this.el.appendChild(btn);
		}

		this.el.addEventListener("keydown", this.onKeyDown);
		this.el.addEventListener("mouseenter", () => this.keepOpen());
		this.el.addEventListener("scroll", () => { if (this.submenu && this.el.scrollTop !== this.submenuScrollTop) this.closeSubmenu(); });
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
		this.activateFirst();
	}

	public close(): void {
		if (!this.isOpen) return;
		this.isOpen = false;
		this.closeSubmenu();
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

	private activate(index: number): void {
		if (index < 0) return;
		this.closeSubmenu();
		this.setActiveIndex(index);
		this.itemButtons[index].scrollIntoView({block:"nearest"});
	}

	private activateFirst(): void {
		const current = this.itemButtons.findIndex(b => b.dataset.menuId === this.initialId && !b.disabled);
		this.setActiveIndex(current >= 0 ? current : this.itemButtons.findIndex(b => !b.disabled));
	}

	private move(direction: number): void {
		const count = this.itemButtons.length;
		const from = this.activeIndex < 0 && direction < 0 ? 0 : this.activeIndex;
		for (let step = 1; step <= count; step++) {
			const i = (from + direction * step + count * step) % count;
			if (!this.itemButtons[i].disabled) { this.activate(i); break; }
		}
	}

	private root(): PopupMenu {
		return this.parentMenu?.root() ?? this;
	}

	private deepest(): PopupMenu {
		return this.submenu?.deepest() ?? this;
	}

	private contains(target: Node): boolean {
		return this.el.contains(target) || (this.submenu?.contains(target) ?? false);
	}

	private cancelSwitch(): void {
		window.clearTimeout(this.switchTimer);
		this.switchTimer = 0;
	}

	/** The pointer reached this submenu: no pending switch above may close it. */
	private keepOpen(): void {
		for (let menu: PopupMenu = this; menu.parentMenu; menu = menu.parentMenu) {
			const parent = menu.parentMenu;
			parent.cancelSwitch();
			parent.setActiveIndex(parent.itemButtons.indexOf(parent.submenuButton!));
		}
	}

	private hover(index: number): void {
		const button = this.itemButtons[index];
		// Keys follow the pointer between a menu and its submenu.
		if (this.parentMenu || this.submenu) this.el.focus({preventScroll:true});
		this.setActiveIndex(index);
		this.cancelSwitch();
		if (!this.submenu) this.openSubmenu(button);
		else if (this.submenuButton !== button) this.switchTimer = window.setTimeout(() => this.openSubmenu(button), SUBMENU_SWITCH_DELAY);
		else this.submenu.setActiveIndex(-1);
	}

	/** Shows the submenu of this row, or just closes the open one if the row has none. */
	private openSubmenu(button: HTMLButtonElement): void {
		if (this.submenuButton === button) { this.cancelSwitch(); return; }
		this.closeSubmenu();
		const entry = this.entryByButton.get(button);
		if (entry?.kind !== "submenu") return;
		const menu = new PopupMenu({...this.options, entries: entry.entries, initialId: undefined, onClose: undefined});
		menu.parentMenu = this;
		menu.el.setAttribute("aria-label", entry.label);
		for (const token of ["--accent", "--accent-dim"]) menu.el.style.setProperty(token, this.el.style.getPropertyValue(token));
		this.submenu = menu;
		this.submenuButton = button;
		this.submenuScrollTop = this.el.scrollTop;
		button.classList.add("cb-popup-menu__item--open");
		button.setAttribute("aria-expanded", "true");

		// Measured with the whole window available, then placed beside the parent row.
		menu.el.style.setProperty("--menu-top", "4px");
		menu.el.style.left = "0px";
		menu.el.style.top = "0px";
		document.body.appendChild(menu.el);
		const parentRect = this.el.getBoundingClientRect();
		const size = menu.el.getBoundingClientRect();
		const overlap = parseFloat(getComputedStyle(menu.el).getPropertyValue("--submenu-overlap")) || 0;
		let x = parentRect.right - overlap;
		if (x + size.width > window.innerWidth - 4) x = Math.max(4, parentRect.left - size.width + overlap);
		const y = button.getBoundingClientRect().top - (menu.itemButtons[0]?.offsetTop ?? 0);
		menu.el.style.left = `${Math.round(x)}px`;
		menu.el.style.top = `${Math.round(Math.max(4, Math.min(y, window.innerHeight - size.height - 4)))}px`;
	}

	private closeSubmenu(): void {
		this.cancelSwitch();
		if (!this.submenu) return;
		this.submenu.closeSubmenu();
		this.submenu.el.remove();
		this.submenu = null;
		this.submenuButton?.classList.remove("cb-popup-menu__item--open");
		this.submenuButton?.setAttribute("aria-expanded", "false");
		this.submenuButton = null;
	}

	private enterSubmenu(button: HTMLButtonElement): void {
		this.setActiveIndex(this.itemButtons.indexOf(button));
		this.openSubmenu(button);
		this.submenu?.el.focus({preventScroll:true});
		this.submenu?.activateFirst();
	}

	/** Closes this submenu only and returns the keys to its parent. */
	private leaveSubmenu(): void {
		const parent = this.parentMenu!;
		const index = parent.itemButtons.indexOf(parent.submenuButton!);
		parent.closeSubmenu();
		parent.setActiveIndex(index);
		parent.el.focus({preventScroll:true});
	}

	private pick(btn: HTMLButtonElement, byKeyboard = false): void {
		if (btn.disabled) return;
		const entry = this.entryByButton.get(btn);
		if (entry?.kind === "submenu") {
			if (byKeyboard) this.enterSubmenu(btn);
			else this.openSubmenu(btn);
			return;
		}
		this.root().close();
		entry?.onSelect?.();
	}

	private onDocPointerDown = (e: PointerEvent): void => {
		const target = e.target as Node | null;
		if (target && (this.contains(target) || this.anchorEl?.contains(target))) return;
		this.close();
	};

	private onDocKeyDown = (e: KeyboardEvent): void => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			const deepest = this.deepest();
			if (deepest.parentMenu) deepest.leaveSubmenu();
			else this.close();
		}
	};

	private onKeyDown = (e: KeyboardEvent): void => {
		if (e.key === "Tab") { this.root().close(); return; }
		if (!this.itemButtons.length) return;
		const active = this.itemButtons[this.activeIndex];
		if (e.key === "ArrowDown") {
			e.preventDefault();
			this.move(1);
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			this.move(-1);
		} else if (e.key === "ArrowRight") {
			e.preventDefault();
			if (active && this.entryByButton.get(active)?.kind === "submenu") this.enterSubmenu(active);
		} else if (e.key === "ArrowLeft") {
			e.preventDefault();
			if (this.submenu) this.closeSubmenu();
			else if (this.parentMenu) this.leaveSubmenu();
		} else if (e.key === "Home") {
			e.preventDefault();
			const current = this.itemButtons.findIndex(b => b.dataset.menuId === this.initialId && !b.disabled);
			this.activate(current >= 0 ? current : this.itemButtons.findIndex(b => !b.disabled));
		} else if (e.key === "End") {
			e.preventDefault();
			this.activate(this.itemButtons.map(b => !b.disabled).lastIndexOf(true));
		} else if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			if (active) this.pick(active, true);
		}
	};
}
