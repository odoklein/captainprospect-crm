"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, ChevronDown, Loader2, PenLine, RotateCw, Users } from "@/components/icons";
import { useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { Toggle } from "@/components/settings/SettingsUI";
import { SignatureEditor, SignaturePreview } from "@/components/email/signature/SignatureBits";
import { renderSignature, senderVariables } from "@/lib/email/signature-render";
import { cn } from "@/lib/utils";
import { sdrUnifiedDrawerTemplatesKey } from "@/lib/query-keys";

// ============================================
// How the mission's emails go out, under « Emails de la mission »:
// open/click tracking, the signature every SDR gets (filled with each one's
// name, title and phone, previewed live), the template the composer opens on
// after « Envoi mail », and each SDR's sender profile.
// ============================================

interface SdrRow {
    userId: string;
    name: string;
    email: string;
    profile: { displayName: string | null; title: string | null; phone: string | null; signature: string | null; mailboxId: string | null } | null;
    defaults: { title: string | null; phone: string | null };
    signatureHtml: string | null;
    signatureLabel: string | null;
    fromName: string | null;
    missingFields: string[];
}

interface MailboxOption {
    id: string;
    email: string;
    displayName: string | null;
    ownerName: string | null;
}

interface EmailSettings {
    missionName: string;
    defaultMailboxId: string | null;
    mailboxes: MailboxOption[];
    clientName: string | null;
    trackEmailOpens: boolean;
    emailSignature: string | null;
    emailSignatureLogoUrl: string | null;
    sdrs: SdrRow[];
    templates: { templateId: string; name: string; triggerResult: string | null }[];
}

const STARTER = "{{senderName}}\n{{senderTitle}}, {{clientName}}\n{{senderPhone}}\n{{senderEmail}}";
const settingsKey = (missionId: string) => ["mission-email-settings", missionId] as const;
const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)]";

async function put(missionId: string, body: unknown) {
    const res = await fetch(`/api/missions/${missionId}/email-settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (!json?.success) throw new Error(json?.error || "Enregistrement impossible");
}

const isBadLogo = (v: string) => !!v.trim() && !/^https:\/\/\S+$/i.test(v.trim());

/** Fields of one SDR as the signature renderer wants them. */
function sdrVariables(sdr: SdrRow | null, missionName: string, clientName: string | null, overrides?: { title?: string; phone?: string }) {
    const name = sdr?.name ?? "Prénom Nom";
    return senderVariables(
        {
            name,
            firstName: name.split(/\s+/)[0] ?? "",
            title: overrides?.title || sdr?.profile?.title || sdr?.defaults.title || "",
            phone: overrides?.phone || sdr?.profile?.phone || sdr?.defaults.phone || "",
            email: sdr?.email ?? "",
        },
        { name: missionName, clientName },
    );
}

const sectionTitle = "text-[13px] font-semibold text-ink";
const hint = "mt-0.5 text-[12px] leading-snug text-ink-3 text-pretty";
const smallButton = cn(
    "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition-[background-color,color,transform,opacity] duration-150 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-45",
    EASE,
    FOCUS_RING,
);
const primaryButton = cn(smallButton, "bg-primary text-primary-fg hover:bg-primary-hover");
const ghostButton = cn(smallButton, "text-ink-3 hover:bg-surface-2 hover:text-ink");
const input =
    "h-9 w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink placeholder:text-ink-4 transition-[border-color,box-shadow,background-color] duration-150 hover:bg-surface-2/40 focus:border-primary-400 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary-500/12 aria-[invalid=true]:border-danger";

export function MissionEmailSettings({ missionId, className }: { missionId: string; className?: string }) {
    const { data, isLoading, isError, error, refetch, isRefetching } = useQuery<EmailSettings>({
        queryKey: settingsKey(missionId),
        queryFn: async () => {
            const res = await fetch(`/api/missions/${missionId}/email-settings`, { cache: "no-store" });
            const json = await res.json().catch(() => null);
            if (!json?.success) throw new Error(json?.error || "Chargement impossible");
            return json.data as EmailSettings;
        },
        staleTime: 30_000,
    });

    const frame = (children: React.ReactNode) => (
        <section className={cn("rounded-card border border-transparent bg-surface shadow-edge", className)} aria-labelledby={`mission-email-settings-${missionId}`}>
            <header className="border-b border-line-subtle px-5 py-4">
                <h3 id={`mission-email-settings-${missionId}`} className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
                    Envoi des emails
                </h3>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-3 text-pretty">Suivi, signature et modèle proposé aux SDR après un appel.</p>
            </header>
            {children}
        </section>
    );

    if (isLoading) {
        return frame(
            <div className="space-y-4 px-5 py-4" aria-busy aria-label="Chargement des réglages email">
                {[0, 1, 2].map((i) => (
                    <div key={i} className="space-y-2">
                        <div className="h-3.5 w-2/5 animate-pulse rounded bg-surface-3" />
                        <div className="h-3 w-4/5 animate-pulse rounded bg-surface-3/70" />
                    </div>
                ))}
                <div className="h-24 animate-pulse rounded-xl bg-surface-3/70" />
            </div>,
        );
    }
    if (isError || !data) {
        return frame(
            <div className="flex items-start gap-3 px-5 py-4" role="alert">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-ink">Réglages indisponibles</p>
                    <p className={hint}>{(error as Error | null)?.message || "Le chargement a échoué."}</p>
                </div>
                <button type="button" onClick={() => void refetch()} className={ghostButton} disabled={isRefetching}>
                    <RotateCw className={cn("size-3.5", isRefetching && "animate-spin")} aria-hidden /> Réessayer
                </button>
            </div>,
        );
    }
    return frame(<Settings missionId={missionId} data={data} />);
}

function Settings({ missionId, data }: { missionId: string; data: EmailSettings }) {
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();
    const refresh = () => queryClient.invalidateQueries({ queryKey: settingsKey(missionId) });

    // ── Tracking (optimistic) ───────────────────────────────────────
    const [tracking, setTracking] = useState(data.trackEmailOpens);
    useEffect(() => setTracking(data.trackEmailOpens), [data.trackEmailOpens]);
    const changeTracking = async (on: boolean) => {
        setTracking(on);
        try {
            await put(missionId, { trackEmailOpens: on });
            await refresh();
            success(on ? "Suivi activé" : "Suivi désactivé", on ? "Les prochains emails sont suivis." : "Les prochains emails partent sans pixel ni lien suivi.");
        } catch (err) {
            setTracking(!on);
            showError("Réglage non enregistré", (err as Error).message);
        }
    };

    // ── Template after « Envoi mail » (optimistic) ──────────────────
    const savedTrigger = data.templates.find((t) => t.triggerResult === "ENVOIE_MAIL")?.templateId ?? "";
    const [trigger, setTriggerState] = useState(savedTrigger);
    const [triggerBusy, setTriggerBusy] = useState(false);
    useEffect(() => setTriggerState(savedTrigger), [savedTrigger]);
    const listRef = useRef<HTMLUListElement>(null);
    const chooseTrigger = async (templateId: string) => {
        if (templateId === trigger || triggerBusy) return;
        const previous = trigger;
        setTriggerState(templateId);
        setTriggerBusy(true);
        try {
            const res = await fetch(`/api/missions/${missionId}/templates`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(
                    templateId
                        ? { action: "trigger", templateId, triggerResult: "ENVOIE_MAIL" }
                        : { action: "trigger", templateId: previous, triggerResult: null },
                ),
            });
            const json = await res.json().catch(() => null);
            if (!json?.success) throw new Error(json?.error || "Enregistrement impossible");
            await refresh();
            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerTemplatesKey(missionId) });
        } catch (err) {
            setTriggerState(previous);
            showError("Modèle non enregistré", (err as Error).message);
        } finally {
            setTriggerBusy(false);
        }
    };
    const options = [{ templateId: "", name: "Aucun, le SDR choisit" }, ...data.templates];
    // Radio group keys: arrows move and choose, like native radios.
    const onRadioKey = (e: KeyboardEvent<HTMLUListElement>) => {
        if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(e.key)) return;
        e.preventDefault();
        const idx = options.findIndex((o) => o.templateId === trigger);
        const next = options[(idx + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length];
        void chooseTrigger(next.templateId);
        requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>(`[data-value="${next.templateId}"]`)?.focus());
    };

    // ── Mission signature (live preview) ────────────────────────────
    const [signature, setSignature] = useState(data.emailSignature ?? "");
    const [logoUrl, setLogoUrl] = useState(data.emailSignatureLogoUrl ?? "");
    const [savingSig, setSavingSig] = useState(false);
    const [previewFor, setPreviewFor] = useState<string>(data.sdrs[0]?.userId ?? "");
    useEffect(() => {
        setSignature(data.emailSignature ?? "");
        setLogoUrl(data.emailSignatureLogoUrl ?? "");
    }, [data.emailSignature, data.emailSignatureLogoUrl]);
    const sigDirty = signature !== (data.emailSignature ?? "") || logoUrl !== (data.emailSignatureLogoUrl ?? "");
    const logoInvalid = isBadLogo(logoUrl);
    const previewSdr = data.sdrs.find((s) => s.userId === previewFor) ?? data.sdrs[0] ?? null;
    const livePreview = useMemo(
        () => (signature.trim() ? renderSignature(signature, sdrVariables(previewSdr, data.missionName, data.clientName), logoInvalid ? null : logoUrl) : ""),
        [signature, logoUrl, logoInvalid, previewSdr, data.missionName, data.clientName],
    );
    const saveSignature = async () => {
        if (!sigDirty || logoInvalid || savingSig) return;
        setSavingSig(true);
        try {
            await put(missionId, { emailSignature: signature, emailSignatureLogoUrl: logoUrl });
            await refresh();
            success(signature.trim() ? "Signature enregistrée" : "Signature retirée", signature.trim() ? "Chaque SDR la reçoit avec son nom, son poste et son téléphone." : "Les SDR signent avec leur signature personnelle.");
        } catch (err) {
            showError("Signature non enregistrée", (err as Error).message);
        } finally {
            setSavingSig(false);
        }
    };

    const [openSdr, setOpenSdr] = useState<string | null>(null);
    const incomplete = data.sdrs.filter((s) => s.missingFields.length > 0 || !s.signatureHtml).length;

    return (
        <div className="divide-y divide-line-subtle">
            {/* Tracking */}
            <div className="flex items-start gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                    <p className={sectionTitle} id={`track-${missionId}`}>
                        Suivre les ouvertures et les clics
                    </p>
                    <p className={hint}>Robots, antivirus et lectures dans le CRM ne comptent pas. Désactivez si le client le refuse.</p>
                </div>
                <Toggle checked={tracking} onChange={(v) => void changeTracking(v)} label="Suivre les ouvertures et les clics" />
            </div>

            {/* Template after « Envoi mail » */}
            <div className="px-5 py-4">
                <p className={sectionTitle} id={`trigger-${missionId}`}>
                    Modèle ouvert après « Envoi mail »
                </p>
                <p className={hint}>Le SDR qui choisit « Envoi mail » trouve l&apos;email déjà écrit.</p>
                {data.templates.length === 0 ? (
                    <div className="mt-2.5 rounded-xl border border-dashed border-line px-4 py-3.5 text-[12px] leading-snug text-ink-3">
                        Aucun modèle sur cette mission. Ajoutez-en depuis <span className="font-semibold text-ink-2">Emails, Templates</span>, il apparaîtra ici.
                    </div>
                ) : (
                    <ul ref={listRef} className="mt-2 space-y-0.5" role="radiogroup" aria-labelledby={`trigger-${missionId}`} onKeyDown={onRadioKey}>
                        {options.map((t) => {
                            const selected = t.templateId === trigger;
                            return (
                                <li key={t.templateId || "none"}>
                                    <button
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        data-value={t.templateId}
                                        tabIndex={selected ? 0 : -1}
                                        onClick={() => void chooseTrigger(t.templateId)}
                                        className={cn(
                                            "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-[background-color,color] duration-150",
                                            EASE,
                                            FOCUS_RING,
                                            selected ? "bg-primary-50 font-semibold text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                                            !t.templateId && !selected && "text-ink-3",
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                "grid size-4 shrink-0 place-items-center rounded-full border transition-[background-color,border-color] duration-150",
                                                selected ? "border-primary bg-primary text-primary-fg" : "border-line-strong",
                                            )}
                                            aria-hidden
                                        >
                                            {selected && (triggerBusy ? <Loader2 size={10} className="animate-spin" /> : <Check size={10} strokeWidth={2.5} absoluteStrokeWidth />)}
                                        </span>
                                        <span className="min-w-0 truncate">{t.name}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {/* Mission signature */}
            <div className="space-y-2.5 px-5 py-4">
                <div>
                    <p className={sectionTitle}>Signature de la mission</p>
                    <p className={hint}>Écrite une fois, remplie pour chaque SDR. Elle remplace leur signature personnelle sur cette mission.</p>
                </div>
                <SignatureEditor value={signature} onChange={setSignature} placeholder={STARTER} rows={4} onSubmit={() => void saveSignature()} />
                <div>
                    <input
                        value={logoUrl}
                        onChange={(e) => setLogoUrl(e.target.value)}
                        placeholder="Logo du client, adresse https:// (facultatif)"
                        aria-label="Adresse du logo"
                        aria-invalid={logoInvalid}
                        aria-describedby={logoInvalid ? `logo-err-${missionId}` : undefined}
                        inputMode="url"
                        spellCheck={false}
                        className={input}
                    />
                    {logoInvalid && (
                        <p id={`logo-err-${missionId}`} className="mt-1 text-[12px] font-medium text-danger">
                            L&apos;adresse doit commencer par https:// (une image en ligne).
                        </p>
                    )}
                </div>

                {/* What a prospect sees, for one SDR of the mission */}
                <div className="rounded-xl bg-surface-2/60 px-3.5 py-3">
                    <div className="mb-1.5 flex items-center gap-2">
                        <span className="text-[12px] font-medium text-ink-3">Aperçu</span>
                        {data.sdrs.length > 1 ? (
                            <select
                                value={previewSdr?.userId ?? ""}
                                onChange={(e) => setPreviewFor(e.target.value)}
                                aria-label="Aperçu pour"
                                className="min-w-0 rounded-md bg-transparent text-[12px] font-semibold text-ink-2 transition-colors hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/30"
                            >
                                {data.sdrs.map((s) => (
                                    <option key={s.userId} value={s.userId}>
                                        pour {s.name}
                                    </option>
                                ))}
                            </select>
                        ) : previewSdr ? (
                            <span className="text-[12px] font-semibold text-ink-2">pour {previewSdr.name}</span>
                        ) : null}
                    </div>
                    <SignaturePreview
                        html={livePreview}
                        empty={signature.trim() ? "Tous les champs sont vides pour ce SDR." : "Sans signature de mission, chaque SDR signe avec la sienne."}
                    />
                </div>

                <div className="flex items-center gap-2">
                    {!signature.trim() && (
                        <button type="button" onClick={() => setSignature(STARTER)} className={cn(smallButton, "-ms-3 text-primary-700 hover:bg-primary-50")}>
                            Partir d&apos;un modèle
                        </button>
                    )}
                    <span className="flex-1" />
                    {sigDirty && (
                        <button
                            type="button"
                            onClick={() => {
                                setSignature(data.emailSignature ?? "");
                                setLogoUrl(data.emailSignatureLogoUrl ?? "");
                            }}
                            className={ghostButton}
                        >
                            Annuler
                        </button>
                    )}
                    <button type="button" onClick={() => void saveSignature()} disabled={!sigDirty || logoInvalid || savingSig} className={primaryButton}>
                        {savingSig && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                        Enregistrer
                    </button>
                </div>
            </div>

            {/* Per-SDR */}
            <div className="px-5 py-4">
                <div className="flex items-baseline gap-2">
                    <p className={sectionTitle}>Signature de chaque SDR</p>
                    {data.sdrs.length > 0 && (
                        <span
                            className={cn(
                                "rounded-full px-2 py-px text-[11px] font-semibold tabular-nums",
                                incomplete ? "bg-warning-soft text-warning-ink" : "bg-success-soft text-success-ink",
                            )}
                        >
                            {incomplete ? `${incomplete} à compléter` : "Complètes"}
                        </span>
                    )}
                </div>
                {data.sdrs.length === 0 ? (
                    <div className="mt-2.5 flex items-start gap-2.5 rounded-xl border border-dashed border-line px-4 py-3.5">
                        <Users className="mt-0.5 size-4 shrink-0 text-ink-4" aria-hidden />
                        <p className="text-[12px] leading-snug text-ink-3">Aucun SDR sur la mission. Une fois affectés, leur signature apparaît ici avec ce qui manque.</p>
                    </div>
                ) : (
                    <ul className="mt-2 space-y-1.5">
                        {data.sdrs.map((s) => (
                            <SdrSignatureRow
                                key={s.userId}
                                missionId={missionId}
                                missionName={data.missionName}
                                clientName={data.clientName}
                                missionSignature={data.emailSignature}
                                logoUrl={data.emailSignatureLogoUrl}
                                mailboxes={data.mailboxes}
                                defaultMailboxId={data.defaultMailboxId}
                                sdr={s}
                                open={openSdr === s.userId}
                                onToggle={() => setOpenSdr((cur) => (cur === s.userId ? null : s.userId))}
                                onSaved={refresh}
                            />
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

function SdrSignatureRow({
    missionId,
    missionName,
    clientName,
    missionSignature,
    logoUrl,
    mailboxes,
    defaultMailboxId,
    sdr,
    open,
    onToggle,
    onSaved,
}: {
    mailboxes: MailboxOption[];
    defaultMailboxId: string | null;
    missionId: string;
    missionName: string;
    clientName: string | null;
    missionSignature: string | null;
    logoUrl: string | null;
    sdr: SdrRow;
    open: boolean;
    onToggle: () => void;
    onSaved: () => Promise<unknown> | void;
}) {
    const { success, error: showError } = useToast();
    const saved = useMemo(
        () => ({
            displayName: sdr.profile?.displayName ?? "",
            title: sdr.profile?.title ?? "",
            phone: sdr.profile?.phone ?? "",
            signature: sdr.profile?.signature ?? "",
            mailboxId: sdr.profile?.mailboxId ?? "",
        }),
        [sdr.profile],
    );
    const [form, setForm] = useState(saved);
    useEffect(() => setForm(saved), [saved]);
    const [saving, setSaving] = useState(false);
    const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => form[k] !== saved[k]);
    const ok = !!sdr.signatureHtml && sdr.missingFields.length === 0;
    const panelId = `sdr-sig-${missionId}-${sdr.userId}`;
    const ownMailbox = mailboxes.find((m) => m.id === sdr.profile?.mailboxId) ?? null;
    const sharedMailbox = mailboxes.find((m) => m.id === defaultMailboxId) ?? null;

    // Live: the profile being edited, else what the server resolved
    const live = useMemo(() => {
        if (!dirty) return sdr.signatureHtml;
        const text = form.signature.trim() || missionSignature?.trim();
        if (!text) return sdr.signatureHtml;
        return renderSignature(text, sdrVariables(sdr, missionName, clientName, { title: form.title, phone: form.phone }), logoUrl) || null;
    }, [dirty, form, missionSignature, sdr, missionName, clientName, logoUrl]);

    const save = async () => {
        if (!dirty || saving) return;
        setSaving(true);
        try {
            await put(missionId, { profile: { userId: sdr.userId, ...form, mailboxId: form.mailboxId || null } });
            await onSaved();
            success("Profil enregistré", `${sdr.name} signe ainsi sur cette mission.`);
            onToggle();
        } catch (err) {
            showError("Profil non enregistré", (err as Error).message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <li className={cn("rounded-xl transition-[background-color,box-shadow] duration-200", open ? "bg-surface shadow-edge" : "bg-surface-2/50 hover:bg-surface-2")}>
            <button
                type="button"
                onClick={onToggle}
                aria-expanded={open}
                aria-controls={panelId}
                className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", FOCUS_RING)}
            >
                <span className={cn("size-2 shrink-0 rounded-full", ok ? "bg-success" : "bg-warning")} aria-hidden />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-ink">{sdr.name}</span>
                    <span className={cn("block truncate text-[12px]", ok ? "text-ink-3" : "text-warning-ink")}>
                        {!sdr.signatureHtml ? "Pas de signature" : sdr.missingFields.length ? `Manque : ${sdr.missingFields.join(", ")}` : sdr.signatureLabel}
                        {ownMailbox && <span className="text-ink-3">, écrit depuis {ownMailbox.email}</span>}
                    </span>
                </span>
                <ChevronDown className={cn("size-4 shrink-0 text-ink-3 transition-transform duration-200", EASE, open && "rotate-180")} aria-hidden />
            </button>

            {/* Height animates through grid rows; closed content is inert */}
            <div
                id={panelId}
                inert={!open}
                className={cn("grid transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none", EASE, open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}
            >
                <div className="min-h-0 overflow-hidden">
                    <div className="space-y-3 px-3 pb-3">
                        <div className="rounded-lg bg-surface-2/70 px-3 py-2.5">
                            <p className="mb-1 text-[12px] text-ink-3">
                                {form.displayName.trim() || sdr.fromName ? `Expéditeur : ${form.displayName.trim() || sdr.fromName}` : "Expéditeur : nom de la boîte mail"}
                            </p>
                            <SignaturePreview html={live} empty="Ses emails partent sans signature." />
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <label className="block sm:col-span-2">
                                <span className="mb-1 block text-[12px] font-medium text-ink-2">Boîte d&apos;envoi</span>
                                <select value={form.mailboxId} onChange={(e) => setForm({ ...form, mailboxId: e.target.value })} className={cn(input, "pr-8")}>
                                    <option value="">{sharedMailbox ? `Boîte de la mission (${sharedMailbox.email})` : "Boîte de la mission (aucune choisie)"}</option>
                                    {mailboxes
                                        .filter((m) => m.id !== defaultMailboxId)
                                        .map((m) => (
                                            <option key={m.id} value={m.id}>
                                                {m.email}
                                                {m.ownerName ? ` (boîte de ${m.ownerName})` : ""}
                                            </option>
                                        ))}
                                </select>
                                <span className="mt-1 block text-[12px] text-ink-3">Sa propre boîte pour cette mission : les réponses y arrivent. Sinon, la boîte commune.</span>
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ink-2">Nom d&apos;expéditeur</span>
                                <input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder={`${sdr.name}, ${clientName ?? "client"}`} maxLength={120} className={input} />
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ink-2">Poste sur cette mission</span>
                                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={sdr.defaults.title || "Business Developer"} maxLength={120} className={input} />
                            </label>
                            <label className="block sm:col-span-2">
                                <span className="mb-1 block text-[12px] font-medium text-ink-2">Téléphone affiché</span>
                                <input
                                    value={form.phone}
                                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                                    placeholder={sdr.defaults.phone || "+33 1 00 00 00 00"}
                                    type="tel"
                                    maxLength={40}
                                    className={input}
                                />
                            </label>
                        </div>
                        <details className="group" open={!!saved.signature || undefined}>
                            <summary className={cn("flex cursor-pointer list-none items-center gap-1.5 rounded-md text-[12px] font-semibold text-ink-2 transition-colors hover:text-ink [&::-webkit-details-marker]:hidden", FOCUS_RING)}>
                                <PenLine className="size-3.5" aria-hidden />
                                Signature propre à ce SDR
                                <ChevronDown className="size-3.5 text-ink-4 transition-transform duration-150 group-open:rotate-180" aria-hidden />
                            </summary>
                            <div className="mt-2">
                                <SignatureEditor value={form.signature} onChange={(v) => setForm({ ...form, signature: v })} rows={4} placeholder="Vide : la signature de la mission s'applique." onSubmit={() => void save()} />
                            </div>
                        </details>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setForm(saved);
                                    onToggle();
                                }}
                                className={ghostButton}
                            >
                                {dirty ? "Annuler" : "Fermer"}
                            </button>
                            <button type="button" onClick={() => void save()} disabled={!dirty || saving} className={primaryButton}>
                                {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                                Enregistrer
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </li>
    );
}
