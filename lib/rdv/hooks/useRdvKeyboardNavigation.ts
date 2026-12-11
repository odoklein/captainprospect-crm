"use client";

import { useEffect } from "react";

interface UseRdvKeyboardNavigationParams<T extends { id: string }> {
  panelOpen: boolean;
  selectedMeetingId: string | null;
  meetings: T[];
  closePanel: () => void;
  openPanel: (meeting: T, allMeetings: T[]) => void;
  /**
   * Return false to keep the current RDV open (unsaved edits in the panel).
   * Called on ArrowUp / ArrowDown and on Escape. Defaults to always allowed.
   */
  canLeave?: () => boolean;
  /** Called when a key was ignored because canLeave() returned false. */
  onBlocked?: () => void;
}

/**
 * Keys typed in a field, a list box, a menu or a popover belong to that
 * control: ArrowDown in a select or a date field must never switch RDV, and
 * Escape in an open dropdown closes the dropdown, not the panel.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return !!target.closest(
    '[role="listbox"], [role="menu"], [role="combobox"], [role="option"], [role="menuitem"], [role="grid"], [role="spinbutton"], [role="slider"], [aria-haspopup="listbox"], [aria-haspopup="menu"], [contenteditable="true"]',
  );
}

export function useRdvKeyboardNavigation<T extends { id: string }>({
  panelOpen,
  selectedMeetingId,
  meetings,
  closePanel,
  openPanel,
  canLeave,
  onBlocked,
}: UseRdvKeyboardNavigationParams<T>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !panelOpen) return;
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      if (canLeave && !canLeave()) {
        onBlocked?.();
        return;
      }
      closePanel();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closePanel, panelOpen, canLeave, onBlocked]);

  useEffect(() => {
    if (!panelOpen || !selectedMeetingId) return;

    const onNavigate = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (isTypingTarget(event.target)) return;

      const currentIndex = meetings.findIndex((meeting) => meeting.id === selectedMeetingId);
      if (currentIndex === -1) return;

      const nextIndex =
        event.key === "ArrowDown"
          ? Math.min(meetings.length - 1, currentIndex + 1)
          : Math.max(0, currentIndex - 1);

      if (nextIndex === currentIndex) return;

      event.preventDefault();
      if (canLeave && !canLeave()) {
        onBlocked?.();
        return;
      }
      openPanel(meetings[nextIndex], meetings);
    };

    window.addEventListener("keydown", onNavigate);
    return () => window.removeEventListener("keydown", onNavigate);
  }, [meetings, openPanel, panelOpen, selectedMeetingId, canLeave, onBlocked]);
}
