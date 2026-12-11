"use client";

// ============================================
// SINGLE-KEY SHORTCUTS — one switch for the whole SDR space (WCAG 2.1.4).
//
// Keys without a modifier (R V S on the first screen, J K B and Entrée on the
// calling screen, 1 to 9, 0, M, O, S, C and E in the prospect pane) can fire by
// accident with speech input or a stray key. The SDR turns them off in
// Paramètres > Raccourcis; shortcuts with Alt or Ctrl keep working.
//
// Stored per browser. Every listener reads singleKeyShortcutsOn() at key time,
// so a change applies at once without reloading.
// ============================================

import { useSyncExternalStore } from "react";

const KEY = "cp:sdr-single-key-shortcuts";
const EVENT = "cp:sdr-shortcuts-change";

/** On unless the SDR turned them off. Read it inside the keydown handler. */
export function singleKeyShortcutsOn(): boolean {
    if (typeof window === "undefined") return true;
    try {
        return window.localStorage.getItem(KEY) !== "0";
    } catch {
        return true;
    }
}

export function setSingleKeyShortcuts(on: boolean): void {
    try {
        window.localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
        // Private mode: the switch holds for this page only.
    }
    window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void): () => void {
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener("storage", onChange);
    };
}

/** For what is drawn: key hints are hidden while the shortcuts are off. */
export function useSingleKeyShortcuts(): boolean {
    return useSyncExternalStore(subscribe, singleKeyShortcutsOn, () => true);
}
