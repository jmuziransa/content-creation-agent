"use client";

import { useEffect, type RefObject } from "react";

// Focus management for modal dialogs (audit WE-06).
//
// Both dialogs in the app already had `role="dialog" aria-modal="true"` and an
// Escape handler, which is where most implementations stop. `aria-modal` is a
// promise to assistive technology that everything outside the dialog is inert
// — the keyboard has to behave that way too, or a screen-reader user tabs out
// of the dialog into the page behind it and cannot get back.
//
// This hook keeps the promise: focus moves inside on open, Tab/Shift+Tab wrap
// at the ends, and focus returns to whatever opened the dialog on close.

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])"
].join(",");

export function useFocusTrap(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    if (!active) return;
    const maybeDialog = ref.current;
    if (!maybeDialog) return;
    const dialog: HTMLElement = maybeDialog;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    // "Is this control actually reachable?" — offsetParent is the usual
    // trick, but it is null for any fixed-position element and for
    // display:none subtrees, so it silently drops real controls.
    // getClientRects() answers the actual question.
    const focusables = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => {
        if (!el.getClientRects().length) return false;
        const style = window.getComputedStyle(el);
        return style.visibility !== "hidden" && style.display !== "none";
      });

    // land on the first real control, not the scroll container
    (focusables()[0] || dialog).focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const items = focusables();
      if (!items.length) { e.preventDefault(); dialog.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement as HTMLElement | null;
      if (!e.shiftKey && current === last) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && current === first) { e.preventDefault(); last.focus(); }
      else if (current && !dialog.contains(current)) { e.preventDefault(); first.focus(); }
    }

    dialog.addEventListener("keydown", onKeyDown);
    return () => {
      dialog.removeEventListener("keydown", onKeyDown);
      // returning focus matters for the same reason: without it the user is
      // dropped at the top of the document after closing a row dialog
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus();
    };
  }, [ref, active]);
}
