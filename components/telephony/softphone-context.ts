"use client";

// ============================================
// SOFTPHONE CONTEXT: what the pages read (useSoftphone, useTelLinkHandler…), without the
// phone itself. SoftphoneProvider is only mounted in the calling portals; elsewhere the hooks
// answer "softphone off". Import from here, so a page never downloads the dialer for a hook.
// ============================================

import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import type { TelephonyStatus } from "@/lib/telephony/status";
import { EMPTY_AUDIO_PREFS, type AudioPrefs } from "@/lib/telephony/audio-prefs";
import type { LinePause, LineSettings, LineStatus, PauseReason } from "@/lib/telephony/line-state";

export interface DialTarget {
    phone: string;
    contactId?: string | null;
    companyId?: string | null;
    campaignId?: string | null;
    /** Who is being called, as the SDR knows them ("Marie Durand"). */
    label?: string | null;
    /** Second line ("Acme SAS"). */
    sublabel?: string | null;
    /** Open the outcome (AI summary) by itself when the call ends — Mode auto. */
    showOutcome?: boolean;
}

/** "incoming": a prospect is calling the user's Twilio number, ringing in the browser. */
export type CallPhase = "preparing" | "connecting" | "ringing" | "incoming" | "live" | "ended" | "failed";

export type CallVia = "twilio" | "kavkom";

export interface SoftphoneCall {
    key: number;
    /** Which line carries it. */
    via: CallVia;
    /** The audio is in the CRM (Twilio, or Kavkom's in-CRM phone): mute, keypad and headset work here. */
    inApp: boolean;
    /** outbound: placed from the CRM; inbound: the prospect called the user's number. */
    direction: "outbound" | "inbound";
    target: DialTarget;
    phase: CallPhase;
    callId: string | null;
    startedAt: number;
    answeredAt: number | null;
    endedAt: number | null;
    muted: boolean;
    /** Final status as Twilio reported it to the server (no answer, busy…). */
    outcome: TelephonyStatus | null;
    durationSec: number | null;
    error: string | null;
    /** False when the server refused the number (country, premium rate…): retrying would fail the same way. */
    retryable: boolean;
    /** The SDR is reading its transcript/summary: the ended call stays on screen. */
    pinned: boolean;
}

export interface SoftphoneContextValue {
    /** True when phone links dial from the CRM. */
    enabled: boolean;
    /** The line « Appeler » uses. */
    provider: CallVia | null;
    /** Kavkom: the extension that rings first. */
    extension: string | null;
    /** Kavkom's in-CRM phone: null when not used, else whether it is registered (and why not). */
    kavkomLine: { registered: boolean; error: string | null } | null;
    recording: boolean;
    /** Live transcription + AI summary are on for this agency. */
    transcription: boolean;
    /** A transcript, hence an AI summary, can exist after the call: live transcription or recording. */
    insights: boolean;
    callerId: string | null;
    call: SoftphoneCall | null;
    dial: (target: DialTarget) => boolean;
    hangup: () => void;
    /** Picks up the ringing inbound call. */
    answer: () => void;
    /** Sends the ringing inbound call to voicemail. */
    decline: () => void;
    toggleMute: () => void;
    sendDigit: (digit: string) => void;
    dismiss: () => void;
    /** Keeps the current (ended) call on screen until dismissed. */
    pin: () => void;
    /** Parallel dialer: the SDR's leg in their session's conference (lib/dialer). Independent of `call`. */
    dialerLeg: DialerLeg;
    joinDialer: (sessionId: string) => Promise<boolean>;
    leaveDialer: () => void;
    toggleDialerMute: () => void;
    /** Opens « Réglages audio » (micro, casque, sonnerie, tests). */
    openAudioSettings: () => void;
    audioPrefs: AudioPrefs;
    /** Whether calls to the user's number ring here (lib/telephony/line-state); meaningful when `enabled`. */
    line: LineStatus;
    lineSettings: LineSettings;
    setReceiveCalls: (on: boolean) => Promise<void>;
    /** Voicemail for `minutes`, then the line is on again by itself. */
    pauseLine: (minutes: number, reason?: PauseReason) => Promise<void>;
    /** Calls ring here again (ends a pause, and voicemail mode). */
    resumeLine: () => Promise<void>;
}

export interface DialerLeg {
    state: "idle" | "connecting" | "connected" | "failed";
    sessionId: string | null;
    muted: boolean;
    error: string | null;
}

export const IDLE_LEG: DialerLeg = { state: "idle", sessionId: null, muted: false, error: null };

export const SoftphoneContext = createContext<SoftphoneContextValue | null>(null);

// ── Island slot ───────────────────────────────────────────────────────────
// A page can put its own status in the Island when no call is on (Mode auto:
// « Appel de X dans 3 s », Passer, Arrêter…), and add actions to the outcome.
export interface IslandAction {
    label: string;
    onClick: () => void;
    tone?: "primary" | "success" | "accent" | "ghost";
}
export interface IslandExtra {
    /** Short tag at the start of the pill (« Auto »). */
    tag: string;
    text: string;
    /** Draws a draining ring; `key` restarts it. */
    countdown?: { seconds: number; key: string } | null;
    actions: IslandAction[];
}
export const IslandExtraSetter = createContext<((x: IslandExtra | null) => void) | null>(null);

/** Shows `extra` in the Island while the calling component is mounted (null clears it). */
export function useIslandExtra(extra: IslandExtra | null) {
    const set = useContext(IslandExtraSetter);
    useEffect(() => {
        set?.(extra);
    });
    useEffect(() => () => set?.(null), [set]);
}

// ── Live audio levels ─────────────────────────────────────────────────────
// Twilio emits the microphone (input) and speaker (output) levels every 50 ms.
// They live outside React context so 20 updates a second only re-render the
// components that draw them (the Island's level bars), never the pages.
export interface CallLevels {
    /** The SDR's microphone, 0..1. */
    input: number;
    /** The prospect's voice, 0..1. */
    output: number;
}
const levelListeners = new Set<() => void>();
let levels: CallLevels = { input: 0, output: 0 };
let levelFrame: number | null = null;
export function pushLevels(next: CallLevels) {
    levels = next;
    if (levelFrame !== null) return;
    levelFrame = requestAnimationFrame(() => {
        levelFrame = null;
        levelListeners.forEach((l) => l());
    });
}
export const ZERO_LEVELS: CallLevels = { input: 0, output: 0 };

/** Live microphone / speaker levels of the current call (zero when no call). */
export function useCallLevels(): CallLevels {
    return useSyncExternalStore(
        (cb) => {
            levelListeners.add(cb);
            return () => levelListeners.delete(cb);
        },
        () => levels,
        () => ZERO_LEVELS,
    );
}

export const LIVE_PHASES = new Set<CallPhase>(["preparing", "connecting", "ringing", "incoming", "live"]);

export function isCallActive(call: SoftphoneCall | null): boolean {
    return Boolean(call && LIVE_PHASES.has(call.phase));
}

const DISABLED: SoftphoneContextValue = {
    enabled: false,
    provider: null,
    extension: null,
    kavkomLine: null,
    recording: false,
    transcription: false,
    insights: false,
    callerId: null,
    call: null,
    dial: () => false,
    hangup: () => undefined,
    answer: () => undefined,
    decline: () => undefined,
    toggleMute: () => undefined,
    sendDigit: () => undefined,
    dismiss: () => undefined,
    pin: () => undefined,
    dialerLeg: IDLE_LEG,
    joinDialer: async () => false,
    leaveDialer: () => undefined,
    toggleDialerMute: () => undefined,
    openAudioSettings: () => undefined,
    audioPrefs: EMPTY_AUDIO_PREFS,
    line: { mode: "on", pause: null, remaining: 0 },
    lineSettings: { receiveCalls: true, pause: null },
    setReceiveCalls: async () => undefined,
    pauseLine: async () => undefined,
    resumeLine: async () => undefined,
};

/** Safe outside the provider (portals, public pages): behaves as "softphone off". */
export function useSoftphone(): SoftphoneContextValue {
    return useContext(SoftphoneContext) ?? DISABLED;
}

/**
 * onClick for a tel: link: dials in-app when the softphone is on, otherwise
 * lets the browser follow the tel: href as before.
 */
export function useTelLinkHandler() {
    const { dial } = useSoftphone();
    return useCallback(
        (e: { preventDefault: () => void; stopPropagation: () => void }, target: DialTarget) => {
            e.stopPropagation();
            if (dial(target)) e.preventDefault();
        },
        [dial],
    );
}
