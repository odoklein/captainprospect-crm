"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useToast } from "@/components/ui";
import {
  Calendar, Search, X, ThumbsUp, Minus, ThumbsDown, XCircle,
  Mail, Phone, Linkedin, Download, Check, Loader2, Eye,
  MessageSquare, Edit3, Clock, FileSpreadsheet,
  Building2, MapPin, Video, Send, type LucideIcon,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import {
  hasMeetingStarted,
  isNoShowReportWindowOpen,
  NO_SHOW_REPORT_WINDOW_HOURS,
} from "@/lib/meetings/noShowWindow";
import { getMeetingCancellationLabel } from "@/lib/constants/meetingCancellationReasons";
import { MeetingsSkeleton } from "@/components/client/skeletons";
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
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=Inter:wght@300;400;500;600;700&display=swap');

.cp-page *, .cp-page *::before, .cp-page *::after { box-sizing: border-box; }
.cp-page { font-family: 'Inter', system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }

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

/* ── Field ── */
.cp-field { display: flex; flex-direction: column; gap: 2px; }
.cp-field-lbl { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: ${tk.ink4}; }
.cp-field-val { font-size: 13px; color: ${tk.ink2}; font-weight: 500; }
.cp-field-nil { font-size: 13px; color: ${tk.ink4}; }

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
  createdAt?: string;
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
    email?: string | null;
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
  campaign: { id?: string; name: string; mission: { id?: string; name: string } };
  sdr?: { id?: string; name: string | null } | null;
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
    id?: string;
    outcome: string;
    recontactRequested: string;
    clientNote?: string | null;
  } | null;
  meetingType?: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | string | null;
  meetingAddress?: string | null;
  meetingJoinUrl?: string | null;
  meetingPhone?: string | null;
}

type TabId      = "upcoming" | "past" | "cancelled" | "all";
type RdvStatus  = "upcoming" | "past" | "cancelled";
type ModalType  = null | "detail" | "feedback";

/* ═══════════════════════════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════════════════════════ */
const getRdvStatus = (m: Meeting): RdvStatus => {
  if (m.result === "MEETING_CANCELLED") return "cancelled";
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

const fmtFull = (s: string) => new Date(s).toLocaleDateString("fr-FR", {
  weekday: "long", day: "numeric", month: "long", year: "numeric",
});
const fmtCard = (s: string) => {
  const d = new Date(s);
  return {
    day:   d.getDate(),
    month: d.toLocaleDateString("fr-FR", { month: "short" }).replace(".", "").toUpperCase(),
    time:  d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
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

const RECONTACT_OPTS = [
  { value:"YES",   label:"Oui" },
  { value:"MAYBE", label:"Peut-être" },
  { value:"NO",    label:"Non" },
] as const;

const MTY: Record<string, { label:string; Icon:LucideIcon }> = {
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
  const f  = (d: Date)   => `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
  const end = new Date(dt.getTime()+30*60000);
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Client";
  const txt = ["BEGIN:VCALENDAR","VERSION:2.0",`PRODID:${brandIcsProdId("RDV", brand)}`,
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
    return [d ? d.toLocaleDateString("fr-FR") : "",d ? d.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}) : "",
      S[getRdvStatus(m)].label,m.campaign.mission.name,m.campaign.name,
      c?.firstName??"",c?.lastName??"",c?.title??"",c?.email??"",
      c?.phone??"",c?.linkedin??"",co?.name??"",
      co?.industry??"",co?.country??"",
      co?.size??"",co?.website??"",m.note??"",
      fb?(OM[fb.outcome]?.label??fb.outcome):"",
      fb?.recontactRequested??"",fb?.clientNote??"",
    ].map(String).map(esc);
  });
  const hdrs=["Date","Heure","Statut","Mission","Campagne","Prénom","Nom","Poste","Email","Téléphone",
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

function MeetingTypeTag({ type }: { type: string }) {
  const t = MTY[type];
  if (!t) return null;
  const { label, Icon } = t;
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

type BV = "primary"|"secondary"|"ghost";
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
export default function CommercialPortalMeetingsPage() {
  const toast = useToast();

  const [meetings, setMeetings]   = useState<Meeting[]>([]);
  const [loading, setLoading]     = useState(true);
  const [tab, setTab]             = useState<TabId>("upcoming");
  const [q, setQ]                 = useState("");

  const [modal, setModal]         = useState<ModalType>(null);
  const [sel, setSel]             = useState<Meeting|null>(null);

  const [fbOut, setFbOut]         = useState("");
  const [fbRecontact, setFbRecontact] = useState("");
  const [fbNote, setFbNote]       = useState("");
  const [fbSub, setFbSub]         = useState(false);
  const [fbDone, setFbDone]       = useState(false);

  useEffect(()=>{
    (async()=>{
      setLoading(true);
      try {
        const res = await fetch("/api/commercial/meetings");
        const json = await res.json();
        if (json.success && json.data) setMeetings(json.data.allMeetings??[]);
      } catch(e){ console.error(e); }
      finally { setLoading(false); }
    })();
  },[]);

  const stats = useMemo(()=>{
    const s = {upcoming:0,past:0,cancelled:0,all:meetings.length};
    meetings.forEach(m=>{ s[getRdvStatus(m)]++; });
    return s;
  },[meetings]);

  const searchFilter = useMemo(() => {
    if (!q.trim()) return () => true;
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
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(lq);
    };
  }, [q]);

  const filtered = useMemo(()=>{
    let list = tab==="all" ? meetings : meetings.filter(m=>getRdvStatus(m)===tab);
    list = list.filter(searchFilter);
    return list.sort((a,b)=>{
      const da=a.callbackDate ? new Date(a.callbackDate).getTime() : 0;
      const db=b.callbackDate ? new Date(b.callbackDate).getTime() : 0;
      return tab==="upcoming" ? da-db : db-da;
    });
  },[meetings,tab,searchFilter]);

  const tabCounts = useMemo(() => {
    const base = q.trim() ? meetings.filter(searchFilter) : meetings;
    return {
      all: base.length,
      upcoming: base.filter(m => getRdvStatus(m)==="upcoming").length,
      past: base.filter(m => getRdvStatus(m)==="past").length,
      cancelled: base.filter(m => getRdvStatus(m)==="cancelled").length,
    };
  }, [meetings, q, searchFilter]);

  useEffect(()=>{
    if (!loading && stats.upcoming===0 && stats.past>0 && tab==="upcoming") setTab("past");
  },[loading,stats,tab]);

  const openModal = (m:Meeting, t:ModalType) => {
    setSel(m);
    if (t==="feedback"){
      setFbOut(m.meetingFeedback?.outcome??"");
      setFbRecontact(m.meetingFeedback?.recontactRequested??"");
      setFbNote(m.meetingFeedback?.clientNote??"");
      setFbDone(false);
    }
    setModal(t);
  };
  const closeModal = useCallback(()=>setModal(null),[]);

  // « Mon avis » reminder: ?avis=<actionId> (or its event when already on this page) opens that feedback.
  useEffect(()=>{
    if (loading) return;
    const openById = (id:string)=>{
      const m = meetings.find(x=>x.id===id);
      if (m) openModal(m,"feedback"); else toast.error("Rendez-vous introuvable");
    };
    const params = new URLSearchParams(window.location.search);
    const avis = params.get("avis");
    if (avis){
      params.delete("avis");
      const qs = params.toString();
      window.history.replaceState(window.history.state,"",`${window.location.pathname}${qs?`?${qs}`:""}${window.location.hash}`);
      openById(avis);
    }
    const onOpen = (e:Event)=>{ const id=(e as CustomEvent<{actionId?:string}>).detail?.actionId; if (id) openById(id); };
    window.addEventListener("cp:open-meeting-feedback",onOpen);
    return ()=>window.removeEventListener("cp:open-meeting-feedback",onOpen);
    // openModal / toast only call setters; re-subscribing on every render is pointless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loading,meetings]);

  const submitFeedback = async ()=>{
    if (!sel||!fbOut||!fbRecontact) return;
    setFbSub(true);
    try {
      const isEditing = !!sel.meetingFeedback;
      const method = isEditing ? "PATCH" : "POST";
      const r = await fetch(`/api/commercial/meetings/${sel.id}/feedback`,{
        method, headers:{"Content-Type":"application/json"},
        body:JSON.stringify({outcome:fbOut,recontactRequested:fbRecontact,clientNote:fbNote||null}),
      });
      const j=await r.json();
      if (j.success){
        setFbDone(true);
        setMeetings(p=>p.map(m=>m.id===sel.id?{...m,meetingFeedback:j.data}:m));
        toast.success("Feedback enregistré","Votre retour a été enregistré.");
        setTimeout(closeModal,1400);
        window.dispatchEvent(new Event("cp:meeting-feedback-saved"));
      }
      else toast.error("Erreur",j.error??"Une erreur est survenue.");
    } catch { toast.error("Erreur","Impossible de soumettre votre retour."); }
    finally { setFbSub(false); }
  };

  if (loading) return <MeetingsSkeleton />;

  const STAT_CFG=[
    {key:"upcoming"   as const, label:"À venir",  stripe:tk.green  },
    {key:"past"       as const, label:"Passés",   stripe:"var(--ds-line-strong)" },
    {key:"cancelled"  as const, label:"Annulés",  stripe:tk.red    },
  ];

  const TABS: {id:TabId; label:string}[] = [
    {id:"all",label:"Tous"},{id:"upcoming",label:"À venir"},
    {id:"past",label:"Passés"},
    {id:"cancelled",label:"Annulés"},
  ];

  return (
    <div className="space-y-6 pb-12">
      <style dangerouslySetInnerHTML={{__html:GLOBAL_CSS}} />

      {/* ── Header ─────────────────────────────────────────── */}
      <header className="cp-enter flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight leading-tight m-0">
            Mes rendez-vous
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-normal">
            Consultez vos rendez-vous assignés et donnez votre feedback.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="cp-search relative w-[260px]">
            <Search className="cp-search-ico absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input className="cp-input w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-primary-500" type="search" placeholder="Contact, entreprise…" value={q} onChange={e=>setQ(e.target.value)} aria-label="Rechercher" />
            {q && <button className="cp-search-clr absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" onClick={()=>setQ("")} aria-label="Effacer"><X className="w-3.5 h-3.5" /></button>}
          </div>
          <button className="cp-btn cp-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 border border-slate-200 rounded-xl text-sm font-semibold bg-white text-slate-700 hover:bg-slate-50 transition-colors" onClick={()=>genCSV(filtered)}>
            <FileSpreadsheet className="w-4 h-4" />Exporter{filtered.length ? ` (${filtered.length} RDV)` : ""}
          </button>
        </div>
      </header>

      {/* ── Stats ──────────────────────────────────────────── */}
      <div className="cp-enter grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6" style={{animationDelay:"0.05s"}}>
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
              onDetail={()=>openModal(meeting,"detail")}
              onFeedback={()=>openModal(meeting,"feedback")}
            />
          ))}
        </ul>
      )}

      {/* ── Modals ─────────────────────────────────────────── */}
      {modal==="detail" && sel && (
        <DetailModal m={sel} onClose={closeModal}
          onFeedback={()=>openModal(sel,"feedback")}
        />
      )}
      {modal==="feedback" && sel && (
        <FbModal m={sel} onClose={closeModal}
          out={fbOut} recontact={fbRecontact} note={fbNote} done={fbDone} sub={fbSub}
          onOut={setFbOut} onRecontact={setFbRecontact} onNote={setFbNote} onSubmit={submitFeedback}
        />
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MEETING CARD
═══════════════════════════════════════════════════════════════ */
function Card({
  m, idx, onDetail, onFeedback,
}: {
  m:Meeting; idx:number;
  onDetail:()=>void; onFeedback:()=>void;
}) {
  const st     = getRdvStatus(m);
  const sm     = S[st];
  const fb     = m.meetingFeedback;
  const up     = st==="upcoming";
  const dt     = m.callbackDate ? fmtCard(m.callbackDate) : null;

  return (
    <li className={cn("cp-card cp-enter", up&&"cp-card-upcoming")}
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
            {m.meetingType && MTY[m.meetingType] && (
              <Pill label={MTY[m.meetingType].label} Icon={MTY[m.meetingType].Icon} color={tk.ink3} bg="var(--ds-surface-3)" border="rgba(0,0,0,0.07)" />
            )}
            <Pill label={m.campaign.mission.name} color={tk.accentText} bg={tk.accentLight} border={`color-mix(in oklab, ${tk.accent} 18%, transparent)`} />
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

          {/* Feedback badge */}
          {fb && (
            <div style={{display:"flex",alignItems:"center",gap:7}}>
              <span style={{fontSize:11.5,color:tk.ink4}}>Votre feedback :</span>
              <Pill label={OM[fb.outcome]?.label??fb.outcome} color={OM[fb.outcome]?.color??tk.ink3} bg={OM[fb.outcome]?.bg??"var(--ds-surface-3)"} />
            </div>
          )}
        </div>

        {/* Actions */}
        <div style={{width:145,flexShrink:0,display:"flex",flexDirection:"column",justifyContent:"center",gap:5,padding:"10px 10px",borderLeft:`1px solid ${tk.border}`}}>
          <button type="button" className="cp-action" onClick={onDetail}>
            <Eye style={{width:12,height:12}} />Voir la fiche
          </button>
          {!fb && st!=="cancelled" && (
            <button type="button" className="cp-action prim" onClick={onFeedback}>
              <MessageSquare style={{width:12,height:12}} />Feedback
            </button>
          )}
          {fb && (
            <button type="button" className="cp-action" onClick={onFeedback}>
              <Edit3 style={{width:12,height:12}} />Modifier feedback
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

/* ═══════════════════════════════════════════════════════════════
   DETAIL MODAL
═══════════════════════════════════════════════════════════════ */
function DetailModal({ m, onClose, onFeedback }: {
  m:Meeting; onClose:()=>void; onFeedback:()=>void;
}) {
  const st = getRdvStatus(m);
  const sm = S[st];
  const fb = m.meetingFeedback;
  const cn_name = m.contact ? [m.contact.firstName,m.contact.lastName].filter(Boolean).join(" ") || "Contact" : m.company?.name ?? "Contact entreprise";
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Entreprise inconnue";
  const company = m.contact?.company ?? m.company;

  return (
    <Modal wide title="Fiche du rendez-vous" subtitle={`${cn_name} · ${companyName}`} onClose={onClose}
      footer={<>
        {!fb && st!=="cancelled" && <Btn variant="primary" onClick={onFeedback}><MessageSquare style={{width:14,height:14}} />Donner mon feedback</Btn>}
        {fb && <Btn variant="secondary" onClick={onFeedback}><Edit3 style={{width:14,height:14}} />Modifier mon feedback</Btn>}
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
              {m.meetingType && MTY[m.meetingType] && <MeetingTypeTag type={m.meetingType} />}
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

      {/* Fiche RDV */}
      {m.rdvFiche && (
        <Sec label="Fiche RDV">
          {m.rdvFicheUpdatedAt && (
            <p style={{fontSize:10.5,color:tk.ink4,marginBottom:10}}>
              Dernière mise à jour : {new Date(m.rdvFicheUpdatedAt).toLocaleString("fr-FR")}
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
      {fb && (
        <Sec label="Votre feedback" last>
          <div style={{padding:16,borderRadius:12,background:tk.greenLight,border:"1px solid rgba(18,160,92,0.2)"}}>
            <div style={{display:"flex",flexWrap:"wrap",gap:7,marginBottom:fb.clientNote?10:0}}>
              <Pill label={OM[fb.outcome]?.label??fb.outcome} color={OM[fb.outcome]?.color??tk.ink3} bg={OM[fb.outcome]?.bg??"var(--ds-surface-3)"} />
              {fb.recontactRequested && (
                <Pill label={`Recontact : ${fb.recontactRequested==="YES"?"Oui":fb.recontactRequested==="NO"?"Non":"Peut-être"}`} color={tk.ink3} bg="var(--ds-surface-3)" />
              )}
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
function FbModal({ m, onClose, out, recontact, note, done, sub, onOut, onRecontact, onNote, onSubmit }: {
  m:Meeting; onClose:()=>void;
  out:string; recontact:string; note:string; done:boolean; sub:boolean;
  onOut:(v:string)=>void; onRecontact:(v:string)=>void; onNote:(v:string)=>void; onSubmit:()=>void;
}) {
  const brand = useBrand();
  const name = m.contact ? [m.contact.firstName,m.contact.lastName].filter(Boolean).join(" ") || "Contact" : m.company?.name ?? "Contact entreprise";
  const companyName = m.contact?.company?.name ?? m.company?.name ?? "Entreprise inconnue";
  const isEditing = !!m.meetingFeedback;
  // The API refuses a fresh NO_SHOW past 48h, so don't offer it here. An
  // already-recorded no-show stays selectable, otherwise editing an old
  // feedback would be impossible without changing its outcome.
  const noShowOpen = isNoShowReportWindowOpen(m.callbackDate)
    || m.meetingFeedback?.outcome === "NO_SHOW";
  // Nobody can be absent from a RDV that has not started yet.
  const started = hasMeetingStarted(m.callbackDate);
  const noShowLockReason = !started
    ? "Le signalement « Absent » sera possible à partir de l'heure du rendez-vous."
    : !noShowOpen
      ? `Le signalement « Absent » est ouvert pendant ${NO_SHOW_REPORT_WINDOW_HOURS}h après le rendez-vous. Ce délai est dépassé : contactez votre manager, qui pourra le remonter manuellement.`
      : null;

  if (done) return (
    <Modal title="Feedback enregistré" onClose={onClose}
      footer={<Btn variant="primary" onClick={onClose}>Fermer</Btn>}>
      <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"56px 32px",textAlign:"center"}}>
        <div className="cp-done-ico"><Check style={{width:28,height:28,color:tk.green}} /></div>
        <h3 style={{fontFamily:"'DM Sans','Inter',system-ui,sans-serif",fontSize:22,fontWeight:600,color:tk.ink,margin:"0 0 8px"}}>
          Merci pour votre retour
        </h3>
        <p style={{fontSize:13.5,color:tk.ink3,maxWidth:280,lineHeight:1.6,margin:0}}>
          Votre feedback a été enregistré avec succès.
        </p>
      </div>
    </Modal>
  );

  return (
    <Modal title={isEditing ? "Modifier le feedback" : "Feedback sur le rendez-vous"} subtitle={`${name} · ${companyName}`} onClose={onClose}
      footer={<>
        <span style={{fontSize:11,color:tk.ink4,marginRight:"auto"}}>* champs requis</span>
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" onClick={onSubmit} disabled={!out||!recontact} loading={sub}>
          <Send style={{width:13,height:13}} />{isEditing ? "Mettre à jour" : "Envoyer le feedback"}
        </Btn>
      </>}>

      <Sec label="Comment s'est passé ce rendez-vous ? *">
        <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:10}}>
          {OUTCOME_OPTS.map(({value,label,Icon})=>{
            const sel=out===value; const meta=OM[value];
            const locked = value==="NO_SHOW" && !!noShowLockReason;
            return (
              <button key={value} type="button" aria-pressed={sel} onClick={()=>onOut(value)}
                disabled={locked}
                title={locked?noShowLockReason!:undefined}
                className={cn("cp-outcome",sel&&"sel")}
                style={{borderColor:sel?meta.color:tk.border,background:sel?meta.bg:tk.surface,color:sel?meta.color:tk.ink3,opacity:locked?0.45:1,cursor:locked?"not-allowed":"pointer"}}>
                <div className="cp-outcome-ico" style={{background:sel?meta.iconBg:"var(--ds-surface-3)",color:sel?"#fff":tk.ink4}}>
                  <Icon style={{width:17,height:17}} />
                </div>
                {label}
              </button>
            );
          })}
        </div>
        {noShowLockReason && (
          <p style={{fontSize:11.5,lineHeight:1.5,color:tk.ink3,marginTop:10}}>
            {noShowLockReason}
          </p>
        )}
      </Sec>

      <Sec label="Recontacter ce prospect ? *">
        <div style={{display:"flex",gap:8}}>
          {RECONTACT_OPTS.map(({value,label})=>(
            <button key={value} type="button" aria-pressed={recontact===value} onClick={()=>onRecontact(value)}
              className={cn("cp-recontact",recontact===value&&"sel")} style={{flex:1}}>
              {label}
            </button>
          ))}
        </div>
        {/* An absence: say what the recontact choice triggers before it is sent. */}
        {out==="NO_SHOW" && recontact && (
          <p aria-live="polite" style={{fontSize:12,lineHeight:1.5,color:tk.ink2,marginTop:10}}>
            {recontact==="YES"
              ? "L'équipe rappelle le prospect pour replanifier le RDV. Dès qu'il est replanifié, il repasse « À venir »."
              : recontact==="MAYBE"
                ? "L'équipe reviendra vers vous avant de rappeler le prospect."
                : "Le RDV est clôturé comme absent : le prospect ne sera pas rappelé."}
          </p>
        )}
      </Sec>

      <Sec label="Commentaire" last>
        <textarea className="cp-textarea" value={note} onChange={e=>onNote(e.target.value)} rows={4}
          placeholder="Points clés abordés, impressions, prochaines étapes…"
          style={{minHeight:100}} />
        <p style={{fontSize:11,color:tk.ink4,marginTop:8}}>Visible par votre équipe {brand.name}.</p>
      </Sec>
    </Modal>
  );
}
