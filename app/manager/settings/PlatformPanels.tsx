"use client";

// ============================================
// Manager settings — the "Plateforme" half: team call objective, transactional
// emails (sender + RDV template), Leexi, master password. Same settings and
// endpoints as before; each panel now loads only when its section is opened.
// ============================================

import { useEffect, useRef, useState } from "react";
import {
    AlertTriangle, Code2, Eye, Inbox, Key, Link2, Loader2, Mail, Megaphone, PhoneCall, RotateCcw,
    ShieldCheck, PenLine, Variable,
} from "@/components/icons";
import { useToast } from "@/components/ui";
import { cn } from "@/lib/utils";
import { RDV_TEMPLATE_VARIABLES } from "@/lib/email/templates/rdv-notification";
import { PACE_DEFAULTS, PACE_LIMITS, PACE_THRESHOLDS } from "@/lib/sdr-pace/pace";
import { SegmentedControl, Shimmer, StatusPill } from "@/components/accueil/AccueilUI";
import {
    DANGER_BUTTON, Field, FormStatus, INPUT, Notice, PRIMARY_BUTTON, SaveBar, SECONDARY_BUTTON, SettingsCard, SettingsLinkRow,
} from "@/components/settings/SettingsUI";
import { NotetakerKeyHelp } from "@/components/notetakers/NotetakerKeyHelp";
import { NotetakerLogo } from "@/components/notetakers/NotetakerLogo";

async function call<T = unknown>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const json = await res.json().catch(() => null);
    if (!json?.success) throw new Error(json?.error || "Erreur lors de la sauvegarde");
    return json.data as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
});

const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : "Erreur de connexion");

// ════════════════════════════════════════════════════════════════════════════
// Équipe
// ════════════════════════════════════════════════════════════════════════════

export function TeamGoalsPanel() {
    const toast = useToast();
    const [loaded, setLoaded] = useState(false);
    const [quota, setQuota] = useState(String(PACE_DEFAULTS.dailyQuota));
    const [hours, setHours] = useState(String(PACE_DEFAULTS.targetHours));
    const [saved, setSaved] = useState<{ dailyQuota: number; targetHours: number } | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        call<{ dailyQuota: number; targetHours: number }>("/api/system-config/sdr-pace")
            .then((d) => {
                setQuota(String(d.dailyQuota));
                setHours(String(d.targetHours));
                setSaved({ dailyQuota: d.dailyQuota, targetHours: d.targetHours });
            })
            .catch(() => {})
            .finally(() => setLoaded(true));
    }, []);

    const q = Number(quota);
    const h = Number(hours);
    const valid =
        quota.trim() !== "" && hours.trim() !== "" &&
        Number.isInteger(q) && q >= PACE_LIMITS.dailyQuota.min && q <= PACE_LIMITS.dailyQuota.max &&
        Number.isFinite(h) && h >= PACE_LIMITS.targetHours.min && h <= PACE_LIMITS.targetHours.max;
    const dirty = saved === null || saved.dailyQuota !== q || saved.targetHours !== h;

    // Cumulative checkpoints for the values being typed (same rounding as the SDR indicator)
    const checkpoints = valid
        ? Array.from({ length: Math.floor(h) }, (_, i) => i + 1).map((hh) => ({ hours: hh, calls: Math.ceil((q * hh) / h - 1e-9) }))
        : [];

    const save = async () => {
        if (!valid) {
            setError(
                `Quota : entier entre ${PACE_LIMITS.dailyQuota.min} et ${PACE_LIMITS.dailyQuota.max} — ` +
                `durée : entre ${PACE_LIMITS.targetHours.min} et ${PACE_LIMITS.targetHours.max} h`,
            );
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const d = await call<{ dailyQuota: number; targetHours: number }>("/api/system-config/sdr-pace", jsonInit("PUT", { dailyQuota: q, targetHours: h }));
            setSaved({ dailyQuota: d.dailyQuota, targetHours: d.targetHours });
            toast.success("Objectif enregistré", "Appliqué immédiatement à tous les SDR.");
        } catch (e) {
            setError(errorText(e));
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <SettingsCard
                icon={PhoneCall}
                title="Objectif d'appels quotidien"
                subtitle="Le même pour tous les SDR, appliqué tout de suite. Il règle leur tableau de bord et leurs alertes de rythme ; le quota de paie RH ne change pas."
                right={saved ? <StatusPill tone="emerald" pulse>{saved.dailyQuota} appels / {saved.targetHours} h</StatusPill> : undefined}
            >
                {!loaded ? (
                    <Shimmer className="h-40" />
                ) : (
                    <div className="space-y-5">
                        <div className="flex flex-wrap items-end gap-3">
                            <Field label="Appels par jour" className="w-40">
                                {(id) => (
                                    <input
                                        id={id}
                                        type="number"
                                        inputMode="numeric"
                                        min={PACE_LIMITS.dailyQuota.min}
                                        max={PACE_LIMITS.dailyQuota.max}
                                        step={1}
                                        value={quota}
                                        onChange={(e) => { setQuota(e.target.value); setError(null); }}
                                        className={cn(INPUT, "tabular-nums")}
                                    />
                                )}
                            </Field>
                            <Field label="Heures d'appel effectif" className="w-44">
                                {(id) => (
                                    <input
                                        id={id}
                                        type="number"
                                        inputMode="decimal"
                                        min={PACE_LIMITS.targetHours.min}
                                        max={PACE_LIMITS.targetHours.max}
                                        step={0.5}
                                        value={hours}
                                        onChange={(e) => { setHours(e.target.value); setError(null); }}
                                        className={cn(INPUT, "tabular-nums")}
                                    />
                                )}
                            </Field>
                            <div className="pb-[3px]">
                                <SegmentedControl
                                    ariaLabel="Raccourcis de quota"
                                    value={[70, 80, 90].includes(q) ? String(q) : ""}
                                    onChange={(v) => { setQuota(v); setError(null); }}
                                    options={[70, 80, 90].map((n) => ({ value: String(n), label: `${n} appels` }))}
                                />
                            </div>
                            <button type="button" onClick={save} disabled={saving || !valid || !dirty} className={cn(PRIMARY_BUTTON, "ml-auto")}>
                                {saving ? <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden /> : <PhoneCall className="w-4 h-4 text-emerald-400" aria-hidden />}
                                {saving ? "Enregistrement…" : "Enregistrer l'objectif"}
                            </button>
                        </div>

                        {valid && (
                            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                                <p className="text-xs font-semibold text-zinc-500">
                                    Rythme théorique :{" "}
                                    <strong className="text-zinc-900 font-semibold">
                                        {new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(q / h)} appels/heure
                                    </strong>
                                    {" "}· objectif cumulé attendu :
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {checkpoints.map((c) => (
                                        <span key={c.hours} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-zinc-700 tabular-nums shadow-2xs">
                                            <span className="text-zinc-400">{c.hours} h</span> {c.calls}
                                        </span>
                                    ))}
                                    {!Number.isInteger(h) && (
                                        <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-emerald-50 border border-emerald-200/80 text-[11px] font-medium text-emerald-800 tabular-nums">
                                            <span className="text-emerald-600">{h} h</span> {q}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-2 pt-1">
                                    <StatusPill tone="emerald">Dans le rythme : &lt; {PACE_THRESHOLDS.behindFrom} appels de retard</StatusPill>
                                    <StatusPill tone="amber">À rattraper : {PACE_THRESHOLDS.behindFrom} à {PACE_THRESHOLDS.lateFrom - 1}</StatusPill>
                                    <StatusPill tone="rose">En retard : {PACE_THRESHOLDS.lateFrom} et plus</StatusPill>
                                </div>
                            </div>
                        )}
                        <FormStatus error={error} />
                    </div>
                )}
            </SettingsCard>
        </>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// Emails & modèles
// ════════════════════════════════════════════════════════════════════════════

interface TemplateData {
    key: string;
    name: string;
    subject: string;
    bodyHtml: string;
    isCustomized: boolean;
    defaultSubject: string;
    defaultBodyHtml: string;
}

const PREVIEW_VALUES: Record<string, string> = {
    "{{contactName}}": "Marie Dupont",
    "{{companyName}}": "Acme Corp",
    "{{missionName}}": "Mission Prospection Q2",
    "{{meetingDate}}": "lundi 10 mars 2026",
    "{{meetingTime}}": "14:30 (Paris)",
    "{{meetingTypeLabel}}": "Visioconférence",
    "{{meetingJoinUrl}}": "https://meet.google.com/abc-defg-hij",
    "{{meetingAddress}}": "12 Rue de la Paix, 75001 Paris",
    "{{meetingPhone}}": "+33 6 12 34 56 78",
    "{{portalUrl}}": "#",
};

function fillPreview(text: string): string {
    return Object.entries(PREVIEW_VALUES).reduce((acc, [k, v]) => acc.replaceAll(k, v), text);
}

export function EmailsPanel() {
    const [sender, setSender] = useState<{ from: string; source: "settings" | "env" | "none" } | null>(null);

    return (
        <>
            <SenderCard onLoaded={setSender} />
            <RdvTemplateCard senderFrom={sender?.from || null} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <SettingsLinkRow
                    href="/manager/settings/security-email"
                    icon={ShieldCheck}
                    title="Emails de sécurité"
                    description="Récupération de mot de passe (lien) et codes de connexion."
                />
                <SettingsLinkRow
                    href="/manager/broadcasts"
                    icon={Megaphone}
                    title="Notifications automatiques"
                    description="Les emails envoyés à chaque RDV ou alerte, avec l'éditeur visuel et l'aperçu réel."
                />
                <SettingsLinkRow
                    href="/manager/emails/mailboxes"
                    icon={Inbox}
                    title="Boîtes mail de prospection"
                    description="Comptes Gmail, Outlook ou IMAP des missions : signatures, limites d'envoi, synchronisation."
                />
            </div>
        </>
    );
}

type SenderSource = "settings" | "env" | "none";
type BrandSender = { senderName: string; notificationsAddress: string };

/**
 * The one place that says who automatic emails come from. The name and the
 * address are the brand's (also used by calendar invites and PDFs); a full
 * « From » header can replace both for transactional emails. That override
 * used to sit in its own card, apart from the brand fields: two senders that
 * could disagree.
 */
function SenderCard({ onLoaded }: { onLoaded: (v: { from: string; source: SenderSource }) => void }) {
    const toast = useToast();
    const [base, setBase] = useState<BrandSender | null>(null);
    const [name, setName] = useState("");
    const [address, setAddress] = useState("");
    const [override, setOverride] = useState("");
    const [savedOverride, setSavedOverride] = useState("");
    const [source, setSource] = useState<SenderSource | null>(null);
    const [envFrom, setEnvFrom] = useState("");
    const [showOverride, setShowOverride] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        call<{ settings: BrandSender }>("/api/manager/brand")
            .then(({ settings }) => {
                setBase({ senderName: settings.senderName, notificationsAddress: settings.notificationsAddress });
                setName(settings.senderName);
                setAddress(settings.notificationsAddress);
            })
            .catch((e) => setError(errorText(e)));
        call<{ from: string; source: SenderSource }>("/api/system-config/transactional-email")
            .then((d) => {
                const own = d.source === "settings" ? d.from || "" : "";
                setSource(d.source);
                setEnvFrom(d.source === "env" ? d.from : "");
                setOverride(own);
                setSavedOverride(own);
                setShowOverride(Boolean(own));
                onLoaded(d);
            })
            .catch(() => setSource("none"));
    }, [onLoaded]);

    const baseDirty = !!base && (name.trim() !== base.senderName || address.trim() !== base.notificationsAddress);
    const overrideDirty = override.trim() !== savedOverride;

    const save = async () => {
        if (!name.trim() || !address.trim()) {
            setError("Le nom et l'adresse de l'expéditeur sont nécessaires.");
            return;
        }
        setSaving(true);
        setError(null);
        try {
            if (baseDirty) {
                const { settings } = await call<{ settings: BrandSender }>(
                    "/api/manager/brand",
                    jsonInit("PUT", { senderName: name.trim(), notificationsAddress: address.trim() }),
                );
                setBase({ senderName: settings.senderName, notificationsAddress: settings.notificationsAddress });
                setName(settings.senderName);
                setAddress(settings.notificationsAddress);
            }
            if (overrideDirty) {
                const next: { from: string; source: SenderSource } = override.trim()
                    ? { from: (await call<{ from: string }>("/api/system-config/transactional-email", jsonInit("PUT", { from: override.trim() }))).from || override.trim(), source: "settings" }
                    : await call<{ from: string; source: SenderSource }>("/api/system-config/transactional-email", { method: "DELETE" });
                const own = next.source === "settings" ? next.from : "";
                setSource(next.source);
                setEnvFrom(next.source === "env" ? next.from : "");
                setOverride(own);
                setSavedOverride(own);
                onLoaded(next);
            }
            toast.success("Expéditeur enregistré");
        } catch (e) {
            setError(errorText(e));
        } finally {
            setSaving(false);
        }
    };

    const reset = () => {
        if (base) {
            setName(base.senderName);
            setAddress(base.notificationsAddress);
        }
        setOverride(savedOverride);
        setShowOverride(Boolean(savedOverride));
        setError(null);
    };

    // What transactional emails really use: the override, else the server's SYSTEM_SMTP_FROM,
    // else the name above with the SMTP account's address (lib/email/transactional).
    const preview = override.trim()
        ? <>Les emails automatiques partent de <span className="font-medium text-ink break-all">{override.trim()}</span>.</>
        : source === "env"
            ? <>Les emails automatiques partent de <span className="font-medium text-ink break-all">{envFrom}</span>, fixé par le serveur.</>
            : <>Les emails automatiques partent au nom de <span className="font-medium text-ink">« {name.trim()} »</span>, avec l&apos;adresse du compte d&apos;envoi.</>;

    return (
        <>
            <SettingsCard
                icon={Mail}
                title="Expéditeur"
                subtitle="Ce que vos clients et vos équipes lisent dans le champ « De » des emails automatiques, dont la confirmation de RDV."
            >
                {!base || source === null ? (
                    <Shimmer className="h-24" />
                ) : (
                    <div className="space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <Field label="Nom" hint="Le nom de l'agence, en général.">
                                {(id) => <input id={id} value={name} onChange={(e) => { setName(e.target.value); setError(null); }} maxLength={120} className={INPUT} />}
                            </Field>
                            <Field label="Adresse des notifications" hint="Utilisée par les notifications et les invitations de RDV.">
                                {(id) => <input id={id} type="email" value={address} onChange={(e) => { setAddress(e.target.value); setError(null); }} className={INPUT} />}
                            </Field>
                        </div>
                        {showOverride ? (
                            <Field
                                label="« De » complet, à la place du nom et de l'adresse"
                                hint="Pour envoyer depuis un autre domaine. Videz le champ pour revenir au nom et à l'adresse."
                            >
                                {(id) => (
                                    <input
                                        id={id}
                                        value={override}
                                        onChange={(e) => { setOverride(e.target.value); setError(null); }}
                                        placeholder={`"${name.trim()}" <${address.trim()}>`}
                                        className={INPUT}
                                    />
                                )}
                            </Field>
                        ) : (
                            <button type="button" onClick={() => setShowOverride(true)} className="text-[13px] font-medium text-ink-2 underline underline-offset-2 hover:text-ink">
                                Utiliser un « De » complet à la place
                            </button>
                        )}
                        <p className="text-[13px] text-ink-3">{preview}</p>
                        <FormStatus error={error} />
                    </div>
                )}
            </SettingsCard>
            <SaveBar dirty={baseDirty || overrideDirty} saving={saving} onSave={() => void save()} onReset={reset} label="Enregistrer l'expéditeur" />
        </>
    );
}

function VarChip({ variable, onInsert }: { variable: { name: string; description: string }; onInsert: (name: string) => void }) {
    const [inserted, setInserted] = useState(false);
    return (
        <button
            type="button"
            title={variable.description}
            onClick={() => {
                onInsert(variable.name);
                setInserted(true);
                setTimeout(() => setInserted(false), 1200);
            }}
            className={cn(
                "inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border font-mono text-[11.5px] font-semibold transition-colors",
                "outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/45",
                inserted ? "bg-primary-50 border-primary-300 text-primary-700" : "bg-slate-50 border-slate-200 text-zinc-700 hover:border-primary-200 hover:bg-primary-50/60",
            )}
        >
            <span className={cn("w-1.5 h-1.5 rounded-full", inserted ? "bg-primary-500" : "bg-zinc-300")} aria-hidden />
            {variable.name}
        </button>
    );
}

function RdvTemplateCard({ senderFrom }: { senderFrom: string | null }) {
    const toast = useToast();
    const [template, setTemplate] = useState<TemplateData | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [subject, setSubject] = useState("");
    const [body, setBody] = useState("");
    const [baseline, setBaseline] = useState({ subject: "", body: "" });
    const [tab, setTab] = useState<"editor" | "preview">("editor");
    const [saving, setSaving] = useState(false);
    const [resetting, setResetting] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const gutterRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        call<TemplateData>("/api/system-templates/rdv_notification")
            .then((d) => {
                setTemplate(d);
                setSubject(d.subject);
                setBody(d.bodyHtml);
                setBaseline({ subject: d.subject, body: d.bodyHtml });
            })
            .catch(() => setLoadError(true));
    }, []);

    const dirty = template !== null && (subject !== baseline.subject || body !== baseline.body);

    const insertVariable = (v: string) => {
        setTab("editor");
        const ta = textareaRef.current;
        if (!ta) {
            setBody((prev) => prev + v);
            return;
        }
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        setBody(body.slice(0, start) + v + body.slice(end));
        setTimeout(() => {
            ta.focus();
            ta.setSelectionRange(start + v.length, start + v.length);
        }, 0);
    };

    const save = async () => {
        setSaving(true);
        try {
            await call("/api/system-templates/rdv_notification", jsonInit("PUT", { subject, bodyHtml: body }));
            setBaseline({ subject, body });
            setTemplate((t) => (t ? { ...t, isCustomized: true } : t));
            toast.success("Template sauvegardé", "Utilisé dès le prochain RDV confirmé.");
        } catch (e) {
            toast.error("Erreur", errorText(e));
        } finally {
            setSaving(false);
        }
    };

    const restoreDefault = async () => {
        if (!template) return;
        if (!window.confirm("Remettre le template par défaut ? Vos modifications seront perdues.")) return;
        setResetting(true);
        try {
            await fetch("/api/system-templates/rdv_notification", { method: "DELETE" });
            setSubject(template.defaultSubject);
            setBody(template.defaultBodyHtml);
            setBaseline({ subject: template.defaultSubject, body: template.defaultBodyHtml });
            setTemplate((t) => (t ? { ...t, isCustomized: false } : t));
            toast.success("Template par défaut restauré");
        } finally {
            setResetting(false);
        }
    };

    const lines = body.split("\n").length;

    return (
        <>
            <SettingsCard
                icon={Mail}
                title="Email de confirmation de RDV"
                subtitle="Envoyé automatiquement au client à chaque nouveau rendez-vous confirmé"
                right={
                    template?.isCustomized ? <StatusPill tone="indigo" icon={PenLine}>Personnalisé</StatusPill>
                        : template ? <StatusPill tone="slate">Par défaut</StatusPill>
                        : undefined
                }
            >
                {loadError ? (
                    <Notice tone="rose" icon={AlertTriangle}>Impossible de charger le template pour le moment.</Notice>
                ) : !template ? (
                    <div className="space-y-3"><Shimmer className="h-11" /><Shimmer className="h-64" /></div>
                ) : (
                    <div className="space-y-5">
                        <Field
                            label="Objet de l'email"
                            hint={<>Aperçu : <span className="font-semibold italic text-zinc-600">{fillPreview(subject) || "—"}</span></>}
                        >
                            {(id) => (
                                <input
                                    id={id}
                                    value={subject}
                                    onChange={(e) => setSubject(e.target.value)}
                                    placeholder="Ex : Votre RDV avec {{companyName}}…"
                                    className={cn(INPUT, "font-mono text-[13px]")}
                                />
                            )}
                        </Field>

                        <div>
                            <div className="flex items-center justify-between gap-2 mb-2">
                                <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
                                    <Variable className="w-3.5 h-3.5" aria-hidden /> Variables
                                </span>
                                <span className="text-[11px] font-semibold text-zinc-400">Cliquez pour insérer au curseur</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {RDV_TEMPLATE_VARIABLES.map((v) => <VarChip key={v.name} variable={v} onInsert={insertVariable} />)}
                            </div>
                        </div>

                        <div className="rounded-2xl border border-slate-200 overflow-hidden">
                            <div className="flex items-center justify-between gap-3 px-3 py-2 bg-slate-50 border-b border-slate-200">
                                <SegmentedControl
                                    ariaLabel="Mode d'affichage"
                                    value={tab}
                                    onChange={setTab}
                                    options={[
                                        { value: "editor", label: <span className="inline-flex items-center gap-1.5"><Code2 className="w-3.5 h-3.5" aria-hidden />Éditeur</span> },
                                        { value: "preview", label: <span className="inline-flex items-center gap-1.5"><Eye className="w-3.5 h-3.5" aria-hidden />Aperçu</span> },
                                    ]}
                                />
                                <span className="text-[11px] font-semibold text-zinc-400 tabular-nums">{lines} ligne{lines > 1 ? "s" : ""} · HTML</span>
                            </div>

                            {tab === "editor" ? (
                                <div className="relative bg-zinc-950">
                                    <div
                                        ref={gutterRef}
                                        aria-hidden
                                        className="absolute left-0 top-0 bottom-0 w-12 overflow-hidden pt-3 pr-3 text-right font-mono text-[11px] leading-[1.6rem] text-zinc-600 select-none pointer-events-none border-r border-white/5"
                                    >
                                        {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}
                                    </div>
                                    <textarea
                                        ref={textareaRef}
                                        aria-label="Corps HTML de l'email"
                                        value={body}
                                        onChange={(e) => setBody(e.target.value)}
                                        onScroll={(e) => {
                                            if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                                        }}
                                        rows={22}
                                        spellCheck={false}
                                        className="block w-full pl-16 pr-4 py-3 font-mono text-[12.5px] leading-[1.6rem] text-zinc-200 bg-transparent resize-y min-h-[380px] outline-none caret-emerald-400 selection:bg-emerald-500/25"
                                    />
                                </div>
                            ) : (
                                <div className="flex flex-col min-h-[380px]">
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 bg-white border-b border-slate-100 text-xs">
                                        <span className="font-medium text-zinc-500">De :</span>
                                        <span className="font-semibold text-zinc-700">{senderFrom || "Expéditeur par défaut (SYSTEM_SMTP_FROM)"}</span>
                                        <span className="font-medium text-zinc-500 ml-2">Objet :</span>
                                        <span className="font-semibold italic text-zinc-800 truncate">{fillPreview(subject)}</span>
                                    </div>
                                    <iframe
                                        srcDoc={fillPreview(body)}
                                        title="Aperçu email"
                                        className="flex-1 w-full border-0 min-h-[380px] bg-slate-100"
                                        sandbox="allow-same-origin"
                                    />
                                </div>
                            )}
                        </div>

                        {template.isCustomized && (
                            <button
                                type="button"
                                onClick={restoreDefault}
                                disabled={resetting}
                                className="group inline-flex items-center gap-2 text-xs font-medium text-zinc-500 hover:text-rose-600 transition-colors disabled:opacity-40 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/45"
                            >
                                <RotateCcw className="w-3.5 h-3.5 transition-transform duration-300 group-hover:-rotate-45" aria-hidden />
                                {resetting ? "Réinitialisation…" : "Restaurer le template par défaut"}
                            </button>
                        )}
                    </div>
                )}
            </SettingsCard>
            <SaveBar
                dirty={dirty}
                saving={saving}
                onSave={save}
                onReset={() => { setSubject(baseline.subject); setBody(baseline.body); }}
                message="Template modifié — non enregistré"
                label="Sauvegarder le template"
            />
        </>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// Intégrations
// ════════════════════════════════════════════════════════════════════════════

export function IntegrationsPanel() {
    const toast = useToast();
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [source, setSource] = useState<"settings" | "env" | "none" | null>(null);
    const [keyId, setKeyId] = useState("");
    const [keySecret, setKeySecret] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [testing, setTesting] = useState(false);
    const [checks, setChecks] = useState<Array<{ source: "settings" | "env"; ok: boolean; message: string }> | null>(null);

    // One result per configured key (Paramètres, then server env): says which one Leexi accepts.
    const test = async () => {
        setTesting(true);
        setChecks(null);
        try {
            setChecks(await call<Array<{ source: "settings" | "env"; ok: boolean; message: string }>>("/api/system-config/leexi/test"));
        } catch (e) {
            setError(errorText(e));
        } finally {
            setTesting(false);
        }
    };

    // We only care if Leexi is enabled; keys never leave the server
    useEffect(() => {
        call<{ enabled: boolean; source: "settings" | "env" | "none" }>("/api/system-config/leexi")
            .then((d) => {
                setEnabled(d.enabled);
                setSource(d.source);
            })
            .catch(() => setEnabled(false));
    }, []);

    const save = async () => {
        if (!keyId || !keySecret) {
            setError("Renseignez l'identifiant et le secret API Leexi");
            return;
        }
        setSaving(true);
        setError(null);
        try {
            await call("/api/system-config/leexi", jsonInit("PUT", { keyId, keySecret }));
            setEnabled(true);
            setSource("settings");
            setKeyId("");
            setKeySecret("");
            setChecks(null);
            toast.success("Leexi connecté", "Clé vérifiée auprès de Leexi et enregistrée.");
        } catch (e) {
            setError(errorText(e));
        } finally {
            setSaving(false);
        }
    };

    const disable = async () => {
        if (!window.confirm("Désactiver la connexion Leexi ? Les imports de sessions ne fonctionneront plus.")) return;
        setSaving(true);
        setError(null);
        try {
            const d = await call<{ enabled: boolean; source: "settings" | "env" | "none" }>("/api/system-config/leexi", { method: "DELETE" });
            setEnabled(d.enabled);
            setSource(d.source);
            toast.success("Leexi désactivé");
        } catch (e) {
            setError(errorText(e));
        } finally {
            setSaving(false);
        }
    };

    return (
        <SettingsCard
            icon={Link2}
            title="Leexi — CR & sessions"
            subtitle="Créez sessions et comptes-rendus directement depuis les transcriptions"
            right={
                enabled === true ? <StatusPill tone="emerald" icon={ShieldCheck} pulse>Active</StatusPill>
                    : enabled === false ? <StatusPill tone="slate">Inactive</StatusPill>
                    : undefined
            }
        >
            {enabled === null ? (
                <Shimmer className="h-28" />
            ) : (
                <div className="space-y-4">
                    <div className="flex items-start gap-3">
                        <NotetakerLogo id="leexi" size="md" />
                        <p className="text-sm font-medium text-zinc-600 leading-relaxed max-w-2xl">
                            Importez un appel Leexi dans « Nouveau client » (résumé, playbook et tâches lus par l&apos;IA) et créez sessions et
                            comptes rendus depuis les transcriptions. Les clés restent côté serveur, jamais dans le navigateur.
                        </p>
                    </div>
                    {!enabled && <NotetakerKeyHelp id="leexi" />}
                    {source === "env" && (
                        <Notice tone="amber" icon={AlertTriangle}>
                            <p className="font-medium text-amber-900">Leexi est actuellement configuré via les variables d&apos;environnement.</p>
                            <p>Vous pouvez surcharger cette configuration en enregistrant des clés ici.</p>
                        </Notice>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Field label="Identifiant API (KEY_ID)" icon={Key}>
                            {(id) => (
                                <input id={id} value={keyId} onChange={(e) => { setKeyId(e.target.value); setError(null); }} placeholder="leexi_xxx…" autoComplete="off" className={cn(INPUT, "pl-10 font-mono text-[13px]")} />
                            )}
                        </Field>
                        <Field label="Secret API (KEY_SECRET)" icon={ShieldCheck}>
                            {(id) => (
                                <input id={id} type="password" value={keySecret} onChange={(e) => { setKeySecret(e.target.value); setError(null); }} placeholder="••••••••" autoComplete="new-password" className={cn(INPUT, "pl-10")} />
                            )}
                        </Field>
                    </div>
                    {checks && (
                        <div className="space-y-2">
                            {checks.length === 0 && <Notice tone="slate">Aucune clé Leexi configurée.</Notice>}
                            {checks.map((c) => (
                                <Notice key={c.source} tone={c.ok ? "emerald" : "rose"} icon={c.ok ? ShieldCheck : AlertTriangle}>
                                    <p className="font-medium">{c.source === "settings" ? "Clé enregistrée ici" : "Clé du serveur (variables d'environnement)"}</p>
                                    <p>{c.message}</p>
                                </Notice>
                            ))}
                        </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <FormStatus error={error} />
                        <div className="flex items-center gap-2 ml-auto">
                            <button type="button" onClick={test} disabled={testing || saving || !enabled} className={SECONDARY_BUTTON}>
                                {testing && <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden />}
                                Tester la connexion
                            </button>
                            <button type="button" onClick={disable} disabled={saving || !enabled} className={cn(DANGER_BUTTON, "h-11 rounded-2xl")}>
                                Désactiver
                            </button>
                            <button type="button" onClick={save} disabled={saving || !keyId || !keySecret} className={PRIMARY_BUTTON}>
                                {saving && <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden />}
                                {enabled ? "Remplacer les clés" : "Connecter Leexi"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </SettingsCard>
    );
}

// ════════════════════════════════════════════════════════════════════════════
// Accès — mot de passe maître
// ════════════════════════════════════════════════════════════════════════════

export function MasterPasswordPanel() {
    const toast = useToast();
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [value, setValue] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        call<{ enabled: boolean }>("/api/system-config/master-password")
            .then((d) => setEnabled(d.enabled))
            .catch(() => setEnabled(false));
    }, []);

    const save = async () => {
        if (value.length < 6) {
            setError("Le mot de passe doit faire au moins 6 caractères");
            return;
        }
        setSaving(true);
        setError(null);
        try {
            await call("/api/system-config/master-password", jsonInit("PUT", { password: value }));
            const wasEnabled = enabled;
            setEnabled(true);
            setValue("");
            toast.success(wasEnabled ? "Mot de passe maître mis à jour" : "Mot de passe maître activé");
        } catch (e) {
            setError(errorText(e));
        } finally {
            setSaving(false);
        }
    };

    const disable = async () => {
        if (!window.confirm("Désactiver le mot de passe maître ? Vous ne pourrez plus vous connecter avec celui-ci.")) return;
        setSaving(true);
        setError(null);
        try {
            await call("/api/system-config/master-password", { method: "DELETE" });
            setEnabled(false);
            toast.success("Mot de passe maître désactivé");
        } catch (e) {
            setError(errorText(e));
        } finally {
            setSaving(false);
        }
    };

    return (
        <SettingsCard
            icon={Key}
            title="Mot de passe maître"
            subtitle="Connexion à n'importe quel compte avec son email et ce mot de passe"
            right={
                enabled === true ? <StatusPill tone="amber" icon={ShieldCheck} pulse>Activé</StatusPill>
                    : enabled === false ? <StatusPill tone="slate">Désactivé</StatusPill>
                    : undefined
            }
        >
            {enabled === null ? (
                <Shimmer className="h-24" />
            ) : (
                <div className="space-y-4">
                    <Notice tone="amber" icon={AlertTriangle}>
                        Utilisation interne uniquement. Chaque connexion par mot de passe maître est signalée dans l&apos;historique de connexion du compte concerné.
                    </Notice>
                    <div className="flex flex-col md:flex-row md:items-end gap-3">
                        <Field label={enabled ? "Changer le mot de passe" : "Mot de passe maître"} icon={Key} className="flex-1 md:max-w-md">
                            {(id) => (
                                <input
                                    id={id}
                                    type="password"
                                    value={value}
                                    onChange={(e) => { setValue(e.target.value); setError(null); }}
                                    placeholder={enabled ? "Nouveau mot de passe (6+ caractères)" : "6 caractères minimum"}
                                    autoComplete="new-password"
                                    className={cn(INPUT, "pl-10")}
                                />
                            )}
                        </Field>
                        <div className="flex items-center gap-2">
                            {enabled && (
                                <button type="button" onClick={disable} disabled={saving} className={cn(DANGER_BUTTON, "h-11 rounded-2xl")}>
                                    Désactiver
                                </button>
                            )}
                            <button type="button" onClick={save} disabled={saving || value.length < 6} className={PRIMARY_BUTTON}>
                                {saving && <Loader2 className="w-4 h-4 motion-safe:animate-spin" aria-hidden />}
                                {saving ? "Enregistrement…" : enabled ? "Mettre à jour" : "Activer"}
                            </button>
                        </div>
                    </div>
                    <FormStatus error={error} />
                </div>
            )}
        </SettingsCard>
    );
}
