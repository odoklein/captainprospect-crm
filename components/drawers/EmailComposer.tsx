"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CalendarClock, ChevronRight, Eye, Loader2, Lock, RotateCw, Send, Sparkles, Undo2 } from "@/components/icons";
import { useToast } from "@/components/ui";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { SignaturePreview } from "@/components/email/signature/SignatureBits";
import { cn } from "@/lib/utils";
import { sdrUnifiedDrawerMailboxesKey, sdrUnifiedDrawerTemplatesKey } from "@/lib/query-keys";

// ============================================
// Email from the prospect pane. Write freely or start from one of the
// mission's templates; after « Envoi mail » the template the manager mapped
// to that result is already there. The sending mailbox is the mission's, so
// most of the time there is nothing to pick. What the prospect will get (From
// name, signature of this SDR for this mission) is shown before sending,
// with what still needs a look (empty fields, [placeholders]).
// Sending waits 4 seconds (Annuler / Envoyer maintenant); « Plus tard »
// schedules it (sent by the cron).
// A mission template is the manager's validated text: the SDR cannot retype
// it, only « Adapter à cet appel » (AI, from the call notes) rewrites it for
// this prospect, keeping its structure and fields. Free emails stay editable.
// ============================================

type Mailbox = { id: string; email: string; displayName: string | null; isMissionDefault?: boolean; isSdrMailbox?: boolean };
type MissionTemplate = {
    id: string;
    templateId: string;
    order: number;
    triggerResult?: string | null;
    template: { id: string; name: string; subject: string; bodyHtml: string; category: string };
};

interface Preview {
    subject: string;
    from: { email: string; name: string | null };
    signatureHtml: string | null;
    signatureLabel: string | null;
    missingSignatureFields: string[];
    emptyVariables: string[];
    placeholders: string[];
    tracked: boolean;
}

/** What is being written, kept by the pane per prospect: a tab switch or a call never loses it. */
export interface EmailDraft {
    templateId: string;
    subject: string;
    body: string;
    adapted: boolean;
}

/** True when the draft holds something the SDR would lose. */
export const emailDraftHasText = (d: EmailDraft | null | undefined): boolean => !!d && !!(d.subject.trim() || d.body.trim());

export interface EmailSent {
    subject: string;
    to: string;
    andNext: boolean;
    /** ISO date when the email was scheduled instead of sent. */
    scheduledFor?: string;
}

const UNDO_MS = 4000;

function htmlToText(html: string): string {
    return html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
        .replace(/<li[^>]*>/gi, "• ")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

const mailboxLabel = (m: Mailbox, name?: string | null) => {
    const display = name || m.displayName;
    return display ? `${display} <${m.email}>` : m.email;
};

/** « Plus tard » presets, in the SDR's local time. */
function schedulePresets(now = new Date()): { label: string; at: Date }[] {
    const at830 = (d: Date) => {
        const x = new Date(d);
        x.setHours(8, 30, 0, 0);
        return x;
    };
    const nextBusinessDay = new Date(now);
    do nextBusinessDay.setDate(nextBusinessDay.getDate() + 1);
    while (nextBusinessDay.getDay() === 0 || nextBusinessDay.getDay() === 6);
    const out = [{ label: "Dans 1 heure", at: new Date(now.getTime() + 3_600_000) }];
    const nb = at830(nextBusinessDay);
    out.push({ label: nextBusinessDay.getDay() === 1 && now.getDay() !== 0 ? "Lundi à 8 h 30" : "Demain à 8 h 30", at: nb });
    if (nextBusinessDay.getDay() !== 1) {
        const monday = new Date(now);
        monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
        out.push({ label: "Lundi à 8 h 30", at: at830(monday) });
    }
    return out;
}

const formatScheduled = (iso: string) =>
    new Date(iso).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function EmailComposer({
    missionId,
    contactId,
    companyId,
    emails,
    onSent,
    canSendAndNext = false,
    trigger = null,
    callNote = "",
    className,
    draft = null,
    onDraftChange,
}: {
    /** Notes typed on the call in progress, for « Adapter à cet appel ». */
    callNote?: string;
    missionId?: string | null;
    contactId?: string | null;
    companyId: string;
    /** The prospect's addresses, main one first. */
    emails: string[];
    /** Called once the email has left or is scheduled (the caller records it on the prospect). */
    onSent: (sent: EmailSent) => Promise<void> | void;
    canSendAndNext?: boolean;
    /** Call result that opened the composer (« ENVOIE_MAIL »): its mapped template is preselected. */
    trigger?: string | null;
    className?: string;
    /** Text written earlier for this prospect, restored at mount. */
    draft?: EmailDraft | null;
    /** Each change of the text, for the pane to keep it. */
    onDraftChange?: (draft: EmailDraft) => void;
}) {
    const { error: showError } = useToast();
    const [to, setTo] = useState(emails[0] ?? "");
    const [mailboxId, setMailboxId] = useState("");
    const [templateId, setTemplateId] = useState(draft?.templateId ?? "");
    const [subject, setSubject] = useState(draft?.subject ?? "");
    const [body, setBody] = useState(draft?.body ?? "");
    const [sending, setSending] = useState<false | "send" | "next" | "schedule">(false);
    const [pending, setPending] = useState<{ andNext: boolean; deadline: number } | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const [scheduleOpen, setScheduleOpen] = useState(false);
    const [preview, setPreview] = useState<Preview | null>(null);
    const [previewFailed, setPreviewFailed] = useState(false);
    const [adapted, setAdapted] = useState(draft?.adapted ?? false);
    const [adapting, setAdapting] = useState(false);
    const [adaptError, setAdaptError] = useState<string | null>(null);
    const scheduleRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLTextAreaElement>(null);
    // A restored draft already has its text: the mapped template is not applied over it.
    const autoPicked = useRef(emailDraftHasText(draft));

    const onDraftChangeRef = useRef(onDraftChange);
    onDraftChangeRef.current = onDraftChange;
    const firstDraftRun = useRef(true);
    useEffect(() => {
        if (firstDraftRun.current) {
            firstDraftRun.current = false;
            return;
        }
        onDraftChangeRef.current?.({ templateId, subject, body, adapted });
    }, [templateId, subject, body, adapted]);

    useEffect(() => {
        if (!emails.includes(to)) setTo(emails[0] ?? "");
    }, [emails, to]);

    const { data: mailboxes = [], isLoading: mailboxesLoading } = useQuery<Mailbox[]>({
        queryKey: sdrUnifiedDrawerMailboxesKey(missionId ?? null),
        queryFn: async () => {
            const qs = missionId ? `&missionId=${encodeURIComponent(missionId)}` : "";
            const res = await fetch(`/api/email/mailboxes?scope=sendable${qs}`);
            const json = await res.json();
            return json.success && Array.isArray(json.data) ? (json.data as Mailbox[]) : [];
        },
        staleTime: 60_000,
    });
    const { data: templates = [] } = useQuery<MissionTemplate[]>({
        queryKey: sdrUnifiedDrawerTemplatesKey(missionId ?? null),
        queryFn: async () => {
            const res = await fetch(`/api/missions/${missionId}/templates`);
            const json = await res.json();
            return json.success ? (json.data || []) : [];
        },
        enabled: !!missionId,
        staleTime: 60_000,
    });

    // The SDR's own mailbox for the mission, else the mission's shared one, else the first.
    const effectiveMailboxId =
        mailboxId || (mailboxes.find((m) => m.isSdrMailbox) ?? mailboxes.find((m) => m.isMissionDefault) ?? mailboxes[0])?.id || "";
    const chosenTemplate = templates.find((t) => t.templateId === templateId)?.template ?? null;
    const templateText = useMemo(() => (chosenTemplate ? htmlToText(chosenTemplate.bodyHtml) : ""), [chosenTemplate]);
    const untouchedTemplate = !!chosenTemplate && subject === chosenTemplate.subject && body === templateText;
    // A template's text is the manager's: only the AI adaptation changes it
    const templateLocked = !!chosenTemplate;

    const applyTemplate = useCallback(
        (id: string) => {
            setTemplateId(id);
            setAdapted(false);
            setAdaptError(null);
            const t = templates.find((x) => x.templateId === id)?.template;
            setSubject(t?.subject ?? "");
            setBody(t ? htmlToText(t.bodyHtml) : "");
        },
        [templates],
    );

    const pickTemplate = (id: string) => {
        if (id === templateId) return;
        const hasOwnText = body.trim() && !chosenTemplate;
        if (hasOwnText && !confirm("Remplacer le texte déjà écrit par ce modèle ?")) return;
        applyTemplate(id);
        requestAnimationFrame(() => bodyRef.current?.focus());
    };

    // After « Envoi mail »: open on the template the manager mapped to it, once.
    useEffect(() => {
        if (autoPicked.current || !trigger || templates.length === 0) return;
        autoPicked.current = true;
        const mapped = templates.find((t) => t.triggerResult === trigger);
        if (mapped && !templateId && !subject.trim() && !body.trim()) applyTemplate(mapped.templateId);
    }, [trigger, templates, templateId, subject, body, applyTemplate]);

    const payload = useCallback(
        () => ({
            mailboxId: effectiveMailboxId,
            to: [{ email: to }],
            contactId: contactId || undefined,
            companyId: contactId ? undefined : companyId,
            missionId: missionId || undefined,
            ...(untouchedTemplate
                ? { templateId }
                : { templateId: templateId || undefined, customSubject: subject.trim(), customBodyHtml: body.trim() }),
        }),
        [effectiveMailboxId, to, contactId, companyId, missionId, untouchedTemplate, templateId, subject, body],
    );

    // « Adapter à cet appel »: the template rewritten for this prospect from the call
    const adapt = async () => {
        if (!chosenTemplate || adapting) return;
        setAdapting(true);
        setAdaptError(null);
        try {
            const res = await fetch("/api/email/adapt", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    templateId,
                    missionId: missionId || undefined,
                    contactId: contactId || undefined,
                    companyId,
                    note: callNote.trim() || undefined,
                }),
            });
            const json = await res.json().catch(() => null);
            if (!json?.success) throw new Error(json?.error || "L'adaptation a échoué, réessayez.");
            setSubject(json.data.subject as string);
            setBody(json.data.body as string);
            setAdapted(true);
        } catch (err) {
            setAdaptError((err as Error).message);
        } finally {
            setAdapting(false);
        }
    };
    const restoreTemplate = () => {
        if (!chosenTemplate) return;
        setSubject(chosenTemplate.subject);
        setBody(templateText);
        setAdapted(false);
        setAdaptError(null);
    };

    // « Plus tard »: outside click and Échap close it, arrows move between times
    useEffect(() => {
        if (!scheduleOpen) return;
        const onDown = (e: PointerEvent) => {
            if (!scheduleRef.current?.contains(e.target as Node)) setScheduleOpen(false);
        };
        document.addEventListener("pointerdown", onDown);
        requestAnimationFrame(() => scheduleRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus());
        return () => document.removeEventListener("pointerdown", onDown);
    }, [scheduleOpen]);

    // What the prospect will get: debounced while typing.
    useEffect(() => {
        if (!effectiveMailboxId || !to) return;
        const ctrl = new AbortController();
        const t = setTimeout(async () => {
            try {
                const res = await fetch("/api/email/quick-send/preview", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload()),
                    signal: ctrl.signal,
                });
                const json = await res.json();
                if (json.success) {
                    setPreview(json.data as Preview);
                    setPreviewFailed(false);
                } else setPreviewFailed(true);
            } catch (err) {
                // aborted: a newer request is coming; offline: keep the last preview
                if ((err as Error).name !== "AbortError") setPreviewFailed(true);
            }
        }, 450);
        return () => {
            clearTimeout(t);
            ctrl.abort();
        };
    }, [effectiveMailboxId, to, payload]);

    const ready = !!to && !!effectiveMailboxId && (untouchedTemplate || (!!subject.trim() && !!body.trim()));

    const reset = () => {
        setTemplateId("");
        setSubject("");
        setBody("");
        setAdapted(false);
        setAdaptError(null);
    };

    const deliver = useCallback(
        async (andNext: boolean, sendAt?: Date) => {
            setSending(sendAt ? "schedule" : andNext ? "next" : "send");
            try {
                const res = await fetch("/api/email/quick-send", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ...payload(), ...(sendAt ? { sendAt: sendAt.toISOString() } : {}) }),
                });
                const json = await res.json().catch(() => null);
                if (!json?.success) throw new Error(json?.error || "Le serveur n'a pas pu l'envoyer. Réessayez, ou prévenez votre manager si cela continue.");
                await onSent({
                    subject: (json.data?.subject as string | undefined) ?? subject.trim(),
                    to,
                    andNext,
                    scheduledFor: json.data?.sendAt as string | undefined,
                });
                reset();
            } catch (err) {
                // fetch() rejects only when the network is down: the text stays in the composer.
                const offline = err instanceof TypeError;
                showError(
                    sendAt ? "Email non programmé" : "Email non envoyé",
                    offline ? "Pas de connexion. Votre email est gardé, réessayez dans un instant." : (err as Error).message || "Réessayez dans un instant.",
                );
            } finally {
                setSending(false);
            }
        },
        [payload, onSent, subject, to, showError],
    );

    // ── Undo window ─────────────────────────────────────────────────
    const pendingRef = useRef(pending);
    pendingRef.current = pending;
    const deliverRef = useRef(deliver);
    deliverRef.current = deliver;

    useEffect(() => {
        if (!pending) return;
        const tick = setInterval(() => setNow(Date.now()), 250);
        const fire = setTimeout(() => {
            setPending(null);
            void deliverRef.current(pending.andNext);
        }, Math.max(0, pending.deadline - Date.now()));
        return () => {
            clearInterval(tick);
            clearTimeout(fire);
        };
    }, [pending]);

    // Leaving the pane during the undo window still sends: the SDR asked for it.
    useEffect(
        () => () => {
            if (pendingRef.current) void deliverRef.current(pendingRef.current.andNext);
        },
        [],
    );

    const send = (andNext: boolean) => {
        if (!ready || sending || pending) return;
        setScheduleOpen(false);
        setNow(Date.now());
        setPending({ andNext, deadline: Date.now() + UNDO_MS });
    };
    const sendNow = () => {
        const p = pendingRef.current;
        if (!p) return;
        setPending(null);
        void deliver(p.andNext);
    };
    const cancelPending = () => {
        setPending(null);
        requestAnimationFrame(() => bodyRef.current?.focus());
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            e.stopPropagation();
            if (pending) sendNow();
            else send(false);
        } else if (e.key === "Escape" && pending) {
            e.preventDefault();
            e.stopPropagation();
            cancelPending();
        }
    };

    if (emails.length === 0) {
        return (
            <div className={cn("flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-3 text-[13px] text-warning-ink", className)}>
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>
                    <span className="font-semibold">Pas d&apos;adresse email pour ce prospect.</span> Ajoutez-la dans la fiche (onglet Appel) pour pouvoir lui écrire.
                </p>
            </div>
        );
    }

    if (!mailboxesLoading && mailboxes.length === 0) {
        return (
            <div className={cn("flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-3.5 py-3 text-[13px] text-ink-2", className)}>
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
                <p>
                    <span className="font-semibold text-ink">Aucune boîte d&apos;envoi pour cette mission.</span> Votre manager la choisit sur la page de la
                    mission, rubrique « Emails de la mission ».
                </p>
            </div>
        );
    }

    const row = "grid min-h-11 grid-cols-[56px_minmax(0,1fr)] items-center gap-2 border-b border-line-subtle px-4 py-2";
    const label = "text-[13px] text-ink-3";
    const warnings = preview
        ? [
              ...preview.emptyVariables.map((v) => `{{${v}}} est vide pour ce prospect`),
              ...preview.placeholders.map((p) => `« ${p} » à remplacer`),
              ...(preview.missingSignatureFields.length ? [`Signature sans ${preview.missingSignatureFields.join(" ni ")}`] : []),
          ]
        : [];
    const secondsLeft = pending ? Math.max(1, Math.ceil((pending.deadline - now) / 1000)) : 0;
    const locked = !!pending || !!sending;

    return (
        <div className={cn("space-y-3", className)} onKeyDown={onKeyDown}>
            {templates.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Partir d'un modèle">
                    <span className="mr-1 text-[13px] font-medium text-ink-3">Partir d&apos;un modèle</span>
                    {[{ templateId: "", triggerResult: null, template: { name: "Aucun" } }, ...templates].map((t) => {
                        const active = templateId === t.templateId;
                        return (
                            <button
                                key={t.templateId || "none"}
                                type="button"
                                onClick={() => pickTemplate(t.templateId)}
                                aria-pressed={active}
                                disabled={locked}
                                title={trigger && t.triggerResult === trigger ? "Modèle prévu par votre manager pour « Envoi mail »" : undefined}
                                className={cn(
                                    "h-8 max-w-[220px] truncate rounded-full border px-3 text-[13px] font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:opacity-60 motion-reduce:transition-none",
                                    FOCUS_RING,
                                    active ? "border-ink bg-ink text-surface" : "border-transparent bg-surface text-ink-2 shadow-edge hover:bg-surface-2 hover:text-ink",
                                )}
                            >
                                {t.template.name}
                            </button>
                        );
                    })}
                </div>
            )}

            <div
                className={cn(
                    "overflow-hidden rounded-panel border border-line bg-surface transition-[border-color,box-shadow,opacity] duration-150 focus-within:border-primary-400 focus-within:ring-4 focus-within:ring-primary-500/12",
                    pending && "opacity-70",
                )}
            >
                <div className={row}>
                    <span className={label}>De</span>
                    {mailboxesLoading ? (
                        <span className="flex items-center gap-1.5 text-[13px] text-ink-4">
                            <Loader2 className="size-3.5 animate-spin" aria-hidden /> Chargement…
                        </span>
                    ) : mailboxes.length === 1 ? (
                        <span className="truncate text-[13px] text-ink">{mailboxLabel(mailboxes[0], preview?.from.name)}</span>
                    ) : (
                        <select
                            value={effectiveMailboxId}
                            onChange={(e) => setMailboxId(e.target.value)}
                            aria-label="Boîte d'envoi"
                            disabled={locked}
                            className="min-w-0 truncate bg-transparent text-[13px] text-ink focus:outline-none"
                        >
                            {mailboxes.map((m) => (
                                <option key={m.id} value={m.id}>
                                    {mailboxLabel(m, m.id === effectiveMailboxId ? preview?.from.name : null)}
                                    {m.isSdrMailbox ? " (votre boîte pour la mission)" : m.isMissionDefault ? " (boîte de la mission)" : ""}
                                </option>
                            ))}
                        </select>
                    )}
                </div>
                <div className={row}>
                    <span className={label}>À</span>
                    {emails.length === 1 ? (
                        <span className="truncate text-[13px] text-ink">{to}</span>
                    ) : (
                        <select
                            value={to}
                            onChange={(e) => setTo(e.target.value)}
                            aria-label="Destinataire"
                            disabled={locked}
                            className="min-w-0 truncate bg-transparent text-[13px] text-ink focus:outline-none"
                        >
                            {emails.map((e) => (
                                <option key={e} value={e}>
                                    {e}
                                </option>
                            ))}
                        </select>
                    )}
                </div>
                <div className={row}>
                    <label htmlFor="pane-email-subject" className={label}>
                        Objet
                    </label>
                    <input
                        id="pane-email-subject"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="Objet de l'email"
                        readOnly={locked || templateLocked}
                        className="min-w-0 bg-transparent text-[14px] font-medium text-ink placeholder:font-normal placeholder:text-ink-4 focus:outline-none"
                    />
                </div>
                <textarea
                    ref={bodyRef}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={"Bonjour,\n\n…"}
                    aria-label="Message"
                    aria-describedby={templateLocked ? "pane-email-locked" : undefined}
                    rows={10}
                    readOnly={locked || templateLocked}
                    className={cn(
                        "block w-full resize-y bg-transparent px-4 py-3 text-[14px] leading-relaxed text-ink placeholder:text-ink-4 transition-opacity duration-200 focus:outline-none",
                        adapting && "opacity-50",
                    )}
                />
                {/* Validated template: read-only, the AI adapts it to the call */}
                {templateLocked && (
                    <div id="pane-email-locked" className="flex flex-wrap items-center gap-2 border-t border-line-subtle bg-primary-50/50 px-4 py-2">
                        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-ink-3">
                            {adapted ? (
                                <>
                                    <Sparkles className="size-3.5 shrink-0 text-primary-600" aria-hidden />
                                    <span className="truncate">Adapté à l&apos;appel. Relisez avant d&apos;envoyer.</span>
                                </>
                            ) : (
                                <>
                                    <Lock className="size-3.5 shrink-0" aria-hidden />
                                    <span className="truncate">Modèle validé par votre manager</span>
                                </>
                            )}
                        </span>
                        {adapted && (
                            <button
                                type="button"
                                onClick={restoreTemplate}
                                disabled={locked || adapting}
                                className={cn("inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-semibold text-ink-3 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50", FOCUS_RING)}
                            >
                                <Undo2 className="size-3.5" aria-hidden /> Modèle d&apos;origine
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => void adapt()}
                            disabled={locked || adapting}
                            className={cn(
                                "inline-flex h-7 items-center gap-1.5 rounded-lg bg-surface px-2.5 text-[12px] font-semibold text-primary-700 shadow-edge transition-[box-shadow,transform,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:shadow-edge-hover active:scale-[0.96] disabled:opacity-50 disabled:active:scale-100",
                                FOCUS_RING,
                            )}
                        >
                            {adapting ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : adapted ? <RotateCw className="size-3.5" aria-hidden /> : <Sparkles className="size-3.5" aria-hidden />}
                            {adapting ? "Adaptation…" : adapted ? "Réadapter" : "Adapter à cet appel"}
                        </button>
                    </div>
                )}
                {/* The signature the prospect gets: this SDR's, for this mission */}
                <div className="border-t border-dashed border-line-subtle bg-surface-2/40 px-4 py-2.5">
                    <div className="mb-1 flex items-center gap-2 text-[12px] text-ink-3">
                        <span className="font-medium">{preview?.signatureLabel ?? "Signature"}</span>
                        <span className="flex-1" />
                        <Link href="/sdr/settings?section=signature" target="_blank" className={cn("rounded font-semibold text-link hover:underline", FOCUS_RING)}>
                            Ma signature
                        </Link>
                    </div>
                    {preview ? (
                        <SignaturePreview html={preview.signatureHtml} empty="Pas de signature : l'email part sans." />
                    ) : previewFailed ? (
                        <p className="text-[12px] text-ink-4">Aperçu indisponible. L&apos;email partira quand même avec votre signature.</p>
                    ) : (
                        <div className="h-8 animate-pulse rounded bg-surface-3/70" aria-hidden />
                    )}
                </div>
            </div>

            {adaptError && (
                <p role="alert" className="flex items-start gap-1.5 rounded-xl bg-danger-soft px-3.5 py-2.5 text-[12px] text-danger-ink">
                    <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
                    {adaptError}
                </p>
            )}

            {warnings.length > 0 && !pending && (
                <ul className="space-y-1 rounded-xl bg-warning-soft px-3.5 py-2.5 text-[12px] text-warning-ink" aria-label="À vérifier avant d'envoyer">
                    {warnings.map((w) => (
                        <li key={w} className="flex items-start gap-1.5">
                            <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
                            {w}
                        </li>
                    ))}
                </ul>
            )}

            {pending ? (
                <div className="relative flex items-center gap-2 overflow-hidden rounded-xl bg-ink px-3.5 py-2 text-surface animate-in fade-in-0 slide-in-from-bottom-1 duration-200 motion-reduce:animate-none" role="status" aria-live="polite">
                    {/* Time left before it leaves */}
                    <span
                        aria-hidden
                        className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-surface/40 transition-transform duration-300 ease-linear motion-reduce:transition-none"
                        style={{ transform: `scaleX(${Math.max(0, (pending.deadline - now) / UNDO_MS)})` }}
                    />
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    <p className="min-w-0 flex-1 text-[13px] font-medium tabular-nums">Envoi dans {secondsLeft} s</p>
                    <button
                        type="button"
                        onClick={cancelPending}
                        className={cn("h-8 rounded-lg px-3 text-[13px] font-semibold text-surface/90 transition-colors hover:bg-white/10 hover:text-surface", FOCUS_RING)}
                    >
                        Annuler
                    </button>
                    <button
                        type="button"
                        onClick={sendNow}
                        className={cn("h-8 rounded-lg bg-surface px-3 text-[13px] font-semibold text-ink transition-[transform] active:scale-[0.96]", FOCUS_RING)}
                    >
                        Envoyer maintenant
                    </button>
                </div>
            ) : (
                <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 text-[12px] leading-snug text-ink-3">
                        <kbd className="font-sans font-semibold text-ink-2">Ctrl+Entrée</kbd> pour envoyer.
                        {preview?.tracked && (
                            <span className="ms-1.5 inline-flex items-center gap-1" title="Ouvertures et clics suivis. Les robots et lectures dans le CRM ne comptent pas.">
                                <Eye className="size-3" aria-hidden /> Suivi
                            </span>
                        )}
                    </p>
                    <div className="relative" ref={scheduleRef}>
                        <button
                            type="button"
                            onClick={() => setScheduleOpen((v) => !v)}
                            disabled={!ready || !!sending}
                            aria-expanded={scheduleOpen}
                            aria-haspopup="menu"
                            className={cn(
                                FIELD_BASE,
                                "inline-flex h-10 w-auto items-center gap-1.5 ps-3 pe-3.5 text-[14px] font-medium text-ink-2 transition-[background-color,color] duration-150 hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50",
                            )}
                        >
                            {sending === "schedule" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <CalendarClock size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />}
                            Plus tard
                        </button>
                        {scheduleOpen && (
                            <div
                                role="menu"
                                aria-label="Programmer l'envoi"
                                className="absolute bottom-full right-0 z-20 mb-1.5 w-60 origin-bottom-right rounded-panel border border-transparent bg-surface p-1 shadow-edge-lift animate-in fade-in-0 zoom-in-95 duration-150 motion-reduce:animate-none"
                                onKeyDown={(e) => {
                                    if (e.key === "Escape") {
                                        e.stopPropagation();
                                        setScheduleOpen(false);
                                        (scheduleRef.current?.querySelector("button") as HTMLButtonElement | null)?.focus();
                                    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                                        e.preventDefault();
                                        const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
                                        const i = items.indexOf(document.activeElement as HTMLButtonElement);
                                        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
                                    }
                                }}
                            >
                                {schedulePresets().map((p) => (
                                    <button
                                        key={p.label}
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setScheduleOpen(false);
                                            void deliver(false, p.at);
                                        }}
                                        className={cn("flex w-full flex-col rounded-lg px-3 py-2 text-left transition-colors duration-150 hover:bg-surface-2 focus-visible:bg-surface-2", FOCUS_RING)}
                                    >
                                        <span className="text-[13px] font-semibold text-ink">{p.label}</span>
                                        <span className="text-[12px] text-ink-3">{formatScheduled(p.at.toISOString())}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    {canSendAndNext && (
                        <button
                            type="button"
                            onClick={() => send(true)}
                            disabled={!ready || !!sending}
                            className={cn(
                                FIELD_BASE,
                                "inline-flex h-10 w-auto items-center gap-1.5 ps-3 pe-3.5 text-[14px] font-medium text-ink-2 transition-[background-color,color] duration-150 hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50",
                            )}
                        >
                            {sending === "next" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <ChevronRight size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden />}
                            Envoyer et suivant
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => send(false)}
                        disabled={!ready || !!sending}
                        className={cn(
                            "inline-flex h-10 items-center gap-2 rounded-control bg-primary ps-3.5 pe-4 text-[14px] font-semibold text-primary-fg shadow-[var(--shadow-primary)] transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-primary-hover active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none",
                            FOCUS_RING,
                        )}
                    >
                        {sending === "send" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Send size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden />}
                        Envoyer
                    </button>
                </div>
            )}
        </div>
    );
}
