"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronRight, Loader2, Send } from "@/components/icons";
import { useToast } from "@/components/ui";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { sdrUnifiedDrawerMailboxesKey, sdrUnifiedDrawerTemplatesKey } from "@/lib/query-keys";

// ============================================
// Email from the prospect pane. Write freely or start from one of the
// mission's templates; the sending mailbox is the mission's (chosen by the
// manager on the mission page), so most of the time there is nothing to pick.
// A template sent untouched keeps its own formatting; once edited, the text
// typed here is sent. {{prénom}}-style fields are filled in on sending.
// ============================================

type Mailbox = { id: string; email: string; displayName: string | null; isMissionDefault?: boolean };
type MissionTemplate = {
    id: string;
    templateId: string;
    order: number;
    template: { id: string; name: string; subject: string; bodyHtml: string; category: string };
};

export interface EmailSent {
    subject: string;
    to: string;
    andNext: boolean;
}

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

const mailboxLabel = (m: Mailbox) => (m.displayName ? `${m.displayName} <${m.email}>` : m.email);

export function EmailComposer({
    missionId,
    contactId,
    companyId,
    emails,
    onSent,
    canSendAndNext = false,
    className,
}: {
    missionId?: string | null;
    contactId?: string | null;
    companyId: string;
    /** The prospect's addresses, main one first. */
    emails: string[];
    /** Called once the email has left (the caller records it on the prospect). */
    onSent: (sent: EmailSent) => Promise<void> | void;
    canSendAndNext?: boolean;
    className?: string;
}) {
    const { error: showError } = useToast();
    const [to, setTo] = useState(emails[0] ?? "");
    const [mailboxId, setMailboxId] = useState("");
    const [templateId, setTemplateId] = useState("");
    const [subject, setSubject] = useState("");
    const [body, setBody] = useState("");
    const [sending, setSending] = useState<false | "send" | "next">(false);
    const bodyRef = useRef<HTMLTextAreaElement>(null);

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

    // The mission's mailbox first; the SDR's own ones after it.
    const effectiveMailboxId = mailboxId || (mailboxes.find((m) => m.isMissionDefault) ?? mailboxes[0])?.id || "";
    const chosenTemplate = templates.find((t) => t.templateId === templateId)?.template ?? null;
    const templateText = useMemo(() => (chosenTemplate ? htmlToText(chosenTemplate.bodyHtml) : ""), [chosenTemplate]);
    const untouchedTemplate = !!chosenTemplate && subject === chosenTemplate.subject && body === templateText;

    const pickTemplate = (id: string) => {
        if (id === templateId) return;
        const hasOwnText = body.trim() && !(chosenTemplate && body === templateText);
        if (hasOwnText && !confirm("Remplacer le texte déjà écrit par ce modèle ?")) return;
        setTemplateId(id);
        const t = templates.find((x) => x.templateId === id)?.template;
        setSubject(t?.subject ?? "");
        setBody(t ? htmlToText(t.bodyHtml) : "");
        requestAnimationFrame(() => bodyRef.current?.focus());
    };

    const ready = !!to && !!effectiveMailboxId && (untouchedTemplate || (!!subject.trim() && !!body.trim()));

    const send = async (andNext: boolean) => {
        if (!ready || sending) return;
        setSending(andNext ? "next" : "send");
        try {
            const res = await fetch("/api/email/quick-send", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    mailboxId: effectiveMailboxId,
                    to: [{ email: to }],
                    contactId: contactId || undefined,
                    companyId: contactId ? undefined : companyId,
                    missionId: missionId || undefined,
                    ...(untouchedTemplate
                        ? { templateId }
                        : { templateId: templateId || undefined, customSubject: subject.trim(), customBodyHtml: body.trim() }),
                }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "L'email n'est pas parti");
            await onSent({ subject: (json.data?.subject as string | undefined) ?? subject.trim(), to, andNext });
            setTemplateId("");
            setSubject("");
            setBody("");
        } catch (err) {
            showError("Email non envoyé", (err as Error).message || "Réessayez dans un instant.");
        } finally {
            setSending(false);
        }
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            e.stopPropagation();
            void send(false);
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

    return (
        <div className={cn("space-y-3", className)} onKeyDown={onKeyDown}>
            {templates.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Partir d'un modèle">
                    <span className="mr-1 text-[13px] font-medium text-ink-3">Partir d&apos;un modèle</span>
                    {[{ templateId: "", template: { name: "Aucun" } }, ...templates].map((t) => {
                        const active = templateId === t.templateId;
                        return (
                            <button
                                key={t.templateId || "none"}
                                type="button"
                                onClick={() => pickTemplate(t.templateId)}
                                aria-pressed={active}
                                className={cn(
                                    "h-8 max-w-[220px] truncate rounded-full border px-3 text-[13px] font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] motion-reduce:transition-none",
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

            <div className="overflow-hidden rounded-panel border border-line bg-surface transition-[border-color,box-shadow] duration-150 focus-within:border-primary-400 focus-within:ring-4 focus-within:ring-primary-500/12">
                <div className={row}>
                    <span className={label}>De</span>
                    {mailboxesLoading ? (
                        <span className="flex items-center gap-1.5 text-[13px] text-ink-4">
                            <Loader2 className="size-3.5 animate-spin" aria-hidden /> Chargement…
                        </span>
                    ) : mailboxes.length === 1 ? (
                        <span className="truncate text-[13px] text-ink">{mailboxLabel(mailboxes[0])}</span>
                    ) : (
                        <select
                            value={effectiveMailboxId}
                            onChange={(e) => setMailboxId(e.target.value)}
                            aria-label="Boîte d'envoi"
                            className="min-w-0 truncate bg-transparent text-[13px] text-ink focus:outline-none"
                        >
                            {mailboxes.map((m) => (
                                <option key={m.id} value={m.id}>
                                    {mailboxLabel(m)}
                                    {m.isMissionDefault ? " (boîte de la mission)" : ""}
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
                        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Destinataire" className="min-w-0 truncate bg-transparent text-[13px] text-ink focus:outline-none">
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
                        className="min-w-0 bg-transparent text-[14px] font-medium text-ink placeholder:font-normal placeholder:text-ink-4 focus:outline-none"
                    />
                </div>
                <textarea
                    ref={bodyRef}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={"Bonjour,\n\n…"}
                    aria-label="Message"
                    rows={11}
                    className="block w-full resize-y bg-transparent px-4 py-3 text-[14px] leading-relaxed text-ink placeholder:text-ink-4 focus:outline-none"
                />
            </div>

            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-[12px] leading-snug text-ink-3">
                    <kbd className="font-sans font-semibold text-ink-2">Ctrl+Entrée</kbd> pour envoyer. Noté « Mail envoyé » sur la fiche.
                </p>
                {canSendAndNext && (
                    <button
                        type="button"
                        onClick={() => void send(true)}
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
                    onClick={() => void send(false)}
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
        </div>
    );
}
