import { useId, useLayoutEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";

export interface OverlayProps {
  children: ReactNode;
  closeLabel?: string;
  description?: ReactNode;
  footer?: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  open: boolean;
  placement?: "center" | "left" | "right";
  size?: "sm" | "md" | "lg";
  title: ReactNode;
}

const stack: HTMLElement[] = [];
const focusableSelector = 'a[href],button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex]:not([tabindex="-1"])';

/** Body portal with scroll containment, nested focus trap, Escape and focus return. */
export function Overlay({ children, closeLabel = "Close", description, footer, initialFocusRef, onClose, open, placement = "center", size = "md", title }: OverlayProps) {
  const titleId = useId();
  const descriptionId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!open || !root || !panel) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const siblings = Array.from(document.body.children).filter((node): node is HTMLElement => node instanceof HTMLElement && node !== root);
    const previousInert = siblings.map((node) => ({ node, inert: node.inert }));
    siblings.forEach((node) => { node.inert = true; });
    document.body.style.overflow = "hidden";
    stack.push(root);
    const focusables = () => Array.from(panel.querySelectorAll<HTMLElement>(focusableSelector)).filter((element) => !element.closest("[inert]") && element.getClientRects().length > 0);
    (initialFocusRef?.current ?? focusables()[0] ?? panel).focus({ preventScroll: true });

    const keydown = (event: KeyboardEvent) => {
      if (stack.at(-1) !== root) return;
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) { event.preventDefault(); panel.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    const focusin = (event: FocusEvent) => {
      if (stack.at(-1) === root && !panel.contains(event.target as Node)) (focusables()[0] ?? panel).focus();
    };
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("focusin", focusin);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focusin);
      const index = stack.indexOf(root);
      if (index !== -1) stack.splice(index, 1);
      previousInert.forEach(({ node, inert }) => { node.inert = inert; });
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected && !previousFocus.closest("[inert]")) previousFocus.focus({ preventScroll: true });
    };
  }, [initialFocusRef, open]);

  if (!open || typeof document === "undefined") return null;
  const centered = placement === "center";
  return createPortal(
    <div className={`scalyns-overlay-root ${centered ? "items-center justify-center p-3 sm:p-4" : placement === "left" ? "justify-start" : "justify-end"}`} ref={rootRef}>
      <div aria-hidden="true" className="absolute inset-0 bg-slate-950/40" onClick={onClose} />
      <section
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className={`scalyns-overlay-panel w-full ${size === "sm" ? "max-w-sm" : size === "lg" ? "max-w-5xl" : "max-w-xl"} ${centered ? "rounded-2xl border border-surface-border" : "h-full !max-h-full"}`}
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-surface-border px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight" id={titleId}>{title}</h2>
            {description ? <div className="mt-1 text-sm text-text-muted" id={descriptionId}>{description}</div> : null}
          </div>
          <button aria-label={closeLabel} className="shrink-0 rounded-lg border border-surface-border px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus" onClick={onClose} type="button">{closeLabel}</button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
        {footer ? <footer className="shrink-0 border-t border-surface-border px-5 py-4">{footer}</footer> : null}
      </section>
    </div>,
    document.body,
  );
}
