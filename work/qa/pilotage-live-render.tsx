// Static render of the Pilotage « En direct » hero with sample data (no server, no DB).
import { renderToStaticMarkup } from "react-dom/server";
import type { LiveMember, PilotageLivePayload } from "@/lib/manager-pilotage/live";
const mod = async (p: string) => { const m: any = await import(p); return m.default && !m.LiveHero && !m.presenceCounts ? m.default : m; };
const { LiveHero } = await mod("@/components/manager/pilotage/LiveHero");
const { presenceCounts } = await mod("@/lib/manager-pilotage/live");

const base = { silentMinutes: null, sessionSeenAt: null, mission: { id: "m1", name: "Acme" }, nextStart: null, calls: 22, expected: 30, dayQuota: 80, meetings: 1, callSeconds: null, ringing: false, callLabel: null };
const team: LiveMember[] = [
  { ...base, id: "a", name: "Anaïs Martin", presence: "silent", silentMinutes: 27 },
  { ...base, id: "b", name: "Bilel Haddad", presence: "on_call", callSeconds: 134, callLabel: "Durand SAS" },
  { ...base, id: "c", name: "Chloé Petit", presence: "active" },
  { ...base, id: "d", name: "David Roux", presence: "crm_open", expected: null },
  { ...base, id: "e", name: "Emma Leroy", presence: "break", nextStart: 14 * 60 },
];
const data: PilotageLivePayload = {
  generatedAt: new Date().toISOString(),
  today: { key: "2026-12-16", minute: 10 * 60 + 12 },
  team,
  counts: presenceCounts(team),
  missions: [{ id: "m1", name: "Acme", client: "Acme SA", sdrs: [{ id: "b", name: "Bilel Haddad", presence: "on_call" }], calls60: 31, reached60: 8, callsToday: 120, meetingsToday: 2, lastActionAt: null }],
  pulse: { calls: 142, reached: 37, meetings: 3, before: { day: "2026-12-15", calls: 130, reached: 40, meetings: 3 } },
  feed: [
    { id: "1", kind: "meeting", at: new Date().toISOString(), sdr: "Chloé Petit", label: "Durand SAS", href: "/manager/rdv" },
    { id: "2", kind: "conversation", at: new Date(Date.now() - 6e5).toISOString(), sdr: "Bilel Haddad", label: "Bolt", seconds: 312, href: "/manager/appels" },
    { id: "3", kind: "email_open", at: new Date(Date.now() - 9e5).toISOString(), sdr: null, label: "Cargo", href: null },
  ],
};
const html = renderToStaticMarkup(<LiveHero data={data} loading={false} />);
const checks = ["En direct · 10:12", "SDR au travail sur 5", "En appel · 2:14 · Durand SAS", "Inactif en créneau · 27 min", "Pause · reprise 14:00", "CRM ouvert", "Missions en cours", "31 appels / h, 8 joints", "RDV pris", "Conversation", "5:12", "Mail ouvert", "+12", "−3"];
const missing = checks.filter((c) => !html.includes(c.replace(/'/g, "&#x27;")));
console.log(missing.length ? `MISSING: ${missing.join(" | ")}` : `OK: ${checks.length} checks, ${html.length} chars`);
