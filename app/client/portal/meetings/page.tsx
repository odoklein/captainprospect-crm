"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useSession } from "next-auth/react";
import { Badge, useToast, DateTimePicker } from "@/components/ui";
import {
  Calendar, Search, X, ThumbsUp, Minus, ThumbsDown, XCircle,
  Mail, Phone, Linkedin, Download, Check, Loader2, Eye,
  MessageSquare, Edit3, Clock, FileSpreadsheet, AlertTriangle,
  CalendarClock, Send, Building2, MapPin, Trash2, Video,
  UserCog, type LucideIcon,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { getMeetingCancellationLabel, MEETING_CANCELLATION_REASONS } from "@/lib/constants/meetingCancellationReasons";
import { MeetingsSkeleton } from "@/components/client/skeletons";
import {
  hasMeetingStarted,
  isNoShowReportWindowOpen,
  NO_SHOW_REPORT_WINDOW_HOURS,
} from "@/lib/meetings/noShowWindow";
import { brandIcsProdId, type Brand } from "@/lib/brand";
import { useBrand } from "@/lib/brand/client";

/* ═══════════════════════════════════════════════════════════════
   DESIGN TOKENS  — single source of truth
═══════════════════════════════════════════════════════════════ */
const tk = {
  // Brand-driven (design-system tokens, app/globals.css).
  bg:           "var(--ds-canvas)",
  surface:      "var(--ds-surface)",
  surfaceRaised:"var(--ds-surface-2)",
  border:       "var(--ds-line-subtle)",
  borderStrong: "var(--ds-line)",

  ink:  "var(--ds-ink)",
  ink2: "var(--ds-ink-2)",
  ink3: "var(--ds-ink-3)",
  ink4: "var(--ds-ink-4)",

  accent:      "var(--ds-primary)",
  accentMid:   "var(--brand-primary-500)",
  accentLight: "var(--brand-primary-50)",
  accentText:  "var(--brand-primary-700)",

  green:      "#12A05C",
  greenLight: "#E8F8EF",
  greenMid:   "#4DB87A",
  greenText:  "#0A6E3D",

  amber:      "#D4860A",
  amberLight: "#FEF6E4",
  amberText:  "#8A4A00",

  red:        "#D93025",
  redLight:   "#FDE8E7",
  redText:    "#8B1A14",
} as const;

/* ═══════════════════════════════════════════════════════════════
   GLOBAL CSS  — injected once at runtime
═══════════════════════════════════════════════════════════════ */
const GLOBAL_CSS = `
.cp-page *, .cp-page *::before, .cp-page *::after { box-sizing: border-box; }
.cp-page { font-family: inherit; -webkit-font-smoothing: antialiased; }

/* ── Keyframes ── */
@keyframes cp-fade-up   { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
@keyframes cp-fade-in   { from { opacity:0; } to { opacity:1; } }
@keyframes cp-scale-in  { from { opacity:0; transform:scale(0.95) translateY(10px); } to { opacity:1; transform:none; } }
@keyframes cp-slide-down{ from { opacity:0; max-height:0; transform:translateY(-8px); } to { opacity:1; max-height:800px; transform:none; } }
@keyframes cp-spin      { to { transform:rotate(360deg); } }
@keyframes cp-bounce-in { 0%{transform:scale(0.6);opacity:0;} 60%{transform:scale(1.1);} 100%{transform:scale(1);opacity:1;} }
@keyframes cp-stripe-in { from{transform:scaleX(0);transform-origin:left;} to{transform:scaleX(1);} }
@keyframes cp-count-in  { from{opacity:0;transform:translateY(5px) scale(0.92);} to{opacity:1;transform:none;} }

/* ── Entry animations ── */
.cp-enter       { animation: cp-fade-up  0.4s cubic-bezier(0.16,1,0.3,1) both; }
.cp-enter-scale { animation: cp-scale-in 0.28s cubic-bezier(0.16,1,0.3,1) both; }
.cp-enter-fade  { animation: cp-fade-in  0.25s ease both; }

/* ── Cards ── */
.cp-card {
  background: ${tk.surface};
  border: 1px solid ${tk.border};
  border-radius: 16px;
  transition: box-shadow 0.25s ease, border-color 0.22s ease;
}
.cp-card > .cp-card-stripe { border-radius: 16px 16px 0 0; }
.cp-card > *:last-child { border-radius: 0 0 16px 16px; }
.cp-card:hover {
  box-shadow: 0 8px 32px -8px rgba(0,0,0,0.11);
  border-color: ${tk.borderStrong};
}
.cp-card-upcoming:hover {
  box-shadow: 0 8px 32px -8px rgba(0,0,0,0.11);
  border-color: color-mix(in oklab, ${tk.accent} 18%, transparent);
}

/* ── Stat button ── */
.cp-stat {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  border: 1px solid ${tk.border};
  border-radius: 12px;
  background: ${tk.surface};
  transition: all 0.2s cubic-bezier(0.16,1,0.3,1);
  outline: none;
}
.cp-stat:hover { box-shadow: 0 6px 20px -6px rgba(0,0,0,0.1); }
.cp-stat:focus-visible { box-shadow: 0 0 0 3px color-mix(in oklab, ${tk.accent} 30%, transparent); }

/* ── Pill ── */
.cp-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px 3px;
  border-radius: 99px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  border: 1px solid transparent;
  white-space: nowrap;
}

/* ── Tab ── */
.cp-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  border: none;
  background: transparent;
  transition: all 0.16s ease;
  white-space: nowrap;
  font-family: inherit;
  color: ${tk.ink3};
  outline: none;
}
.cp-tab:focus-visible { box-shadow: 0 0 0 2px ${tk.accent}; }
.cp-tab:not(.active):hover { color: ${tk.ink2}; background: rgba(0,0,0,0.04); }
.cp-tab.active {
  background: ${tk.surface};
  color: ${tk.ink};
  font-weight: 600;
  box-shadow: 0 1px 6px rgba(0,0,0,0.09), 0 0 0 1px rgba(0,0,0,0.05);
}
.cp-tab-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 99px;
  transition: all 0.16s ease;
}

/* ── Buttons ── */
.cp-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border-radius: 10px; font-size: 13px; font-weight: 600;
  cursor: pointer; border: none; transition: all 0.16s ease;
  white-space: nowrap; user-select: none; font-family: inherit;
  outline: none;
}
.cp-btn:focus-visible { box-shadow: 0 0 0 3px color-mix(in oklab, ${tk.accent} 30%, transparent); }
.cp-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.cp-btn:active:not(:disabled) { transform: scale(0.97); }
.cp-btn-primary {
  background: ${tk.accent}; color: white;
  padding: 0 18px; height: 36px;
  box-shadow: 0 1px 2px rgba(0,0,0,0.08);
}
.cp-btn-primary:hover:not(:disabled) {
  background: ${tk.accentText};
}
.cp-btn-secondary {
  background: ${tk.surface}; color: ${tk.ink2};
  border: 1px solid ${tk.border};
  padding: 0 14px; height: 36px;
}
.cp-btn-secondary:hover:not(:disabled) {
  background: ${tk.surfaceRaised}; border-color: ${tk.borderStrong};
}
.cp-btn-danger {
  background: ${tk.redLight}; color: ${tk.redText};
  border: 1px solid rgba(217,48,37,0.15);
  padding: 0 14px; height: 36px;
}
.cp-btn-danger:hover:not(:disabled) {
  background: #fbd6d4; border-color: rgba(217,48,37,0.3);
}
.cp-btn-ghost {
  background: transparent; color: ${tk.ink3};
  padding: 0 10px; height: 36px;
}
.cp-btn-ghost:hover:not(:disabled) { color: ${tk.ink2}; background: rgba(0,0,0,0.04); }

/* ── Inputs ── */
.cp-input {
  width: 100%; font-family: inherit; font-size: 13px; color: ${tk.ink};
  background: ${tk.surface}; border: 1px solid ${tk.border};
  border-radius: 10px; padding: 0 12px; height: 38px; outline: none;
  transition: border-color 0.16s, box-shadow 0.16s;
}
.cp-input:focus { border-color: ${tk.accent}; box-shadow: 0 0 0 3px color-mix(in oklab, ${tk.accent} 11%, transparent); }
.cp-input::placeholder { color: ${tk.ink4}; }
.cp-textarea {
  width: 100%; font-family: inherit; font-size: 13px; color: ${tk.ink};
  background: ${tk.surface}; border: 1px solid ${tk.border};
  border-radius: 10px; padding: 10px 14px; outline: none;
  resize: vertical; transition: border-color 0.16s, box-shadow 0.16s; line-height: 1.6;
}
.cp-textarea:focus { border-color: ${tk.accent}; box-shadow: 0 0 0 3px color-mix(in oklab, ${tk.accent} 11%, transparent); }
.cp-textarea::placeholder { color: ${tk.ink4}; }

/* ── Modal ── */
.cp-overlay {
  position: fixed; inset: 0; z-index: 50;
  display: flex; align-items: center; justify-content: center; padding: 20px;
  background: rgba(10,10,11,0.52);
  backdrop-filter: blur(7px); -webkit-backdrop-filter: blur(7px);
  animation: cp-fade-in 0.18s ease;
}
.cp-modal {
  background: ${tk.surface}; border-radius: 20px;
  border: 1px solid rgba(255,255,255,0.1);
  box-shadow: 0 0 0 1px rgba(0,0,0,0.05), 0 24px 64px -10px rgba(0,0,0,0.22), 0 8px 20px -4px rgba(0,0,0,0.1);
  width: 100%; max-height: 88vh;
  display: flex; flex-direction: column; overflow: hidden;
  animation: cp-scale-in 0.28s cubic-bezier(0.16,1,0.3,1);
}
.cp-modal-header {
  padding: 22px 24px 18px;
  border-bottom: 1px solid ${tk.border};
  display: flex; align-items: flex-start; justify-content: space-between;
  flex-shrink: 0;
  background: ${tk.surfaceRaised};
}
.cp-modal-title {
  font-family: 'Instrument Serif', Georgia, serif;
  font-style: italic; font-size: 22px; font-weight: 400;
  color: ${tk.ink}; letter-spacing: -0.025em; line-height: 1.2; margin: 0;
}
.cp-modal-sub { font-size: 12px; color: ${tk.ink3}; margin: 3px 0 0; }
.cp-modal-close {
  width: 30px; height: 30px; border-radius: 8px;
  border: 1px solid ${tk.border}; background: ${tk.surfaceRaised};
  color: ${tk.ink3}; display: flex; align-items: center; justify-content: center;
  cursor: pointer; transition: all 0.14s ease; flex-shrink: 0; margin-left: 12px;
  outline: none;
}
.cp-modal-close:hover { background: var(--ds-surface-3); color: ${tk.ink}; border-color: ${tk.borderStrong}; }
.cp-modal-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
.cp-modal-body::-webkit-scrollbar { width: 5px; }
.cp-modal-body::-webkit-scrollbar-track { background: transparent; }
.cp-modal-body::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.1); border-radius: 3px; }
.cp-modal-footer {
  padding: 14px 20px; border-top: 1px solid ${tk.border};
  display: flex; align-items: center; justify-content: flex-end; gap: 8px;
  flex-shrink: 0; background: ${tk.surfaceRaised};
}

/* ── Modal sections ── */
.cp-section { padding: 20px 24px; }
.cp-section + .cp-section { border-top: 1px solid ${tk.border}; }
.cp-section-label {
  font-size: 10px; font-weight: 700; text-transform: uppercase;
  letter-spacing: 0.1em; color: ${tk.ink4}; margin-bottom: 12px;
}

/* ── Avatar ── */
.cp-avatar {
  border-radius: 50%; display: flex; align-items: center; justify-content: center;
  font-weight: 700; flex-shrink: 0; letter-spacing: -0.02em;
}

/* ── Date block ── */
.cp-date-block {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  width: 68px; flex-shrink: 0; padding: 10px 6px;
  border-right: 1px solid ${tk.border};
}

/* ── AI summary ── */
.cp-ai-summary {
  padding: 14px 16px; border-radius: 12px;
  background: ${tk.accentLight};
  border: 1px solid color-mix(in oklab, ${tk.accent} 14%, transparent);
  font-size: 13px; line-height: 1.65; color: ${tk.ink2};
}

/* ── Field ── */
.cp-field { display: flex; flex-direction: column; gap: 2px; }
.cp-field-lbl { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: ${tk.ink4}; }
.cp-field-val { font-size: 13px; color: ${tk.ink2}; font-weight: 500; }
.cp-field-nil { font-size: 13px; color: ${tk.ink4}; }

/* ── Signal panel ── */
.cp-signal {
  overflow: hidden;
  animation: cp-slide-down 0.32s cubic-bezier(0.16,1,0.3,1);
  border-top: 1px solid ${tk.border};
}
.cp-signal-inner {
  padding: 16px 20px 20px;
  background: #FEF2F1;
}
.cp-signal-form { animation: cp-fade-up 0.22s cubic-bezier(0.16,1,0.3,1); }

/* ── Choice button ── */
.cp-choice {
  flex: 1; display: flex; flex-direction: column; align-items: center; gap: 7px;
  padding: 14px 8px; border-radius: 12px;
  border: 1.5px solid rgba(0,0,0,0.07);
  background: ${tk.surface}; cursor: pointer;
  font-family: inherit; font-size: 12px; font-weight: 600; color: ${tk.ink3};
  transition: all 0.18s cubic-bezier(0.16,1,0.3,1); outline: none;
}
.cp-choice:hover { border-color: rgba(0,0,0,0.14); color: ${tk.ink2}; }
.cp-choice.sel {
  border-color: ${tk.red}; background: ${tk.redLight}; color: ${tk.redText};
}
.cp-choice-ico {
  width: 36px; height: 36px; border-radius: 10px;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,0.04); color: ${tk.ink4};
  transition: all 0.18s ease;
}
.cp-choice.sel .cp-choice-ico { background: rgba(217,48,37,0.12); color: ${tk.red}; }
.cp-choice:disabled { opacity: 0.45; cursor: not-allowed; }
.cp-choice:disabled:hover { border-color: rgba(0,0,0,0.07); color: ${tk.ink3}; transform: none; }

/* ── Toggle ── */
.cp-toggle {
  flex: 1; height: 38px; border-radius: 10px;
  border: 1.5px solid ${tk.border}; background: ${tk.surface};
  font-family: inherit; font-size: 13px; font-weight: 600; color: ${tk.ink3};
  cursor: pointer; transition: all 0.16s ease; outline: none;
}
.cp-toggle:hover { border-color: ${tk.borderStrong}; color: ${tk.ink2}; }
.cp-toggle.sel { border-color: ${tk.accent}; background: ${tk.accentLight}; color: ${tk.accentText}; }

/* ── Outcome card ── */
.cp-outcome {
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  padding: 16px 8px; border-radius: 14px;
  border: 1.5px solid ${tk.border}; background: ${tk.surface};
  cursor: pointer; font-family: inherit; font-size: 12.5px; font-weight: 600;
  color: ${tk.ink3}; transition: all 0.2s cubic-bezier(0.16,1,0.3,1);
  user-select: none; outline: none;
}
.cp-outcome:hover { border-color: ${tk.borderStrong}; color: ${tk.ink2}; }
.cp-outcome-ico {
  width: 40px; height: 40px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  transition: all 0.18s ease;
}

/* ── Recontact btn ── */
.cp-recontact {
  flex: 1; height: 40px; border-radius: 10px;
  border: 1.5px solid ${tk.border}; background: ${tk.surface};
  font-family: inherit; font-size: 13px; font-weight: 600; color: ${tk.ink3};
  cursor: pointer; transition: all 0.16s ease; outline: none;
}
.cp-recontact:hover { border-color: ${tk.borderStrong}; color: ${tk.ink2}; }
.cp-recontact.sel { border-color: ${tk.accent}; background: ${tk.accentLight}; color: ${tk.accentText}; }

/* ── Action button (inside card) ── */
.cp-action {
  width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px;
  height: 32px; border-radius: 8px; font-family: inherit;
  font-size: 12px; font-weight: 600; cursor: pointer;
  border: 1px solid ${tk.border}; background: ${tk.surface}; color: ${tk.ink3};
  transition: all 0.16s ease; white-space: nowrap; outline: none;
}
.cp-action:hover { background: ${tk.surfaceRaised}; border-color: ${tk.borderStrong}; color: ${tk.ink2}; }
.cp-action:active { transform: scale(0.97); }
.cp-action.prim {
  background: ${tk.accent}; color: white; border-color: transparent;
  box-shadow: 0 1px 2px rgba(0,0,0,0.08);
}
.cp-action.prim:hover { background: ${tk.accentText}; }
.cp-action.dngr { background: ${tk.redLight}; color: ${tk.redText}; border-color: rgba(217,48,37,0.15); }
.cp-action.dngr:hover { background: #fbd6d4; border-color: rgba(217,48,37,0.28); }

/* ── Contact link ── */
.cp-link {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 12px; font-weight: 500; color: ${tk.accentText};
  text-decoration: none; transition: color 0.14s;
}
.cp-link:hover { color: ${tk.accent}; text-decoration: underline; }

/* ── Empty ── */
.cp-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 80px 24px; text-align: center;
  background: ${tk.surface}; border-radius: 16px;
  border: 1px dashed ${tk.borderStrong};
}

/* ── Done check ── */
.cp-done-ico {
  width: 64px; height: 64px; border-radius: 50%; background: ${tk.greenLight};
  display: flex; align-items: center; justify-content: center;
  margin: 0 auto 18px;
  animation: cp-bounce-in 0.45s cubic-bezier(0.34,1.56,0.64,1);
}

/* ── Search ── */
.cp-search { position: relative; }
.cp-search input { padding-left: 36px; padding-right: 32px; }
.cp-search-ico { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); pointer-events: none; color: ${tk.ink4}; }
.cp-search-clr {
  position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
  color: ${tk.ink4}; background: none; border: none; cursor: pointer; padding: 2px;
  display: flex; transition: color 0.13s; outline: none;
}
.cp-search-clr:hover { color: ${tk.ink2}; }

/* ── Reduced motion ── */
@media (prefers-reduced-motion: reduce) {
  .cp-page * { animation: none !important; transition: none !important; }
}
`;

/* ═══════════════════════════════════════════════════════════════
   TYPES
═══════════════════════════════════════════════════════════════ */
interface Meeting {
  id: string;
  createdAt: string;
  channel?: string | null;
  callbackDate?: string | null;
  result?: string;
  note?: string | null;
  rdvFiche?: {
    contexte?: string;
    besoinsProblemes?: string;
    solutionsEnPlace?: string;
    objectionsFreins?: string;
    notesImportantes?: string;
    [k: string]: unknown;
  } | null;
  rdvFicheUpdatedAt?: string | null;
  cancellationReason?: string | null;
  contact: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    title: string | null;
    email: string | null;
    phone?: string | null;
    linkedin?: string | null;
    customData?: Record<string, unknown> | null;
    company: {
      id: string;
      name: string;
      phone?: string | null;
      industry?: string | null;
      country?: string | null;
      website?: string | null;
      size?: string | null;
      customData?: Record<string, unknown> | null;
    };
  } | null;
  company?: {
    id: string;
    name: string;
    phone?: string | null;
    industry?: string | null;
    country?: string | null;
    website?: string | null;
    size?: string | null;
    customData?: Record<string, unknown> | null;
  } | null;
  campaign: { id: string; name: string; mission: { id: string; name: string } };
  sdr?: { id: string; name: string | null } | null;
  interlocuteur?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    title?: string | null;
  } | null;
  absenceHistory?: {
    id: string;
    clientNote?: string | null;
    reportedAt?: string | null;
    previousCallbackDate?: string | null;
    newCallbackDate?: string | null;
    replacedAt?: string | null;
  }[];
  meetingFeedback?: {
    id: string;
    outcome: string;
    recontactRequested: string;
    clientNote?: string | null;
  } | null;
  meetingType?: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null;
  meetingAddress?: string | null;
  meetingJoinUrl?: string | null;
  meetingPhone?: string | null;
}

type TabId      = "upcoming" | "past" | "absent" | "rescheduled" | "cancelled" | "all";
type RdvStatus  = "upcoming" | "past" | "absent" | "rescheduled" | "cancelled";
type ModalType  = null | "detail" | "feedback" | "reschedule" | "cancel";
type OpenSignalCard = { id: string; stage: "menu" | "form" };

/* ═══════════════════════════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════════════════════════ */
const getRdvStatus = (m: Meeting): RdvStatus => {
  if (m.result === "MEETING_CANCELLED") return "cancelled";
  // Reported absent (by the client or a manager): its own section instead of being lost in "Passés".
  if (m.meetingFeedback?.outcome === "NO_SHOW") return "absent";
  if (!m.callbackDate) return "upcoming";
  return new Date(m.callbackDate) >= new Date() ? "upcoming" : "past";
};

const getInitials = (m: Meeting) => {
  if (m.contact) {
    const first = m.contact.firstName?.[0] ?? "";
    const last = m.contact.lastName?.[0] ?? "";
    const ini = (first + last).toUpperCase();
    if (ini) return ini;
  }
  const companyName = m.company?.name ?? m.contact?.company?.name ?? "";
  if (companyName) {
    const words = companyName.trim().split(/\s+/);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return companyName.slice(0, 2).toUpperCase();
  }
  return "?";
};

const AVT = [
  { bg: "var(--brand-primary-50)", fg: "var(--brand-primary-700)" }, { bg: "#E8F8EF", fg: "#0A6E3D" },
  { bg: "#FEF6E4", fg: "#8A4A00" }, { bg: "#EDF6FF", fg: "#0A4F8B" },
  { bg: "#FDF0FB", fg: "#7A1F72" }, { bg: "#FDE8E7", fg: "#8B1A14" },
];
const avt = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = ((h << 5) - h) + id.charCodeAt(i);
  return AVT[Math.abs(h) % AVT.length];
};

const DISPLAY_TZ = "Europe/Paris";
const fmtFull = (s: string) => new Date(s).toLocaleDateString("fr-FR", {
  weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: DISPLAY_TZ,
});
const fmtCard = (s: string) => {
  const d = new Date(s);
  return {
    day:   parseInt(d.toLocaleDateString("fr-FR", { day: "numeric", timeZone: DISPLAY_TZ }), 10),
    month: d.toLocaleDateString("fr-FR", { month: "short", timeZone: DISPLAY_TZ }).replace(".", "").toUpperCase(),
    time:  d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: DISPLAY_TZ }),
  };
};
const fmtCustomKey = (k: string) =>
  k.replace(/_/g," ").replace(/([a-z])([A-Z])/g,"$1 $2")
   .split(" ").filter(Boolean).map(w => w[0].toUpperCase()+w.slice(1)).join(" ");

/* ═══════════════════════════════════════════════════════════════
   SEMANTIC CONFIG
═══════════════════════════════════════════════════════════════ */
const S: Record<RdvStatus, {
  label: string; dot: string;
  pill: { color: string; bg: string; border: string };
  stripe: string;
}> = {
  upcoming:   { label:"À venir",  dot:tk.green,  pill:{color:tk.greenText, bg:tk.greenLight, border:"#BBF7D0"}, stripe:tk.green  },
  past:       { label:"Passé",    dot:tk.ink4,   pill:{color:tk.ink3,      bg:"var(--ds-surface-3)", border:"var(--ds-line)"}, stripe:"var(--ds-line-strong)" },
  absent:     { label:"Absent",   dot:tk.accent, pill:{color:tk.accentText,bg:tk.accentLight,border:"var(--brand-primary-200)"}, stripe:tk.accent },
  rescheduled:{ label:"Reporté",  dot:tk.amber,  pill:{color:tk.amberText, bg:tk.amberLight, border:"#FDE68A"}, stripe:tk.amber  },
  cancelled:  { label:"Annulé",   dot:tk.red,    pill:{color:tk.redText,   bg:tk.redLight,   border:"#FECACA"}, stripe:tk.red    },
};

const OM: Record<string, { label:string; color:string; bg:string; iconBg:string }> = {
  POSITIVE: { label:"Positif",  color:tk.greenText,  bg:tk.greenLight, iconBg:tk.greenMid  },
  NEUTRAL:  { label:"Neutre",   color:tk.accentText, bg:tk.accentLight,iconBg:tk.accentMid },
  NEGATIVE: { label:"Négatif",  color:tk.redText,    bg:tk.redLight,   iconBg:tk.red       },
  NO_SHOW:  { label:"Absent",   color:tk.ink3,       bg:"var(--ds-surface-3)",     iconBg:tk.ink4      },
};

const OUTCOME_OPTS = [
  { value:"POSITIVE", label:"Positif",  Icon:ThumbsUp  },
  { value:"NEUTRAL",  label:"Neutre",   Icon:Minus     },
  { value:"NEGATIVE", label:"Négatif",  Icon:ThumbsDown},
  { value:"NO_SHOW",  label:"Absent",   Icon:XCircle   },
] as const;

const MTY: Record<"VISIO" | "PHYSIQUE" | "TELEPHONIQUE", { label:string; Icon:LucideIcon }> = {
  VISIO:        { label:"Visioconférence",       Icon:Video  },
  PHYSIQUE:     { label:"Rendez-vous physique",  Icon:MapPin },
  TELEPHONIQUE: { label:"Appel téléphonique",    Icon:Phone  },
};

const CHANNEL_LABELS: Record<string, string> = {
  CALL: "Appel",
  EMAIL: "Email",
  LINKEDIN: "LinkedIn",
};

const getChannelLabel = (channel?: string | null) => {
  if (!channel) return null;
  return CHANNEL_LABELS[channel] ?? channel;
};

/* ═══════════════════════════════════════════════════════════════
   EXPORT UTILS
═══════════════════════════════════════════════════════════════ */
function genICS(m: Meeting, brand: Brand) {
  const nameParts = m.contact ? [m.contact.firstName, m.contact.lastName].filter(Boolean) as string[] : [];
  const name = nameParts.join(" ") || m.company?.name || "Contact entreprise";
  const dt = m.callbackDate ? new Date(m.callbackDate) : new Date();
  const p  = (n: number) => n.toString().padStart(2,"0");
  const parisParts = (d: Date) => {
    const fmt = new Intl.DateTimeFormat("fr-FR", { timeZone: DISPLAY_TZ, year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false });
    const parts = Object.fromEntries(fmt.formatToParts(d).map(p=>[p.type,p.value]));
    return { y:parts.year, M:parts.month, d:parts.day, h:parts.hour, m:parts.minute };
  };
  const f = (d: Date) => { const pp=parisParts(d); return `${pp.y}${pp.M}${pp.d}T${pp.h}${pp.m}00`; };
  const end = new Date(dt.getTime()+30*60000);
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Client";
  const txt = ["BEGIN:VCALENDAR","VERSION:2.0",brandIcsProdId("RDV", brand),
    "BEGIN:VEVENT",`DTSTART:${f(dt)}`,`DTEND:${f(end)}`,
    `SUMMARY:RDV - ${name} (${companyName})`,
    `DESCRIPTION:${(m.note||"").replace(/\n/g,"\\n").slice(0,200)}`,
    "END:VEVENT","END:VCALENDAR"].join("\r\n");
  const a = Object.assign(document.createElement("a"),{
    href:URL.createObjectURL(new Blob([txt],{type:"text/calendar;charset=utf-8"})),
    download:`rdv-${name.replace(/\s+/g,"-").toLowerCase()}.ics`,
  });
  a.click(); URL.revokeObjectURL(a.href);
}

function genCSV(meetings: Meeting[]) {
  const esc = (v: string) => v.includes('"')||v.includes(",")||v.includes("\n")?`"${v.replace(/"/g,'""')}"`:v;
  const rows = meetings.map(m=>{
    const d=m.callbackDate ? new Date(m.callbackDate) : null, fb=m.meetingFeedback;
    const c = m.contact;
    const co = c?.company ?? m.company;
    const commercial = m.interlocuteur ? [m.interlocuteur.firstName, m.interlocuteur.lastName].filter(Boolean).join(" ") : "";
    return [d ? d.toLocaleDateString("fr-FR",{timeZone:DISPLAY_TZ}) : "",d ? d.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit",timeZone:DISPLAY_TZ}) : "",
      S[getRdvStatus(m)].label,m.campaign.mission.name,m.campaign.name,commercial,
      c?.firstName??"",c?.lastName??"",c?.title??"",c?.email??"",
      c?.phone??"",c?.linkedin??"",co?.name??"",
      co?.industry??"",co?.country??"",
      co?.size??"",co?.website??"",m.note??"",
      fb?(OM[fb.outcome]?.label??fb.outcome):"",
      fb?.recontactRequested??"",fb?.clientNote??"",
    ].map(String).map(esc);
  });
  const hdrs=["Date","Heure","Statut","Mission","Campagne","Commercial","Prénom","Nom","Poste","Email","Téléphone",
    "LinkedIn","Entreprise","Secteur","Pays","Taille","Site web","Note SDR","Retour","Recontact","Commentaire"];
  const csv=[hdrs.join(","),...rows.map(r=>r.join(","))].join("\n");
  const a=Object.assign(document.createElement("a"),{
    href:URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"})),
    download:`mes-rendez-vous-${new Date().toISOString().slice(0,10)}.csv`,
  });
  a.click(); URL.revokeObjectURL(a.href);
}

/* ═══════════════════════════════════════════════════════════════
   PRIMITIVES
═══════════════════════════════════════════════════════════════ */
function Pill({ label, color, bg, border, dot, Icon }: {
  label:string; color:string; bg:string; border?:string; dot?:string; Icon?:LucideIcon;
}) {
  return (
    <span className="cp-pill" style={{color, background:bg, borderColor:border??bg}}>
      {dot && <span style={{width:5,height:5,borderRadius:"50%",background:dot,display:"inline-block"}} />}
      {Icon && <Icon style={{width:12,height:12,flexShrink:0}} />}
      {label}
    </span>
  );
}

/** What the client asked for on an absence, and what happens next — same terms as the form. */
const RECONTACT_META: Record<string, { label:string; next:string; color:string; bg:string; border:string }> = {
  YES:   { label:"À recontacter",      next:"Notre équipe rappelle le prospect pour replanifier le RDV. Dès qu'il est replanifié, il repasse « À venir ».", color:tk.redText, bg:tk.redLight, border:"#F5C2BE" },
  MAYBE: { label:"Peut-être",          next:"Notre équipe reviendra vers vous avant de rappeler le prospect.", color:tk.amberText, bg:tk.amberLight, border:"#F3D9A4" },
  NO:    { label:"Ne pas recontacter", next:"Le RDV est clôturé comme absent : le prospect ne sera pas rappelé.", color:tk.ink3, bg:"var(--ds-surface-3)", border:"rgba(0,0,0,0.07)" },
};

function AbsenceSummary({ fb, compact }: { fb:{ recontactRequested:string; clientNote?:string|null }; compact?:boolean }) {
  const rc = RECONTACT_META[fb.recontactRequested] ?? RECONTACT_META.NO;
  return (
    <div style={{display:"flex",flexDirection:"column",gap:6,padding:compact?"9px 11px":"12px 14px",borderRadius:10,background:tk.redLight,border:"1px solid #F5C2BE"}}>
      <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:6}}>
        <Pill label="Absent" Icon={XCircle} color={tk.redText} bg="#fff" border="#F5C2BE" />
        <Pill label={rc.label} color={rc.color} bg="#fff" border={rc.border} />
      </div>
      <div style={{fontSize:12,lineHeight:1.5,color:tk.redText}}>{rc.next}</div>
      {fb.clientNote && (
        <div style={{fontSize:12.5,fontStyle:"italic",lineHeight:1.5,color:tk.ink2}}>&ldquo;{fb.clientNote}&rdquo;</div>
      )}
    </div>
  );
}

function MeetingTypeTag({ type }: { type: keyof typeof MTY }) {
  const { label, Icon } = MTY[type];
  return (
    <span style={{display:"inline-flex",alignItems:"center",gap:5,fontSize:12,color:tk.ink3}}>
      <Icon style={{width:13,height:13,flexShrink:0}} />
      {label}
    </span>
  );
}

function Avt({ m, size=38 }: { m:Meeting; size?:number }) {
  const s = avt(m.contact?.id ?? m.company?.id ?? m.id);
  return (
    <div className="cp-avatar" style={{width:size,height:size,background:s.bg,color:s.fg,fontSize:size*0.34}}
      aria-hidden="true">
      {getInitials(m)}
    </div>
  );
}

type BV = "primary"|"secondary"|"danger"|"ghost";
function Btn({ children, onClick, disabled, loading, variant="secondary", type="button", style }: {
  children:React.ReactNode; onClick?:()=>void; disabled?:boolean;
  loading?:boolean; variant?:BV; type?:"button"|"submit"; style?:React.CSSProperties;
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled||loading}
      className={`cp-btn cp-btn-${variant}`} style={style}>
      {loading && <Loader2 style={{width:14,height:14,animation:"cp-spin 0.8s linear infinite"}} />}
      {children}
    </button>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MODAL SHELL
═══════════════════════════════════════════════════════════════ */
function Modal({ children, onClose, title, subtitle, wide, footer }: {
  children:React.ReactNode; onClose:()=>void; title:string;
  subtitle?:string; wide?:boolean; footer?:React.ReactNode;
}) {
  useEffect(()=>{
    const h=(e:KeyboardEvent)=>{ if(e.key==="Escape") onClose(); };
    document.addEventListener("keydown",h);
    document.body.style.overflow="hidden";
    return ()=>{ document.removeEventListener("keydown",h); document.body.style.overflow=""; };
  },[onClose]);

  return (
    <div className="cp-overlay" role="dialog" aria-modal="true" aria-label={title}
      onClick={e=>{ if(e.target===e.currentTarget) onClose(); }}>
      <div className="cp-modal" style={{maxWidth:wide?760:520}}>
        <div className="cp-modal-header">
          <div>
            <h2 className="cp-modal-title">{title}</h2>
            {subtitle && <p className="cp-modal-sub">{subtitle}</p>}
          </div>
          <button className="cp-modal-close" onClick={onClose} aria-label="Fermer">
            <X style={{width:13,height:13}} />
          </button>
        </div>
        <div className="cp-modal-body">{children}</div>
        {footer && <div className="cp-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

function Sec({ children, label, last }: { children:React.ReactNode; label?:string; last?:boolean }) {
  return (
    <div className={cn("cp-section", !last && "border-b")} style={!last?{borderBottomColor:tk.border}:{}}>
      {label && <div className="cp-section-label">{label}</div>}
      {children}
    </div>
  );
}

function Fld({ label, children }: { label:string; children?:React.ReactNode }) {
  return (
    <div className="cp-field">
      <span className="cp-field-lbl">{label}</span>
      {children
        ? <span className="cp-field-val">{children}</span>
        : <span className="cp-field-nil">—</span>}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MAIN PAGE
═══════════════════════════════════════════════════════════════ */
export default function ClientPortalMeetingsPage() {
  const { data: session } = useSession();
  const toast = useToast();
  const clientId = (session?.user as { clientId?: string })?.clientId;

  const [meetings, setMeetings]   = useState<Meeting[]>([]);
  const [loading, setLoading]     = useState(true);
  const [tab, setTab]             = useState<TabId>("upcoming");
  const [q, setQ]                 = useState("");
  const [commercialFilter, setCommercialFilter] = useState("all");

  const [modal, setModal]         = useState<ModalType>(null);
  const [sel, setSel]             = useState<Meeting|null>(null);

  const [fbOut, setFbOut]         = useState("");
  const [fbNote, setFbNote]       = useState("");
  const [fbSub, setFbSub]         = useState(false);
  const [fbDone, setFbDone]       = useState(false);

  const [rsDate, setRsDate]       = useState("");
  const [rsTime, setRsTime]       = useState("10:00");
  const [rsSub, setRsSub]         = useState(false);

  const [cancelReason, setCancelReason] = useState("");
  const [cancelNote, setCancelNote]     = useState("");
  const [cancelSub, setCancelSub]       = useState(false);

  const [deleteConfirm, setDeleteConfirm] = useState<Meeting|null>(null);
  const [deleteSub, setDeleteSub]        = useState(false);

  const [openSignalCard, setOpenSignalCard] = useState<OpenSignalCard | null>(null);
  const [sigType, setSigType]     = useState<"NO_SHOW"|null>(null);
  const [sigRec, setSigRec]       = useState("");
  const [sigNote, setSigNote]     = useState("");
  const [sigSub, setSigSub]       = useState(false);

  useEffect(() => {
    if (!openSignalCard) return;
    const handler = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.(`[data-signaler-card="${openSignalCard.id}"]`)) return;
      setOpenSignalCard(null);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [openSignalCard]);

  useEffect(()=>{
    if (!clientId) return;
    (async()=>{
      setLoading(true);
      try {
        const res = await fetch(`/api/clients/${clientId}/meetings`);
        const json = await res.json();
        if (json.success && json.data) setMeetings(json.data.allMeetings??[]);
      } catch(e){ console.error(e); }
      finally { setLoading(false); }
    })();
  },[clientId]);

  const stats = useMemo(()=>{
    const s = {upcoming:0,past:0,absent:0,rescheduled:0,cancelled:0,all:meetings.length};
    meetings.forEach(m=>{ s[getRdvStatus(m)]++; });
    return s;
  },[meetings]);

  const searchFilter = useMemo(() => {
    if (!q.trim()) return (m: Meeting) => true;
    const lq = q.toLowerCase();
    return (m: Meeting) => {
      const c = m.contact;
      const co = c?.company ?? m.company;
      const haystack = [
        c?.firstName,
        c?.lastName,
        co?.name,
        m.campaign?.name,
        m.campaign?.mission?.name,
        m.interlocuteur?.firstName,
        m.interlocuteur?.lastName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(lq);
    };
  }, [q]);

  const commercialOptions = useMemo(() => {
    const map = new Map<string, string>();
    meetings.forEach((m) => {
      if (!m.interlocuteur?.id) return;
      const label = [m.interlocuteur.firstName, m.interlocuteur.lastName].filter(Boolean).join(" ") || "Assigné";
      map.set(m.interlocuteur.id, label);
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "fr"));
  }, [meetings]);

  const commercialPredicate = useMemo(() => {
    if (commercialFilter === "all") return (m: Meeting) => true;
    if (commercialFilter === "unassigned") return (m: Meeting) => !m.interlocuteur?.id;
    return (m: Meeting) => m.interlocuteur?.id === commercialFilter;
  }, [commercialFilter]);

  const filtered = useMemo(()=>{
    let list = tab==="all" ? meetings : meetings.filter(m=>getRdvStatus(m)===tab);
    list = list.filter(searchFilter);
    list = list.filter(commercialPredicate);
    return list.sort((a,b)=>{
      const da=a.callbackDate ? new Date(a.callbackDate).getTime() : 0;
      const db=b.callbackDate ? new Date(b.callbackDate).getTime() : 0;
      return tab==="upcoming" ? da-db : db-da;
    });
  },[meetings,tab,searchFilter,commercialPredicate]);

  const tabCounts = useMemo(() => {
    const base = meetings.filter(searchFilter).filter(commercialPredicate);
    return {
      all: base.length,
      upcoming: base.filter(m => getRdvStatus(m)==="upcoming").length,
      past: base.filter(m => getRdvStatus(m)==="past").length,
      absent: base.filter(m => getRdvStatus(m)==="absent").length,
      rescheduled: base.filter(m => getRdvStatus(m)==="rescheduled").length,
      cancelled: base.filter(m => getRdvStatus(m)==="cancelled").length,
    };
  }, [meetings, searchFilter, commercialPredicate]);

  useEffect(()=>{
    if (!loading && stats.upcoming===0 && stats.past>0 && tab==="upcoming") setTab("past");
  },[loading,stats,tab]);

  const openModal = (m:Meeting, t:ModalType) => {
    setSel(m);
    if (t==="feedback"){ setFbOut(m.meetingFeedback?.outcome??""); setFbNote(m.meetingFeedback?.clientNote??""); setFbDone(false); }
    if (t==="reschedule"){ setRsDate(""); setRsTime("10:00"); }
    if (t==="cancel"){ setCancelReason(""); setCancelNote(""); }
    setModal(t);
  };
  const closeModal = useCallback(()=>setModal(null),[]);

  // « Mon avis » reminder: ?avis=<actionId> (or its event when already on this page) opens that feedback.
  // The weekly letter's « Fiche de préparation » links here with ?rdv=<actionId>: it opens the RDV sheet.
  useEffect(()=>{
    if (loading) return;
    const openById = (id:string, t:ModalType="feedback")=>{
      const m = meetings.find(x=>x.id===id);
      if (m) openModal(m,t); else toast.error("Rendez-vous introuvable");
    };
    const params = new URLSearchParams(window.location.search);
    const avis = params.get("avis");
    const rdv = params.get("rdv");
    if (avis || rdv){
      params.delete("avis");
      params.delete("rdv");
      const qs = params.toString();
      window.history.replaceState(window.history.state,"",`${window.location.pathname}${qs?`?${qs}`:""}${window.location.hash}`);
      if (avis) openById(avis); else if (rdv) openById(rdv,"detail");
    }
    const onOpen = (e:Event)=>{ const id=(e as CustomEvent<{actionId?:string}>).detail?.actionId; if (id) openById(id); };
    window.addEventListener("cp:open-meeting-feedback",onOpen);
    return ()=>window.removeEventListener("cp:open-meeting-feedback",onOpen);
    // openModal / toast only call setters; re-subscribing on every render is pointless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loading,meetings]);

  const submitFeedback = async ()=>{
    if (!sel||!fbOut) return;
    setFbSub(true);
    try {
      const r = await fetch(`/api/client/meetings/${sel.id}/feedback`,{
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({outcome:fbOut,clientNote:fbNote||null}),
      });
      const j=await r.json();
      if (j.success){ setFbDone(true); setMeetings(p=>p.map(m=>m.id===sel.id?{...m,meetingFeedback:j.data}:m)); toast.success("Retour enregistré","Votre avis a été transmis à l'équipe."); setTimeout(closeModal,1400); window.dispatchEvent(new Event("cp:meeting-feedback-saved")); }
      else toast.error("Erreur",j.error??"Une erreur est survenue.");
    } catch { toast.error("Erreur","Impossible de soumettre votre retour."); }
    finally { setFbSub(false); }
  };

  const submitReschedule = async ()=>{
    if (!sel||!rsDate) return;
    setRsSub(true);
    try {
      const localDate = new Date(`${rsDate}T${rsTime}:00`);
      const r=await fetch(`/api/client/meetings/${sel.id}/reschedule`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({newDate:localDate.toISOString()}),
      });
      const j=await r.json();
      if (j.success){ toast.success("Demande envoyée","L'équipe vous recontactera pour confirmer."); closeModal(); }
      else toast.error("Erreur",j.error??"Impossible d'envoyer la demande.");
    } catch { toast.error("Erreur","Impossible d'envoyer la demande."); }
    finally { setRsSub(false); }
  };

  const submitSignal = async (mid:string)=>{
    if (!sigType) return;
    if (sigType==="NO_SHOW"&&!sigRec) return;
    setSigSub(true);
    try {
      const r=await fetch(`/api/client/meetings/${mid}/feedback`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          // Map to allowed outcome codes for API:
          // - NO_SHOW  -> "NO_SHOW"
          outcome:"NO_SHOW",
          recontactRequested:sigRec,
          clientNote:sigNote||null,
        }),
      });
      const j=await r.json();
      if (j.success){
        setMeetings(p=>p.map(m=>m.id===mid?{...m,meetingFeedback:j.data}:m));
        toast.success("Signalement envoyé", sigRec==="YES"
          ? "Le rendez-vous est marqué comme absent. Notre équipe va rappeler le prospect pour le replanifier."
          : "Le rendez-vous est marqué comme absent.");
        setOpenSignalCard(null);
        setSigType(null); setSigRec(""); setSigNote("");
        window.dispatchEvent(new Event("cp:meeting-feedback-saved"));
      } else toast.error("Erreur",j.error??"Une erreur est survenue.");
    } catch { toast.error("Erreur","Impossible de soumettre."); }
    finally { setSigSub(false); }
  };

  const closeSignal = useCallback(() => {
    setOpenSignalCard(null);
    setSigType(null); setSigRec(""); setSigNote("");
  }, []);

  const submitCancel = async ()=>{
    if (!sel||!cancelReason.trim()) return;
    setCancelSub(true);
    try {
      const r = await fetch(`/api/client/meetings/${sel.id}/cancel`,{
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ cancellationReason: cancelReason.trim(), note: cancelNote.trim()||null }),
      });
      const j=await r.json();
      if (j.success){
        setMeetings(p=>p.map(m=>m.id===sel.id?{...m,result:"MEETING_CANCELLED",cancellationReason:j.data.cancellationReason}:m));
        toast.success("Rendez-vous annulé");
        closeModal();
      } else toast.error("Erreur",j.error??"Impossible d'annuler.");
    } catch { toast.error("Erreur","Impossible d'annuler."); }
    finally { setCancelSub(false); }
  };

  const deleteMeeting = async (m:Meeting)=>{
    setDeleteSub(true);
    try {
      const r = await fetch(`/api/client/meetings/${m.id}`,{ method:"DELETE" });
      if (r.status===204){
        setMeetings(p=>p.filter(x=>x.id!==m.id));
        if (sel?.id===m.id) closeModal();
        setDeleteConfirm(null);
        toast.success("Rendez-vous supprimé");
      } else {
        const j=await r.json().catch(()=>({}));
        toast.error("Erreur",j.error??"Impossible de supprimer.");
      }
    } catch { toast.error("Erreur","Impossible de supprimer."); }
    finally { setDeleteSub(false); }
  };

  if (!clientId||loading) return <MeetingsSkeleton />;

  const STAT_CFG=[
    {key:"upcoming"   as const, label:"À venir",  stripe:tk.green  },
    {key:"past"       as const, label:"Passés",   stripe:"var(--ds-line-strong)" },
    {key:"absent"     as const, label:"Absents",  stripe:tk.accent },
    {key:"rescheduled"as const, label:"Reportés", stripe:tk.amber  },
    {key:"cancelled"  as const, label:"Annulés",  stripe:tk.red    },
  ];

  const TABS: {id:TabId; label:string}[] = [
    {id:"all",label:"Tous"},{id:"upcoming",label:"À venir"},
    {id:"past",label:"Passés"},{id:"absent",label:"Absents"},{id:"rescheduled",label:"Reportés"},
    {id:"cancelled",label:"Annulés"},
  ];

  return (
    <div className="cp-page min-h-full bg-slate-50 px-7 pt-7 pb-14">
      <style dangerouslySetInnerHTML={{__html:GLOBAL_CSS}} />

      {/* ── Header ─────────────────────────────────────────── */}
      <header className="cp-enter flex flex-wrap items-start justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-semibold text-slate-900 tracking-tight leading-tight m-0">
            Mes rendez-vous
          </h1>
          <p className="text-sm text-slate-500 mt-1.5 leading-normal">
            Consultez vos rendez-vous, donnez votre avis, demandez un report.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap justify-end">
          <div className="cp-search relative w-[260px]">
            <Search className="cp-search-ico absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input className="cp-input w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary-500" type="search" placeholder="Contact, entreprise…" value={q} onChange={e=>setQ(e.target.value)} aria-label="Rechercher" />
            {q && <button className="cp-search-clr absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" onClick={()=>setQ("")} aria-label="Effacer"><X className="w-3.5 h-3.5" /></button>}
          </div>
          <div className="relative w-[220px]">
            <UserCog className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <select
              className="cp-input w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:border-primary-500 appearance-auto"
              value={commercialFilter}
              onChange={e=>setCommercialFilter(e.target.value)}
              aria-label="Filtrer par commercial"
            >
              <option value="all">Tous les commerciaux</option>
              <option value="unassigned">Sans commercial</option>
              {commercialOptions.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </div>
          <button className="cp-btn cp-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 border border-slate-200 rounded-xl text-sm font-semibold bg-white text-slate-700 hover:bg-slate-50 transition-colors" onClick={()=>genCSV(filtered)}>
            <FileSpreadsheet className="w-4 h-4" />Exporter{filtered.length ? ` (${filtered.length} RDV)` : ""}
          </button>
        </div>
      </header>

      {/* ── Stats ──────────────────────────────────────────── */}
      <div className="cp-enter grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6" style={{animationDelay:"0.05s"}}>
        {STAT_CFG.map(({key,label,stripe})=>{
          const active=tab===key;
          return (
            <button key={key} type="button" onClick={()=>setTab(key)} aria-pressed={active}
              className="cp-stat"
              style={{
                border:`1px solid ${active?`color-mix(in oklab, ${stripe} 19%, transparent)`:tk.border}`,
                background: active?`color-mix(in oklab, ${stripe} 2.5%, transparent)`:tk.surface,
                boxShadow: active?"0 4px 20px -6px rgba(0,0,0,0.12)":"none",
              }}>
              <div style={{width:3,height:28,borderRadius:2,background:stripe,opacity:active?1:0.3,flexShrink:0,transition:"opacity 0.2s ease"}} />
              <div>
                <div style={{fontSize:22,fontWeight:800,color:active?stripe:tk.ink,lineHeight:1,fontVariantNumeric:"tabular-nums",letterSpacing:"-0.03em",animation:"cp-count-in 0.4s ease"}}>
                  {stats[key]}
                </div>
                <div style={{fontSize:11,color:tk.ink3,marginTop:2,fontWeight:500}}>{label}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* ── Tabs ───────────────────────────────────────────── */}
      <div className="cp-enter flex gap-1 p-1 bg-slate-200/50 rounded-xl w-fit mb-6" style={{animationDelay:"0.09s"}}
        role="tablist" aria-label="Filtrer les rendez-vous">
        {TABS.map(t=>{
          const active=tab===t.id;
          const count=t.id==="all"?tabCounts.all:tabCounts[t.id as RdvStatus]??0;
          return (
            <button key={t.id} role="tab" aria-selected={active} type="button" onClick={()=>setTab(t.id)}
              className={cn("cp-tab",active&&"active")}>
              {t.label}
              <span className="cp-tab-badge" style={{background:active?tk.accentLight:"rgba(0,0,0,0.08)",color:active?tk.accentText:tk.ink4}}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── List ───────────────────────────────────────────── */}
      {filtered.length===0 ? (
        <div className="cp-empty cp-enter-fade" style={{animationDelay:"0.1s"}}>
          <Calendar style={{width:40,height:40,color:tk.ink4,marginBottom:12}} />
          <p style={{fontSize:15,fontWeight:600,color:tk.ink2,margin:0}}>
            {q?"Aucun résultat pour cette recherche":"Aucun rendez-vous dans cette catégorie"}
          </p>
          <p style={{fontSize:13,color:tk.ink4,marginTop:6}}>
            {tab==="upcoming"?"Vos prochains rendez-vous apparaîtront ici.":"Essayez un autre filtre."}
          </p>
        </div>
      ) : (
        <ul style={{display:"flex",flexDirection:"column",gap:10,listStyle:"none",margin:0,padding:0}}>
          {filtered.map((meeting,idx)=>(
            <Card key={meeting.id} m={meeting} idx={idx}
              openSignalCard={openSignalCard}
              sigOpen={openSignalCard?.id===meeting.id && openSignalCard?.stage==="form"}
              sigType={sigType}
              sigRec={sigRec} sigNote={sigNote} sigSub={sigSub}
              onDetail={()=>openModal(meeting,"detail")}
              onFeedback={()=>openModal(meeting,"feedback")}
              onCloseSignal={closeSignal}
              onReschedule={()=>{ openModal(meeting,"reschedule"); setOpenSignalCard(null); }}
              onOpenSignalMenu={()=>setOpenSignalCard({ id: meeting.id, stage: "menu" })}
              onOpenSignalForm={()=>{ setOpenSignalCard({ id: meeting.id, stage: "form" }); setSigType("NO_SHOW"); }}
              onSigType={setSigType} onSigRec={setSigRec} onSigNote={setSigNote}
              onSigSubmit={()=>submitSignal(meeting.id)}
            />
          ))}
        </ul>
      )}

      {/* ── Modals ─────────────────────────────────────────── */}
      {modal==="detail" && sel && (
        <DetailModal m={sel} onClose={closeModal}
          onFeedback={()=>openModal(sel,"feedback")}
          onCancel={getRdvStatus(sel)==="upcoming"?()=>openModal(sel,"cancel"):undefined}
          onDelete={()=>setDeleteConfirm(sel)}
        />
      )}
      {modal==="feedback" && sel && (
        <FbModal m={sel} onClose={closeModal}
          out={fbOut} note={fbNote} done={fbDone} sub={fbSub}
          onOut={setFbOut} onNote={setFbNote} onSubmit={submitFeedback}
        />
      )}
      {modal==="reschedule" && sel && (
        <RsModal m={sel} onClose={closeModal}
          date={rsDate} time={rsTime} sub={rsSub}
          onDate={setRsDate} onTime={setRsTime} onSubmit={submitReschedule}
        />
      )}
      {modal==="cancel" && sel && (
        <CancelModal m={sel} onClose={closeModal}
          reason={cancelReason} note={cancelNote} sub={cancelSub}
          onReason={setCancelReason} onNote={setCancelNote} onSubmit={submitCancel}
        />
      )}
      {deleteConfirm && (
        <div className="cp-modal-overlay fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-labelledby="delete-title"
          onClick={()=>!deleteSub&&setDeleteConfirm(null)}>
          <div className="cp-enter-scale bg-white rounded-2xl p-6 max-w-[400px] w-full shadow-2xl"
            onClick={e=>e.stopPropagation()}>
            <h3 id="delete-title" className="text-base font-bold text-slate-900 m-0">Supprimer ce rendez-vous ?</h3>
            <p className="text-sm text-slate-500 mt-2.5 mb-5 leading-normal">Cette action est irréversible. Le rendez-vous sera définitivement supprimé.</p>
            <div className="flex gap-2.5 justify-end">
              <Btn variant="ghost" onClick={()=>setDeleteConfirm(null)} disabled={deleteSub}>Annuler</Btn>
              <Btn variant="danger" onClick={()=>deleteMeeting(deleteConfirm)} loading={deleteSub}>
                <Trash2 className="w-3.5 h-3.5" />Supprimer
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MEETING CARD
═══════════════════════════════════════════════════════════════ */
function Card({
  m, idx, openSignalCard, sigOpen, sigType, sigRec, sigNote, sigSub,
  onDetail, onFeedback, onCloseSignal, onReschedule,
  onOpenSignalMenu, onOpenSignalForm,
  onSigType, onSigRec, onSigNote, onSigSubmit,
}: {
  m:Meeting; idx:number; openSignalCard:OpenSignalCard|null; sigOpen:boolean; sigType:"NO_SHOW"|null;
  sigRec:string; sigNote:string; sigSub:boolean;
  onDetail:()=>void; onFeedback:()=>void; onCloseSignal:()=>void; onReschedule:()=>void;
  onOpenSignalMenu:()=>void; onOpenSignalForm:()=>void;
  onSigType:(t:"NO_SHOW"|null)=>void;
  onSigRec:(v:string)=>void; onSigNote:(v:string)=>void; onSigSubmit:()=>void;
}) {
  const st     = getRdvStatus(m);
  // Past 48h the "Contact absent" signal is refused by the API, so the portal
  // stops offering it and points to the manager instead.
  const noShowOpen = isNoShowReportWindowOpen(m.callbackDate);
  const fb     = m.meetingFeedback;
  // A prospect can only miss a RDV that has started, and only once.
  const started      = hasMeetingStarted(m.callbackDate);
  const alreadyAbsent = fb?.outcome==="NO_SHOW";
  const noShowAllowed = started && noShowOpen && !alreadyAbsent && st!=="cancelled";
  const noShowBlockedReason = alreadyAbsent
    ? "Ce rendez-vous est déjà signalé « Contact absent ». Pour changer la demande de recontact, utilisez « Modifier l'avis »."
    : !started
      ? "Le signalement « Contact absent » sera possible à partir de l'heure du rendez-vous."
      : !noShowOpen
        ? `Le signalement « Contact absent » est ouvert pendant ${NO_SHOW_REPORT_WINDOW_HOURS}h après le rendez-vous. Ce délai est dépassé : contactez votre manager, qui pourra le remonter manuellement.`
        : null;
  const sm     = S[st];
  const up     = st==="upcoming";
  const dt     = m.callbackDate ? fmtCard(m.callbackDate) : null;
  const sigDis = sigSub||(sigType==="NO_SHOW"&&!sigRec);
  const sigMenuOpen = openSignalCard?.id===m.id && openSignalCard?.stage==="menu";

  return (
    <li className={cn("cp-card cp-enter", up&&"cp-card-upcoming")}
      data-signaler-card={m.id}
      style={{animationDelay:`${idx*0.04}s`,opacity:st==="cancelled"?0.72:1}}>
      {/* Status stripe top */}
      <div className="cp-card-stripe" style={{height:3,background:sm.stripe,width:"100%",animation:"cp-stripe-in 0.4s ease"}} aria-hidden="true" />

      <div style={{display:"flex"}}>
        {/* Date column */}
        <div className="cp-date-block">
          {dt ? (
            <>
              <span style={{fontSize:22,fontWeight:800,color:tk.ink,lineHeight:1,fontVariantNumeric:"tabular-nums",letterSpacing:"-0.03em"}}>
                {dt.day}
              </span>
              <span style={{fontSize:9.5,fontWeight:700,color:tk.ink4,letterSpacing:"0.08em",marginTop:2}}>
                {dt.month}
              </span>
              <div style={{marginTop:6,fontSize:10.5,fontWeight:700,color:tk.accentText,background:tk.accentLight,padding:"2px 6px",borderRadius:6,whiteSpace:"nowrap"}}>
                {dt.time}
              </div>
            </>
          ) : (
            <span style={{fontSize:10,fontWeight:700,color:tk.ink4,letterSpacing:"0.08em",textAlign:"center",lineHeight:1.4}}>
              Date à confirmer
            </span>
          )}
        </div>

        {/* Content */}
        <div style={{flex:1,padding:"10px 14px",display:"flex",flexDirection:"column",gap:7,minWidth:0}}>
          {/* Badges */}
          <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:5}}>
            <Pill label={sm.label} color={sm.pill.color} bg={sm.pill.bg} border={sm.pill.border} dot={sm.dot} />
            {getChannelLabel(m.channel) && (
              <Pill label={`Canal: ${getChannelLabel(m.channel)}`} color={tk.ink3} bg="var(--ds-surface-3)" border="rgba(0,0,0,0.07)" />
            )}
            {m.meetingType && (
              <Pill label={MTY[m.meetingType].label} Icon={MTY[m.meetingType].Icon} color={tk.ink3} bg="var(--ds-surface-3)" border="rgba(0,0,0,0.07)" />
            )}
            <Pill label={m.campaign.mission.name} color={tk.accentText} bg={tk.accentLight} border={`color-mix(in oklab, ${tk.accent} 18%, transparent)`} />
            {m.interlocuteur && (
              <Pill
                label={`Commercial: ${[m.interlocuteur.firstName, m.interlocuteur.lastName].filter(Boolean).join(" ") || "Assigné"}`}
                color="#065F46"
                bg="#ECFDF5"
                border="#A7F3D0"
              />
            )}
            {m.rdvFiche && (
              <Pill label="Fiche RDV" color={tk.ink3} bg="var(--ds-surface-3)" border="rgba(0,0,0,0.07)" />
            )}
          </div>

          {/* Contact */}
          <div style={{display:"flex",alignItems:"flex-start",gap:11}}>
            <Avt m={m} />
            <div style={{flex:1,minWidth:0}}>
              <div style={{display:"flex",flexWrap:"wrap",alignItems:"baseline",gap:"2px 7px"}}>
                <span style={{fontSize:14.5,fontWeight:700,color:tk.ink}}>
                  {m.contact ? [m.contact.firstName, m.contact.lastName].filter(Boolean).join(" ") || "Contact" : m.company?.name ?? "Contact entreprise"}
                </span>
                {m.contact?.title && <span style={{fontSize:12,color:tk.ink3}}>{m.contact.title}</span>}
              </div>
              <div style={{fontSize:12.5,fontWeight:600,color:tk.ink2,marginTop:2,display:"flex",alignItems:"center",gap:5}}>
                <Building2 style={{width:12,height:12,color:tk.ink4,flexShrink:0}} aria-hidden="true" />
                {m.contact?.company?.name ?? m.company?.name ?? "Entreprise inconnue"}
                {m.contact?.company?.industry && <span style={{fontWeight:400,color:tk.ink3}}>· {m.contact.company.industry}</span>}
              </div>
              <div style={{display:"flex",flexWrap:"wrap",gap:"3px 12px",marginTop:6}}>
                {m.contact?.email   && <a href={`mailto:${m.contact.email}`}  className="cp-link" onClick={e=>e.stopPropagation()}><Mail   style={{width:11,height:11}} />{m.contact.email}</a>}
                {[m.contact?.phone, m.contact?.company?.phone, m.company?.phone]
                  .filter((p): p is string => !!p && p.trim() !== "")
                  .filter((p, i, arr) => arr.indexOf(p) === i)
                  .map((phone) => (
                    <a key={phone} href={`tel:${phone}`} className="cp-link" onClick={e=>e.stopPropagation()}><Phone style={{width:11,height:11}} />{phone}</a>
                  ))}
                {m.contact?.linkedin&& <a href={m.contact.linkedin} target="_blank" rel="noopener noreferrer" className="cp-link" onClick={e=>e.stopPropagation()}><Linkedin style={{width:11,height:11}} />LinkedIn</a>}
              </div>
              {/* Format action links on card: Rejoindre / Itinéraire / Appeler */}
              <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:8}}>
                {m.meetingType==="VISIO" && m.meetingJoinUrl && (
                  <a href={m.meetingJoinUrl} target="_blank" rel="noopener noreferrer" className="cp-btn cp-btn-primary" style={{display:"inline-flex",textDecoration:"none",fontSize:12,padding:"6px 12px"}} onClick={e=>e.stopPropagation()}>
                    <Video style={{width:12,height:12}} /> Rejoindre
                  </a>
                )}
                {m.meetingType==="PHYSIQUE" && m.meetingAddress && (
                  <a href={`https://maps.google.com/?q=${encodeURIComponent(m.meetingAddress)}`} target="_blank" rel="noopener noreferrer" className="cp-btn cp-btn-secondary" style={{display:"inline-flex",textDecoration:"none",fontSize:12,padding:"6px 12px"}} onClick={e=>e.stopPropagation()}>
                    <MapPin style={{width:12,height:12}} /> Itinéraire
                  </a>
                )}
                {m.meetingType==="TELEPHONIQUE" && (m.meetingPhone || m.contact?.phone || m.contact?.company?.phone || m.company?.phone) && (
                  <a href={`tel:${m.meetingPhone || m.contact?.phone || m.contact?.company?.phone || m.company?.phone}`} className="cp-btn cp-btn-secondary" style={{display:"inline-flex",textDecoration:"none",fontSize:12,padding:"6px 12px"}} onClick={e=>e.stopPropagation()}>
                    <Phone style={{width:12,height:12}} /> Appeler
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Feedback badge — an absence says what was asked and what happens next */}
          {fb && fb.outcome==="NO_SHOW" && <AbsenceSummary fb={fb} compact />}
          {fb && fb.outcome!=="NO_SHOW" && (
            <div style={{display:"flex",alignItems:"center",gap:7}}>
              <span style={{fontSize:11.5,color:tk.ink4}}>Votre avis :</span>
              <Pill label={OM[fb.outcome]?.label??fb.outcome} color={OM[fb.outcome]?.color??tk.ink3} bg={OM[fb.outcome]?.bg??"var(--ds-surface-3)"} />
            </div>
          )}
        </div>

        {/* Actions */}
        <div style={{width:145,flexShrink:0,display:"flex",flexDirection:"column",justifyContent:"center",gap:5,padding:"10px 10px",borderLeft:`1px solid ${tk.border}`}}>
          <button type="button" className="cp-action" onClick={onDetail}>
            <Eye style={{width:12,height:12}} />Voir la fiche
          </button>
          {!up && !fb && st!=="cancelled" && (
            <button type="button" className="cp-action prim" onClick={onFeedback}>
              <MessageSquare style={{width:12,height:12}} />Mon avis
            </button>
          )}
          {/* An absence is edited in its own form (recontact + comment), not in
              the outcome modal, which has no "Contact absent" option. */}
          {!up && fb && !alreadyAbsent && (
            <button type="button" className="cp-action" onClick={onFeedback}>
              <Edit3 style={{width:12,height:12}} />Modifier l&apos;avis
            </button>
          )}
          {alreadyAbsent && noShowOpen && (
            <button type="button" className="cp-action"
              onClick={(e)=>{ e.stopPropagation(); onOpenSignalForm(); onSigRec(fb!.recontactRequested==="NO"?"NO":"YES"); onSigNote(fb!.clientNote??""); }}>
              <Edit3 style={{width:12,height:12}} />Modifier l&apos;avis
            </button>
          )}
          <button type="button" className="cp-action dngr" onClick={(e)=>{ e.stopPropagation(); onOpenSignalMenu(); }} aria-expanded={sigMenuOpen}>
            <AlertTriangle style={{width:12,height:12}} />Signaler
          </button>
        </div>
      </div>

      {/* ── Signal menu (two choices below card) ───────────── */}
      {sigMenuOpen && (
        <div className="cp-signal">
          <div className="cp-signal-inner">
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:16}}>
              <div style={{width:32,height:32,borderRadius:"50%",background:tk.redLight,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                <AlertTriangle style={{width:15,height:15,color:tk.red}} />
              </div>
              <div style={{flex:1}}>
                <div style={{fontSize:13,fontWeight:700,color:tk.redText}}>Signaler un problème</div>
                <div style={{fontSize:11.5,color:"#C08080",marginTop:1}}>
                  Choisissez une option ci-dessous.
                </div>
              </div>
              <button type="button" onClick={onCloseSignal} aria-label="Fermer"
                style={{width:26,height:26,border:"none",background:"rgba(217,48,37,0.08)",borderRadius:7,color:tk.redText,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>
                <X style={{width:12,height:12}} />
              </button>
            </div>
            <div style={{display:"flex",gap:10}}>
              <button type="button" className={cn("cp-choice")} onClick={onOpenSignalForm} style={{flex:1}}
                disabled={!noShowAllowed}
                title={noShowBlockedReason ?? undefined}>
                <span className="cp-choice-ico"><XCircle style={{width:18,height:18}} /></span>
                Contact absent
              </button>
              <button type="button" className={cn("cp-choice")} onClick={()=>{ onReschedule(); onCloseSignal(); }} style={{flex:1}}>
                <span className="cp-choice-ico"><CalendarClock style={{width:18,height:18}} /></span>
                Replanifier avec le prospect
              </button>
            </div>
            {noShowBlockedReason && (
              <div style={{marginTop:10,fontSize:11.5,lineHeight:1.5,color:tk.ink3}}>
                {noShowBlockedReason}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Signal panel (Contact absent form) ────────────── */}
      {sigOpen && sigType==="NO_SHOW" && (
        <div className="cp-signal">
          <div className="cp-signal-inner">
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:16}}>
              <div style={{width:32,height:32,borderRadius:"50%",background:tk.redLight,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                <AlertTriangle style={{width:15,height:15,color:tk.red}} />
              </div>
              <div style={{flex:1}}>
                <div style={{fontSize:13,fontWeight:700,color:tk.redText}}>Contact absent</div>
                <div style={{fontSize:11.5,color:"#C08080",marginTop:1}}>
                  Indiquez si vous souhaitez que l&apos;on recontacte ce prospect.
                </div>
              </div>
              <button type="button" onClick={onCloseSignal} aria-label="Fermer"
                style={{width:26,height:26,border:"none",background:"rgba(217,48,37,0.08)",borderRadius:7,color:tk.redText,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>
                <X style={{width:12,height:12}} />
              </button>
            </div>
            <div className="cp-signal-form" style={{display:"flex",flexDirection:"column",gap:12}}>
              <div style={{fontSize:10.5,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:tk.ink4,marginBottom:8}}>
                Souhaitez-vous que l&apos;on recontacte ce prospect ? <span style={{color:tk.red}}>*</span>
              </div>
              <div style={{display:"flex",gap:8}} role="radiogroup" aria-label="Recontacter ce prospect">
                {[{v:"YES",l:"Oui, à recontacter"},{v:"NO",l:"Non, clôturer"}].map(({v,l})=>(
                  <button key={v} type="button" role="radio" aria-checked={sigRec===v} onClick={()=>onSigRec(v)}
                    className={cn("cp-toggle",sigRec===v&&"sel")} style={{flex:1}}>
                    {l}
                  </button>
                ))}
              </div>
              {/* Say what the choice triggers before it is sent. */}
              <div aria-live="polite" style={{fontSize:12,lineHeight:1.5,color:sigRec?tk.ink2:tk.ink4,marginTop:-4}}>
                {sigRec ? RECONTACT_META[sigRec]?.next : "Choisissez une option pour continuer."}
              </div>
              <div>
                <div style={{fontSize:10.5,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:tk.ink4,marginBottom:8}}>
                  Commentaire
                  <span style={{color:tk.ink4,textTransform:"none",fontWeight:400}}> (optionnel)</span>
                </div>
                <textarea className="cp-textarea" value={sigNote} onChange={e=>onSigNote(e.target.value)} rows={2}
                  maxLength={1000} placeholder="Précisez la raison…" style={{minHeight:60}} />
              </div>
              <div style={{display:"flex",justifyContent:"flex-end",gap:8}}>
                <Btn variant="ghost" onClick={()=>{ onSigType(null); onCloseSignal(); }}>Annuler</Btn>
                <Btn variant="danger" onClick={onSigSubmit} disabled={sigDis} loading={sigSub}>
                  <Send style={{width:13,height:13}} />Confirmer le signalement
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

/* ═══════════════════════════════════════════════════════════════
   DETAIL MODAL
═══════════════════════════════════════════════════════════════ */
function DetailModal({ m, onClose, onFeedback, onCancel, onDelete }: {
  m:Meeting; onClose:()=>void; onFeedback:()=>void; onCancel?:()=>void; onDelete?:()=>void;
}) {
  const st = getRdvStatus(m);
  const sm = S[st];
  const fb = m.meetingFeedback;
  const up = st==="upcoming";
  const cn_name = m.contact ? [m.contact.firstName,m.contact.lastName].filter(Boolean).join(" ") || "Contact" : m.company?.name ?? "Contact entreprise";
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Entreprise inconnue";
  const company = m.contact?.company ?? m.company;

  return (
    <Modal wide title="Fiche du rendez-vous" subtitle={`${cn_name} · ${companyName}`} onClose={onClose}
      footer={<>
        {onDelete && <Btn variant="ghost" onClick={onDelete} style={{color:tk.redText}}><Trash2 style={{width:14,height:14}} />Supprimer</Btn>}
        {!up && !fb && st!=="cancelled" && <Btn variant="primary" onClick={onFeedback}><MessageSquare style={{width:14,height:14}} />Donner mon avis</Btn>}
        {fb && <Btn variant="secondary" onClick={onFeedback}><Edit3 style={{width:14,height:14}} />Modifier mon avis</Btn>}
        <Btn onClick={onClose}>Fermer</Btn>
      </>}>

      {/* Status + date */}
      <Sec>
        <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:10,marginBottom:m.cancellationReason||m.meetingType?"12px":0}}>
          <div style={{width:38,height:38,borderRadius:10,background:sm.pill.bg,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
            <Calendar style={{width:17,height:17,color:sm.dot}} />
          </div>
          <div>
            <div style={{fontSize:14,fontWeight:700,color:tk.ink}}>{m.callbackDate ? fmtFull(m.callbackDate) : "Date à confirmer"}</div>
            <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:6,marginTop:4}}>
              <Pill label={sm.label} color={sm.pill.color} bg={sm.pill.bg} border={sm.pill.border} dot={sm.dot} />
              {getChannelLabel(m.channel) && (
                <Pill label={`Canal: ${getChannelLabel(m.channel)}`} color={tk.ink3} bg="var(--ds-surface-3)" border="rgba(0,0,0,0.07)" />
              )}
              {m.meetingType && <MeetingTypeTag type={m.meetingType} />}
            </div>
          </div>
        </div>
        {m.cancellationReason && (
          <div style={{padding:"10px 14px",background:tk.redLight,border:"1px solid rgba(217,48,37,0.15)",borderRadius:10,fontSize:12.5,color:tk.redText,fontStyle:"italic"}}>
            Motif d&apos;annulation : {getMeetingCancellationLabel(m.cancellationReason)}
          </div>
        )}
        {m.meetingType==="VISIO" && m.meetingJoinUrl && (
          <div style={{marginTop:10}}>
            <a href={m.meetingJoinUrl} target="_blank" rel="noopener noreferrer" className="cp-btn cp-btn-primary" style={{display:"inline-flex",textDecoration:"none"}}>
              <Video style={{width:14,height:14}} />Rejoindre
            </a>
          </div>
        )}
        {m.meetingType==="PHYSIQUE" && m.meetingAddress && (
          <div style={{marginTop:10,display:"flex",alignItems:"center",gap:7,fontSize:13,color:tk.ink2}}>
            <MapPin style={{width:14,height:14,color:tk.ink4,flexShrink:0}} />
            <a href={`https://maps.google.com/?q=${encodeURIComponent(m.meetingAddress)}`} target="_blank" rel="noopener noreferrer" style={{color:tk.accentText,textDecoration:"none"}}>{m.meetingAddress}</a>
            <a href={`https://maps.google.com/?q=${encodeURIComponent(m.meetingAddress)}`} target="_blank" rel="noopener noreferrer"
              style={{fontSize:12,color:tk.accentText,textDecoration:"none",marginLeft:2}}>Itinéraire →</a>
          </div>
        )}
        {m.meetingType==="TELEPHONIQUE" && (m.meetingPhone || m.contact?.phone || m.contact?.company?.phone || m.company?.phone) && (
          <div style={{marginTop:10}}>
            <a href={`tel:${m.meetingPhone || m.contact?.phone || m.contact?.company?.phone || m.company?.phone}`} className="cp-btn cp-btn-secondary" style={{display:"inline-flex",textDecoration:"none"}}>
              <Phone style={{width:14,height:14}} />Appeler {m.meetingPhone || m.contact?.phone || m.contact?.company?.phone || m.company?.phone}
            </a>
          </div>
        )}
      </Sec>

      {/* Contact + Company */}
      <Sec label="Coordonnées">
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"20px 28px"}}>
          <div>
            <div style={{display:"flex",alignItems:"center",gap:11,marginBottom:16}}>
              <Avt m={m} size={44} />
              <div>
                <div style={{fontSize:15,fontWeight:700,color:tk.ink}}>{cn_name}</div>
                <div style={{fontSize:12.5,color:tk.ink3,marginTop:2}}>{m.contact?.title||<span style={{color:tk.ink4}}>—</span>}</div>
              </div>
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:11}}>
              <Fld label="E-mail">{m.contact?.email&&<a href={`mailto:${m.contact.email}`} style={{color:tk.accentText,textDecoration:"none"}}>{m.contact.email}</a>}</Fld>
              <Fld label="Téléphone">
                {[m.contact?.phone, m.contact?.company?.phone, m.company?.phone]
                  .filter((p): p is string => !!p && p.trim() !== "")
                  .filter((p, i, arr) => arr.indexOf(p) === i)
                  .map((phone, i) => (
                    <span key={phone}>
                      {i > 0 && " · "}
                      <a href={`tel:${phone}`} style={{color:tk.accentText,textDecoration:"none"}}>{phone}</a>
                    </span>
                  ))}
                {![m.contact?.phone, m.contact?.company?.phone, m.company?.phone].some(Boolean) && <span style={{color:tk.ink4}}>—</span>}
              </Fld>
              <Fld label="LinkedIn">{m.contact?.linkedin&&<a href={m.contact.linkedin} target="_blank" rel="noopener noreferrer" style={{color:tk.accentText,textDecoration:"none"}}>Voir le profil →</a>}</Fld>
            </div>
          </div>
          <div style={{borderLeft:`1px solid ${tk.border}`,paddingLeft:24}}>
            <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:16,fontSize:15,fontWeight:700,color:tk.ink}}>
              <Building2 style={{width:16,height:16,color:tk.ink4,flexShrink:0}} />{companyName}
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:11}}>
              <Fld label="Secteur">{company?.industry}</Fld>
              <Fld label="Pays">{company?.country}</Fld>
              <Fld label="Effectif">{company?.size}</Fld>
              <Fld label="Site web">{company?.website&&<a href={company.website} target="_blank" rel="noopener noreferrer" style={{color:tk.accentText,textDecoration:"none"}}>{company.website.replace(/^https?:\/\//,"")}</a>}</Fld>
            </div>
          </div>
        </div>
        {m.contact?.customData && Object.keys(m.contact.customData).length>0 && (
          <div style={{marginTop:16,paddingTop:14,borderTop:`1px solid ${tk.border}`}}>
            <div className="cp-section-label" style={{marginBottom:8}}>Données complémentaires</div>
            <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
              {Object.entries(m.contact.customData as Record<string,unknown>).map(([k,v])=>v?(
                <span key={k} style={{display:"inline-flex",gap:4,padding:"3px 9px",borderRadius:8,background:"var(--ds-surface-3)",border:`1px solid ${tk.border}`,fontSize:12,color:tk.ink2}}>
                  <span style={{color:tk.ink4}}>{fmtCustomKey(k)}:</span>
                  <span style={{fontWeight:600}}>{String(v)}</span>
                </span>
              ):null)}
            </div>
          </div>
        )}
      </Sec>

      {/* Fiche RDV (contexte, besoins, solutions, objections, notes) */}
      {m.rdvFiche && (
        <Sec label="Fiche RDV">
          {m.rdvFicheUpdatedAt && (
            <p style={{fontSize:10.5,color:tk.ink4,marginBottom:10}}>
              Dernière mise à jour : {new Date(m.rdvFicheUpdatedAt).toLocaleString("fr-FR",{timeZone:DISPLAY_TZ})}
            </p>
          )}
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {([
              ["Contexte", m.rdvFiche.contexte],
              ["Besoins / Problèmes identifiés", m.rdvFiche.besoinsProblemes],
              ["Solutions en place", m.rdvFiche.solutionsEnPlace],
              ["Objections / Freins", m.rdvFiche.objectionsFreins],
              ["Notes importantes", m.rdvFiche.notesImportantes],
            ] as const).map(([label, value]) => (
              <div key={label} style={{border:`1px solid ${tk.border}`,borderRadius:14,padding:12,background:tk.surfaceRaised}}>
                <div style={{fontSize:11,fontWeight:800,letterSpacing:"0.08em",color:tk.ink3,textTransform:"uppercase",marginBottom:8}}>
                  {label}
                </div>
                <div style={{fontSize:13,color:value?.trim()?tk.ink2:tk.ink4,whiteSpace:"pre-wrap",lineHeight:1.6}}>
                  {value?.toString().trim() || "—"}
                </div>
              </div>
            ))}
          </div>
        </Sec>
      )}

      {/* Past absence, kept on record after the RDV was replaced */}
      {(m.absenceHistory?.length ?? 0) > 0 && (
        <Sec label="Historique d'absence">
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {m.absenceHistory!.map(h => (
              <div key={h.id} style={{padding:14,borderRadius:12,background:"var(--ds-surface-3)",border:`1px solid ${tk.border}`}}>
                <div style={{fontSize:13,fontWeight:700,color:tk.ink}}>
                  Absent{h.previousCallbackDate ? ` au RDV du ${fmtFull(h.previousCallbackDate)}` : ""}
                </div>
                <div style={{fontSize:12,color:tk.ink3,marginTop:3,lineHeight:1.6}}>
                  {h.reportedAt && <>Signalé le {fmtFull(h.reportedAt)}<br /></>}
                  {h.newCallbackDate && <>RDV replacé{h.replacedAt ? ` le ${fmtFull(h.replacedAt)}` : ""} au {fmtFull(h.newCallbackDate)}</>}
                </div>
                {h.clientNote && <p style={{fontSize:13,fontStyle:"italic",color:tk.ink2,margin:"8px 0 0",lineHeight:1.6}}>&ldquo;{h.clientNote}&rdquo;</p>}
              </div>
            ))}
          </div>
        </Sec>
      )}

      {/* Feedback */}
      {fb && fb.outcome==="NO_SHOW" && (
        <Sec label="Votre retour" last>
          <AbsenceSummary fb={fb} />
        </Sec>
      )}
      {fb && fb.outcome!=="NO_SHOW" && (
        <Sec label="Votre retour" last>
          <div style={{padding:16,borderRadius:12,background:tk.greenLight,border:"1px solid rgba(18,160,92,0.2)"}}>
            <div style={{display:"flex",flexWrap:"wrap",gap:7,marginBottom:fb.clientNote?10:0}}>
              <Pill label={OM[fb.outcome]?.label??fb.outcome} color={OM[fb.outcome]?.color??tk.ink3} bg={OM[fb.outcome]?.bg??"var(--ds-surface-3)"} />
            </div>
            {fb.clientNote && <p style={{fontSize:13,fontStyle:"italic",color:tk.greenText,margin:0,lineHeight:1.6}}>&ldquo;{fb.clientNote}&rdquo;</p>}
          </div>
        </Sec>
      )}
    </Modal>
  );
}

/* ═══════════════════════════════════════════════════════════════
   FEEDBACK MODAL
═══════════════════════════════════════════════════════════════ */
function FbModal({ m, onClose, out, note, done, sub, onOut, onNote, onSubmit }: {
  m:Meeting; onClose:()=>void;
  out:string; note:string; done:boolean; sub:boolean;
  onOut:(v:string)=>void; onNote:(v:string)=>void; onSubmit:()=>void;
}) {
  const brand = useBrand();
  const name = m.contact ? [m.contact.firstName,m.contact.lastName].filter(Boolean).join(" ") || "Contact" : m.company?.name ?? "Contact entreprise";
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Entreprise inconnue";
  const outcomeOpts = OUTCOME_OPTS.filter(o => o.value !== "NO_SHOW");

  if (done) return (
    <Modal title="Retour enregistré" onClose={onClose}
      footer={<Btn variant="primary" onClick={onClose}>Fermer</Btn>}>
      <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"56px 32px",textAlign:"center"}}>
        <div className="cp-done-ico"><Check style={{width:28,height:28,color:tk.green}} /></div>
        <h3 style={{fontFamily:"'DM Sans','Inter',system-ui,sans-serif",fontSize:22,fontWeight:600,color:tk.ink,margin:"0 0 8px"}}>
          Merci pour votre retour
        </h3>
        <p style={{fontSize:13.5,color:tk.ink3,maxWidth:280,lineHeight:1.6,margin:0}}>
          Votre avis a été transmis à votre équipe {brand.name}.
        </p>
      </div>
    </Modal>
  );

  return (
    <Modal title="Feedback sur le rendez-vous" subtitle={`${name} · ${companyName}`} onClose={onClose}
      footer={<>
        <span style={{fontSize:11,color:tk.ink4,marginRight:"auto"}}>* champs requis</span>
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" onClick={onSubmit} disabled={!out} loading={sub}>
          <Send style={{width:13,height:13}} />Envoyer mon avis
        </Btn>
      </>}>

      <Sec label="Comment s'est passé ce rendez-vous ? *">
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:10}}>
          {outcomeOpts.map(({value,label,Icon})=>{
            const sel=out===value; const meta=OM[value];
            return (
              <button key={value} type="button" aria-pressed={sel} onClick={()=>onOut(value)}
                className={cn("cp-outcome",sel&&"sel")}
                style={{borderColor:sel?meta.color:tk.border,background:sel?meta.bg:tk.surface,color:sel?meta.color:tk.ink3}}>
                <div className="cp-outcome-ico" style={{background:sel?meta.iconBg:"var(--ds-surface-3)",color:sel?"#fff":tk.ink4}}>
                  <Icon style={{width:17,height:17}} />
                </div>
                {label}
              </button>
            );
          })}
        </div>
      </Sec>

      <Sec label="Commentaire" last>
        <textarea className="cp-textarea" value={note} onChange={e=>onNote(e.target.value)} rows={4}
          placeholder="Points clés abordés, impressions, prochaines étapes…"
          style={{minHeight:100}} />
        <p style={{fontSize:11,color:tk.ink4,marginTop:8}}>Visible uniquement par votre équipe {brand.name}.</p>
      </Sec>
    </Modal>
  );
}

/* ═══════════════════════════════════════════════════════════════
   CANCEL MODAL
═══════════════════════════════════════════════════════════════ */
function CancelModal({ m, onClose, reason, note, sub, onReason, onNote, onSubmit }: {
  m:Meeting; onClose:()=>void;
  reason:string; note:string; sub:boolean;
  onReason:(v:string)=>void; onNote:(v:string)=>void; onSubmit:()=>void;
}) {
  const name = m.contact ? [m.contact.firstName,m.contact.lastName].filter(Boolean).join(" ") || "Contact" : m.company?.name ?? "Contact entreprise";
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Entreprise inconnue";
  return (
    <Modal title="Annuler le rendez-vous" subtitle={`${name} · ${companyName}`} onClose={onClose}
      footer={<>
        <Btn onClick={onClose}>Fermer</Btn>
        <Btn variant="danger" onClick={onSubmit} disabled={!reason.trim()} loading={sub}>
          <XCircle style={{width:14,height:14}} />Confirmer l&apos;annulation
        </Btn>
      </>}>
      <Sec label="Motif d'annulation *">
        <select className="cp-input" value={reason} onChange={e=>onReason(e.target.value)}>
          <option value="">Sélectionner…</option>
          {MEETING_CANCELLATION_REASONS.map(r=>(
            <option key={r.code} value={r.code}>{r.label}</option>
          ))}
        </select>
      </Sec>
      <Sec label="Commentaire (optionnel)" last>
        <textarea className="cp-textarea" value={note} onChange={e=>onNote(e.target.value)} rows={2}
          placeholder="Précisez si besoin…" style={{minHeight:60}} />
      </Sec>
    </Modal>
  );
}

/* ═══════════════════════════════════════════════════════════════
   RESCHEDULE MODAL
═══════════════════════════════════════════════════════════════ */
function RsModal({ m, onClose, date, time, sub, onDate, onTime, onSubmit }: {
  m:Meeting; onClose:()=>void;
  date:string; time:string; sub:boolean;
  onDate:(v:string)=>void; onTime:(v:string)=>void; onSubmit:()=>void;
}) {
  const name = m.contact ? [m.contact.firstName,m.contact.lastName].filter(Boolean).join(" ") || "Contact" : m.company?.name ?? "Contact entreprise";
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Entreprise inconnue";
  const tmrw=new Date(); tmrw.setDate(tmrw.getDate()+1); tmrw.setHours(10,0,0,0);
  const minParts = new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TZ, year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false })
    .formatToParts(tmrw).reduce((a,p)=>{a[p.type]=p.value;return a;},{} as Record<string,string>);
  const minDateTime=`${minParts.year}-${minParts.month}-${minParts.day}T${minParts.hour}:${minParts.minute}`;
  const dateTimeValue = date && time ? `${date}T${time}` : "";

  const handleDateTimeChange = (value: string) => {
    if (!value) { onDate(""); onTime("10:00"); return; }
    onDate(value.slice(0, 10));
    onTime(value.slice(11, 16));
  };

  return (
    <Modal title="Demander un report" subtitle={`${name} · ${companyName}`} onClose={onClose}
      footer={<>
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" onClick={onSubmit} disabled={!date} loading={sub}>
          <CalendarClock style={{width:14,height:14}} />Envoyer la demande
        </Btn>
      </>}>

      <Sec>
        <div style={{display:"flex",alignItems:"center",gap:14,padding:"14px 16px",background:tk.surfaceRaised,borderRadius:12,border:`1px solid color-mix(in oklab, ${tk.accent} 10%, transparent)`}}>
          <div style={{width:40,height:40,borderRadius:12,background:tk.accentLight,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
            <Calendar style={{width:17,height:17,color:tk.accentText}} />
          </div>
          <div>
            <div style={{fontSize:10,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:tk.ink4}}>Date actuelle</div>
            <div style={{fontSize:14,fontWeight:600,color:tk.ink,marginTop:2}}>{m.callbackDate ? fmtFull(m.callbackDate) : "Date à confirmer"}</div>
          </div>
        </div>
      </Sec>

      <Sec label="Nouvelle date souhaitée *">
        {/* Note: verify DateTimePicker / API use same timezone for multi-timezone users */}
        <DateTimePicker
          value={dateTimeValue}
          onChange={handleDateTimeChange}
          placeholder="Choisir date et heure…"
          min={minDateTime}
        />
      </Sec>

      <Sec last>
        <p style={{fontSize:11,color:tk.ink4,marginTop:4}}>L&apos;équipe vous recontactera pour confirmer le nouveau créneau.</p>
      </Sec>
    </Modal>
  );
}
