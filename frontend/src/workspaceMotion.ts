import { useEffect, useLayoutEffect, useRef } from "react";

/** One delegated listener per workspace; native scrolling remains authoritative. */
export function useWorkspaceMotion() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pulse = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("button") : null;
      if (!target || target.disabled || reduced.matches) return;
      target.animate([{ scale: "1" }, { scale: ".97" }, { scale: "1" }], { duration: 180 });
    };
    const elastic = (event: WheelEvent) => {
      if (reduced.matches || !(event.target instanceof Element)) return;
      const target = event.target.closest<HTMLElement>(".table-scroll, .sidebar, .message-list");
      if (!target) return;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      const delta = horizontal ? event.deltaX : event.deltaY;
      const position = horizontal ? target.scrollLeft : target.scrollTop;
      const maximum = horizontal ? target.scrollWidth - target.clientWidth : target.scrollHeight - target.clientHeight;
      if (maximum <= 0 || !((position <= 0 && delta < 0) || (position >= maximum - 1 && delta > 0))) return;
      if (target.getAnimations().length) return;
      const offset = Math.sign(delta) * -Math.min(Math.abs(delta) * .12, 10);
      target.animate([{ translate: "0 0" }, { translate: horizontal ? `${offset}px 0` : `0 ${offset}px` }, { translate: "0 0" }], { duration: 280, easing: "cubic-bezier(.22,.8,.3,1)" });
    };
    let touchOrigin: { x: number; y: number } | null = null;
    const touchStart = (event: TouchEvent) => {
      touchOrigin = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    };
    const touchEnd = (event: TouchEvent) => {
      const origin = touchOrigin;
      touchOrigin = null;
      if (!origin || reduced.matches || !(event.target instanceof Element)) return;
      const target = event.target.closest<HTMLElement>(".table-scroll, .sidebar, .message-list");
      const touch = event.changedTouches[0];
      if (!target || !touch || target.getAnimations().length) return;
      const x = touch.clientX - origin.x;
      const y = touch.clientY - origin.y;
      const horizontal = Math.abs(x) > Math.abs(y);
      const distance = horizontal ? x : y;
      const position = horizontal ? target.scrollLeft : target.scrollTop;
      const maximum = horizontal ? target.scrollWidth - target.clientWidth : target.scrollHeight - target.clientHeight;
      if (maximum <= 0 || !((position <= 0 && distance > 0) || (position >= maximum - 1 && distance < 0))) return;
      const offset = Math.sign(distance) * Math.min(Math.abs(distance) * .12, 10);
      target.animate([{ translate: horizontal ? `${offset}px 0` : `0 ${offset}px` }, { translate: "0 0" }], { duration: 280, easing: "cubic-bezier(.22,.8,.3,1)" });
    };
    // Existing dialogs share a focus boundary, including asynchronously opened previews.
    let active: HTMLElement | null = null;
    let previous: HTMLElement | null = null;
    const backgrounds = new Map<HTMLElement, boolean>();
    const restoreBackground = () => {
      backgrounds.forEach((wasInert, node) => { node.inert = wasInert; });
      backgrounds.clear();
    };
    const syncDialog = () => {
      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
      const next = dialogs[dialogs.length - 1] ?? null;
      if (next === active) return;
      restoreBackground();
      if (next) {
        previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        active = next;
        next.tabIndex = -1;
        // Inert sibling branches, including dialogs nested inside a page view.
        let branch: HTMLElement = next;
        while (branch.parentElement && branch.parentElement !== document.body) {
          for (const sibling of branch.parentElement.children) {
            if (sibling instanceof HTMLElement && sibling !== branch) {
              backgrounds.set(sibling, sibling.inert);
              sibling.inert = true;
            }
          }
          branch = branch.parentElement;
        }
        (next.querySelector<HTMLElement>("button, input, select, textarea") ?? next).focus();
      } else {
        active = null;
        if (previous?.isConnected) previous.focus();
      }
      document.body.style.overflow = next ? "hidden" : "";
    };
    const trap = (event: KeyboardEvent) => {
      if (!active || event.key !== "Tab") return;
      const items = [...active.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]')].filter((node) => node.getClientRects().length);
      const first = items[0] ?? active;
      const last = items[items.length - 1] ?? active;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === active)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === active)) { event.preventDefault(); first.focus(); }
    };
    const observer = new MutationObserver(syncDialog);
    observer.observe(document.body, { childList: true, subtree: true });
    const invalid = (event: Event) => {
      if (!reduced.matches && event.target instanceof HTMLElement) {
        event.target.animate([{ translate: "0" }, { translate: "-4px" }, { translate: "4px" }, { translate: "0" }], { duration: 180 });
      }
    };
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("click", pulse);
    document.addEventListener("wheel", elastic, { passive: true });
    document.addEventListener("touchstart", touchStart, { passive: true });
    document.addEventListener("touchend", touchEnd, { passive: true });
    document.addEventListener("keydown", trap);
    return () => {
      observer.disconnect();
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("click", pulse);
      document.removeEventListener("wheel", elastic);
      document.removeEventListener("touchstart", touchStart);
      document.removeEventListener("touchend", touchEnd);
      document.removeEventListener("keydown", trap);
      restoreBackground();
      document.body.style.overflow = "";
    };
  }, []);
}

export function useTableMotion() {
  const container = useRef<HTMLElement>(null);
  const previous = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const rows = [...(container.current?.querySelectorAll<HTMLElement>("[data-row-id]") ?? [])];
    const positions = new Map(rows.map(row => [row.dataset.rowId!, row.offsetTop]));
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      rows.slice(0, 60).forEach((row, index) => {
        const id = row.dataset.rowId!;
        const before = previous.current.get(id);
        const offset = before === undefined ? 0 : before - positions.get(id)!;
        if (offset) row.animate([{ translate: `0 ${offset}px` }, { translate: "0 0" }], { duration: 190, easing: "ease-out" });
        else if (before === undefined && index < 12) row.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 160, delay: index * 22, fill: "backwards" });
      });
    }
    previous.current = positions;
  });
  return container;
}

export function useNavigationPill(view: string, collapsed: boolean) {
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const container = nav.current;
    if (!container) return;
    const update = () => {
      const active = container.querySelector<HTMLElement>('[aria-current="page"]');
      container.style.setProperty("--pill-top", `${active?.offsetTop ?? 0}px`);
      container.style.setProperty("--pill-height", `${active?.offsetHeight ?? 0}px`);
      container.style.setProperty("--pill-visible", active ? "1" : "0");
    };
    const observer = new ResizeObserver(update);
    observer.observe(container);
    update();
    return () => observer.disconnect();
  }, [view, collapsed]);
  return nav;
}
