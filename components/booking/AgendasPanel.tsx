"use client";

/**
 * "Agendas": the calendar links the team books meetings with, the company's
 * first and then each commercial's. One panel for both sides:
 *
 *  - mode "manager" (client drawer): also stops or removes a commercial and
 *    opens or closes their portal access;
 *  - mode "client" (portal settings): a client keeps its own team up to date.
 */

import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    AlertTriangle, Building2, CalendarCheck, Check, Copy, ExternalLink, KeyRound,
    Loader2, Pencil, Plus, ShieldCheck, Trash2,
} from "@/components/icons";
import { ConfirmModal, useToast } from "@/components/ui";
import { Field, FormStatus, INPUT, PRIMARY_BUTTON, SECONDARY_BUTTON, Toggle } from "@/components/settings/SettingsUI";
import { cn } from "@/lib/utils";
import { clientDetailQueryKey } from "@/lib/query-keys";
import {
    DEFAULT_LINK_MINUTES, BOOKING_URL_ERROR, isEmbeddableBookingUrl, parseBookingUrl, type BookingLink,
} from "@/lib/booking/links";
import { primaryValue, withPrimaryValue, type AgendaCommercial, type AgendaData } from "@/lib/booking/commercial";

export type AgendasMode = "manager" | "client";

const DURATIONS = [15, 20, 30, 45, 60, 90];
const CARD = "rounded-2xl border border-line bg-surface p-4";
const ICON_BUTTON = "inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40";
const CHIP = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium";

/** `success: false` becomes a thrown error carrying the server's sentence. */
async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
    const res = await fetch(url, {
        method,
        ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const json = await res.json();
    if (!json.success) {
        // Zod messages arrive as "bookingLinks.0.url: Lien invalide…": keep the sentence.
        throw new Error(String(json.error || "Enregistrement impossible").replace(/^[\w.]+: /, ""));
    }
    return json.data as T;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Enregistrement impossible");
const fullName = (c: AgendaCommercial) => `${c.firstName} ${c.lastName}`.trim();
const hasUsableLink = (c: AgendaCommercial) => c.bookingLinks.some((l) => parseBookingUrl(l.url));

export function AgendasPanel({
    clientId,
    mode,
    onChanged,
}: {
    clientId: string;
    mode: AgendasMode;
    /** After any save; `companyUrl` is set when the company link changed. */
    onChanged?: (change: { companyUrl?: string }) => void;
}) {
    const queryClient = useQueryClient();
    const key = [...clientDetailQueryKey(clientId), "agendas"];
    const { data, error, refetch } = useQuery({
        queryKey: key,
        queryFn: () => call<AgendaData>(`/api/clients/${clientId}/agendas`),
    });

    const changed = (change: { companyUrl?: string } = {}) => {
        // The drawer's own client detail shares the prefix, so its counts follow.
        void queryClient.invalidateQueries({ queryKey: clientDetailQueryKey(clientId) });
        onChanged?.(change);
    };

    if (error) {
        return (
            <div className={CARD}>
                <FormStatus error={messageOf(error)} />
                <button type="button" onClick={() => void refetch()} className={cn(SECONDARY_BUTTON, "mt-3")}>Réessayer</button>
            </div>
        );
    }
    if (!data) {
        return (
            <div className={cn(CARD, "flex items-center gap-2 text-sm text-ink-3")} role="status">
                <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Chargement des agendas
            </div>
        );
    }
    return <AgendasView clientId={clientId} mode={mode} data={data} onChanged={changed} />;
}

/** Everything below the loading state, apart from it so it can be rendered with sample data. */
export function AgendasView({
    clientId,
    mode,
    data,
    onChanged,
    initialEditing = null,
}: {
    clientId: string;
    mode: AgendasMode;
    data: AgendaData;
    onChanged: (change?: { companyUrl?: string }) => void;
    initialEditing?: string | null;
}) {
    /** "new", a commercial's id, or nothing: one form open at a time. */
    const [editing, setEditing] = useState<string | null>(initialEditing);
    const missing = data.commercials.filter((c) => c.isActive && !hasUsableLink(c)).length;
    const close = () => setEditing(null);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                    {/* The portal's settings page already titles this section. */}
                    {mode === "manager" && <h3 className="text-base font-semibold tracking-tight text-ink">Commerciaux et agendas</h3>}
                    <p className="mt-0.5 text-[13px] text-ink-3">
                        {data.commercials.length} commercia{data.commercials.length > 1 ? "ux" : "l"}
                        {missing > 0 && <span className="font-medium text-amber-700">, {missing} sans agenda</span>}
                    </p>
                </div>
                <button type="button" onClick={() => setEditing("new")} disabled={editing === "new"} className={SECONDARY_BUTTON}>
                    <Plus className="h-4 w-4" aria-hidden /> Ajouter un commercial
                </button>
            </div>

            <CompanyLink clientId={clientId} mode={mode} url={data.companyUrl} onChanged={onChanged} />

            {editing === "new" && (
                <div className={CARD}>
                    <CommercialForm clientId={clientId} mode={mode} onClose={close} onSaved={() => { close(); onChanged(); }} />
                </div>
            )}

            {data.commercials.length === 0 && editing !== "new" && (
                <div className="rounded-2xl border border-dashed border-line p-8 text-center">
                    <p className="text-sm font-medium text-ink-2">Aucun commercial</p>
                    <p className="mt-1 text-[13px] text-ink-3">
                        {mode === "client"
                            ? "Ajoutez les personnes de votre équipe qui reçoivent les rendez-vous."
                            : "Ajoutez les personnes du client qui reçoivent les rendez-vous."}
                    </p>
                </div>
            )}

            <ul className="space-y-3">
                {data.commercials.map((c) => (
                    <li key={c.id} className={CARD}>
                        {editing === c.id ? (
                            <CommercialForm clientId={clientId} mode={mode} commercial={c} onClose={close} onSaved={() => { close(); onChanged(); }} />
                        ) : (
                            <CommercialRow clientId={clientId} mode={mode} commercial={c} onEdit={() => setEditing(c.id)} onChanged={onChanged} />
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}

// ── Company link ────────────────────────────────────────────────────────────

function CompanyLink({
    clientId,
    mode,
    url,
    onChanged,
}: {
    clientId: string;
    mode: AgendasMode;
    url: string;
    onChanged: (change?: { companyUrl?: string }) => void;
}) {
    const toast = useToast();
    const [draft, setDraft] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const save = async (e: FormEvent) => {
        e.preventDefault();
        const value = (draft ?? "").trim();
        const parsed = value ? parseBookingUrl(value) : "";
        if (parsed === null) {
            setError(BOOKING_URL_ERROR);
            return;
        }
        setSaving(true);
        setError(null);
        try {
            await call(`/api/clients/${clientId}/agendas`, "PATCH", { bookingUrl: parsed });
            setDraft(null);
            toast.success("Enregistré", parsed ? "Le lien de l’entreprise est à jour." : "Le lien de l’entreprise est retiré.");
            onChanged({ companyUrl: parsed });
        } catch (err) {
            setError(messageOf(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={CARD}>
            <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-3">
                    <Building2 className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{mode === "client" ? "Agenda de votre entreprise" : "Agenda de l’entreprise"}</p>
                    <p className="text-[13px] text-ink-3">Proposé quand le rendez-vous ne vise pas un commercial en particulier.</p>
                </div>
                {draft === null && (
                    <button type="button" onClick={() => setDraft(url)} className={ICON_BUTTON} aria-label={url ? "Modifier le lien de l’entreprise" : "Ajouter le lien de l’entreprise"}>
                        {url ? <Pencil className="h-4 w-4" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
                    </button>
                )}
            </div>

            {draft === null ? (
                <div className="mt-3 pl-[52px]">
                    {url ? <LinkLine url={url} name="l’entreprise" /> : <p className="text-[13px] text-ink-3">Aucun lien</p>}
                </div>
            ) : (
                <form onSubmit={save} noValidate className="mt-3 space-y-3 pl-[52px]">
                    <Field label="Adresse de l’agenda" hint="Calendly, Cal.com, Google Agenda, HubSpot, Microsoft Bookings. Laissez vide pour le retirer.">
                        {(id) => (
                            <input
                                id={id}
                                type="url"
                                inputMode="url"
                                autoFocus
                                value={draft}
                                onChange={(e) => { setDraft(e.target.value); setError(null); }}
                                placeholder="https://calendly.com/votre-lien"
                                className={INPUT}
                            />
                        )}
                    </Field>
                    <FormStatus error={error} />
                    <div className="flex flex-wrap gap-2">
                        <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
                            {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}
                            Enregistrer
                        </button>
                        <button type="button" onClick={() => { setDraft(null); setError(null); }} disabled={saving} className={SECONDARY_BUTTON}>Annuler</button>
                    </div>
                </form>
            )}
        </div>
    );
}

// ── One link ────────────────────────────────────────────────────────────────

function LinkLine({ url, name, label, minutes }: { url: string; name: string; label?: string; minutes?: number }) {
    const toast = useToast();
    const href = parseBookingUrl(url);

    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {label && <span className="text-[13px] font-medium text-ink">{label}</span>}
            {minutes && <span className={cn(CHIP, "bg-surface-2 text-ink-3 tabular-nums")}>{minutes} min</span>}
            <span className="min-w-0 max-w-full truncate text-[13px] text-ink-3" title={url}>{url.replace(/^https?:\/\//i, "")}</span>
            {href ? (
                <span className="inline-flex">
                    <a href={href} target="_blank" rel="noopener noreferrer" className={ICON_BUTTON} aria-label={`Tester le lien de ${name}`} title="Tester le lien">
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </a>
                    <button
                        type="button"
                        onClick={() => { void navigator.clipboard.writeText(href); toast.success("Lien copié", label || url); }}
                        className={ICON_BUTTON}
                        aria-label={`Copier le lien de ${name}`}
                        title="Copier le lien"
                    >
                        <Copy className="h-3.5 w-3.5" aria-hidden />
                    </button>
                </span>
            ) : (
                <span className={cn(CHIP, "bg-rose-50 text-rose-700")}>
                    <AlertTriangle className="h-3 w-3" aria-hidden /> Lien invalide, à corriger
                </span>
            )}
            {href && !isEmbeddableBookingUrl(href) && (
                <span className={cn(CHIP, "bg-amber-50 text-amber-800")}>S’ouvre dans un nouvel onglet</span>
            )}
        </div>
    );
}

// ── One commercial ──────────────────────────────────────────────────────────

function CommercialRow({
    clientId,
    mode,
    commercial,
    onEdit,
    onChanged,
}: {
    clientId: string;
    mode: AgendasMode;
    commercial: AgendaCommercial;
    onEdit: () => void;
    onChanged: () => void;
}) {
    const toast = useToast();
    const [confirm, setConfirm] = useState<"delete" | "revoke" | null>(null);
    const [busy, setBusy] = useState(false);
    const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
    const name = fullName(commercial);
    const email = primaryValue(commercial.emails);
    const base = `/api/clients/${clientId}/interlocuteurs/${commercial.id}`;
    const isManager = mode === "manager";

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        try {
            await action();
            setConfirm(null);
            onChanged();
        } catch (err) {
            toast.error("Erreur", messageOf(err));
        } finally {
            setBusy(false);
        }
    };

    const openPortal = () => run(async () => {
        const result = await call<{ user: { email: string }; generatedPassword?: string | null; alreadyExists?: boolean }>(`${base}/activate-portal`, "POST");
        if (result.generatedPassword) setCredentials({ email: result.user.email, password: result.generatedPassword });
        else toast.success("Accès existant", `${name} avait déjà un compte.`);
    });

    return (
        <div>
            <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-surface-2 text-sm font-semibold text-ink-2" aria-hidden>
                    {commercial.firstName[0]}{commercial.lastName[0]}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                        {name}
                        {!commercial.isActive && <span className={cn(CHIP, "bg-surface-2 text-ink-3")}>Inactif</span>}
                        {commercial.isActive && !hasUsableLink(commercial) && <span className={cn(CHIP, "bg-amber-50 text-amber-800")}>Aucun agenda</span>}
                        {commercial.portal && (
                            <span className={cn(CHIP, commercial.portal.isActive ? "bg-emerald-50 text-emerald-700" : "bg-surface-2 text-ink-3")}>
                                <ShieldCheck className="h-3 w-3" aria-hidden /> {commercial.portal.isActive ? "Portail actif" : "Portail suspendu"}
                            </span>
                        )}
                    </p>
                    <p className="flex flex-wrap gap-x-3 text-[13px] text-ink-3">
                        {commercial.title && <span>{commercial.title}</span>}
                        {email && <span className="break-all">{email}</span>}
                        {primaryValue(commercial.phones) && <span className="tabular-nums">{primaryValue(commercial.phones)}</span>}
                        {commercial.territory && <span>{commercial.territory}</span>}
                    </p>
                </div>
                <div className="flex flex-shrink-0">
                    <button type="button" onClick={onEdit} className={ICON_BUTTON} aria-label={`Modifier ${name}`} title="Modifier">
                        <Pencil className="h-4 w-4" aria-hidden />
                    </button>
                    {isManager && (
                        <button type="button" onClick={() => setConfirm("delete")} className={cn(ICON_BUTTON, "hover:bg-rose-50 hover:text-rose-700")} aria-label={`Supprimer ${name}`} title="Supprimer">
                            <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                    )}
                </div>
            </div>

            <div className="mt-3 space-y-1.5 pl-[52px]">
                {commercial.bookingLinks.map((link, index) => (
                    <LinkLine key={index} url={link.url} name={name} label={link.label} minutes={link.durationMinutes} />
                ))}
                {commercial.bookingLinks.length === 0 && (
                    <button type="button" onClick={onEdit} className="rounded text-[13px] font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                        Ajouter son agenda
                    </button>
                )}
            </div>

            {isManager && (
                <div className="mt-3 border-t border-line-subtle pt-2 pl-[52px]">
                    {commercial.portal ? (
                        <button type="button" onClick={() => setConfirm("revoke")} disabled={busy} className="rounded text-[13px] font-medium text-ink-3 hover:text-rose-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                            Révoquer l’accès au portail
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => void openPortal()}
                            disabled={busy || !commercial.isActive || !email}
                            title={!email ? "Ajoutez d’abord un e-mail" : undefined}
                            className="inline-flex items-center gap-1.5 rounded text-[13px] font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:text-ink-3 disabled:no-underline"
                        >
                            {busy ? <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden /> : <KeyRound className="h-3.5 w-3.5" aria-hidden />}
                            {email ? "Créer son accès au portail" : "Ajoutez un e-mail pour créer son accès"}
                        </button>
                    )}
                </div>
            )}

            {credentials && (
                <div role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[13px] text-ink-2">
                    <p className="font-semibold text-ink">Accès créé. Le mot de passe est aussi gardé dans le coffre.</p>
                    <p className="mt-1 break-all">Identifiant : {credentials.email}</p>
                    <p className="break-all">Mot de passe : <span className="font-mono">{credentials.password}</span></p>
                    <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={() => { void navigator.clipboard.writeText(`${credentials.email}\n${credentials.password}`); toast.success("Copié", name); }} className={SECONDARY_BUTTON}>
                            <Copy className="h-3.5 w-3.5" aria-hidden /> Copier
                        </button>
                        <button type="button" onClick={() => setCredentials(null)} className={SECONDARY_BUTTON}>
                            <Check className="h-3.5 w-3.5" aria-hidden /> C’est noté
                        </button>
                    </div>
                </div>
            )}

            <ConfirmModal
                isOpen={confirm === "delete"}
                onClose={() => setConfirm(null)}
                onConfirm={() => void run(async () => { await call(base, "DELETE"); toast.success("Commercial supprimé", name); })}
                title={`Supprimer ${name} ?`}
                message={`Ses agendas sont retirés et ses listes ne lui sont plus attribuées.${commercial.portal ? " Son accès au portail est révoqué." : ""}`}
                confirmText="Supprimer"
                variant="danger"
                isLoading={busy}
            />
            <ConfirmModal
                isOpen={confirm === "revoke"}
                onClose={() => setConfirm(null)}
                onConfirm={() => void run(async () => { await call(`${base}/activate-portal`, "DELETE"); toast.success("Accès révoqué", name); })}
                title="Révoquer l’accès au portail ?"
                message={`${name} ne pourra plus se connecter. Ses agendas et ses rendez-vous sont conservés.`}
                confirmText="Révoquer"
                variant="danger"
                isLoading={busy}
            />
        </div>
    );
}

// ── Form ────────────────────────────────────────────────────────────────────

const emptyLink = (): BookingLink => ({ label: "", url: "", durationMinutes: DEFAULT_LINK_MINUTES });

function CommercialForm({
    clientId,
    mode,
    commercial,
    onClose,
    onSaved,
}: {
    clientId: string;
    mode: AgendasMode;
    commercial?: AgendaCommercial;
    onClose: () => void;
    onSaved: () => void;
}) {
    const toast = useToast();
    const [firstName, setFirstName] = useState(commercial?.firstName ?? "");
    const [lastName, setLastName] = useState(commercial?.lastName ?? "");
    const [title, setTitle] = useState(commercial?.title ?? "");
    const [email, setEmail] = useState(primaryValue(commercial?.emails ?? []));
    const [phone, setPhone] = useState(primaryValue(commercial?.phones ?? []));
    const [links, setLinks] = useState<BookingLink[]>(commercial?.bookingLinks.length ? commercial.bookingLinks : [emptyLink()]);
    const [department, setDepartment] = useState(commercial?.department ?? "");
    const [territory, setTerritory] = useState(commercial?.territory ?? "");
    const [notes, setNotes] = useState(commercial?.notes ?? "");
    const [isActive, setIsActive] = useState(commercial?.isActive ?? true);
    const [saving, setSaving] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const filled = links.filter((l) => l.url.trim());
    const emailError = email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? "Format d’e-mail invalide" : null;
    const isManager = mode === "manager";
    const patchLink = (index: number, patch: Partial<BookingLink>) => {
        setLinks((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
        setError(null);
    };

    const save = async (e: FormEvent) => {
        e.preventDefault();
        setSubmitted(true);
        if (!firstName.trim() || !lastName.trim()) return setError("Le prénom et le nom sont obligatoires.");
        if (emailError) return setError(emailError);
        if (filled.some((l) => !parseBookingUrl(l.url))) return setError(BOOKING_URL_ERROR);

        const payload = {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            title: title.trim(),
            emails: withPrimaryValue(commercial?.emails ?? [], email),
            phones: withPrimaryValue(commercial?.phones ?? [], phone),
            bookingLinks: filled,
            ...(isManager && { department: department.trim(), territory: territory.trim(), notes: notes.trim(), isActive }),
        };
        setSaving(true);
        setError(null);
        try {
            const base = `/api/clients/${clientId}/interlocuteurs`;
            await call(commercial ? `${base}/${commercial.id}` : base, commercial ? "PUT" : "POST", payload);
            toast.success(commercial ? "Enregistré" : "Commercial ajouté", `${payload.firstName} ${payload.lastName}`);
            onSaved();
        } catch (err) {
            setError(messageOf(err));
            setSaving(false);
        }
    };

    const input = (label: string, value: string, set: (v: string) => void, props: { type?: string; autoFocus?: boolean; hint?: ReactNode } = {}) => (
        <Field label={label} hint={props.hint}>
            {(id) => (
                <input id={id} type={props.type ?? "text"} autoFocus={props.autoFocus} value={value} onChange={(e) => { set(e.target.value); setError(null); }} className={INPUT} />
            )}
        </Field>
    );

    return (
        <form onSubmit={save} noValidate className="space-y-4" aria-label={commercial ? `Modifier ${fullName(commercial)}` : "Nouveau commercial"}>
            <p className="text-sm font-semibold text-ink">{commercial ? `Modifier ${fullName(commercial)}` : "Nouveau commercial"}</p>
            <div className="grid gap-3 sm:grid-cols-2">
                {input("Prénom", firstName, setFirstName, { autoFocus: true })}
                {input("Nom", lastName, setLastName)}
                {input("E-mail", email, setEmail, {
                    type: "email",
                    hint: commercial?.portal && email.trim().toLowerCase() !== commercial.portal.email.toLowerCase()
                        ? `Sa connexion au portail reste ${commercial.portal.email}.`
                        : undefined,
                })}
                {input("Téléphone", phone, setPhone, { type: "tel" })}
                {input("Poste", title, setTitle)}
                {isManager && input("Département", department, setDepartment)}
                {isManager && input("Territoire", territory, setTerritory)}
            </div>

            <fieldset className="space-y-2">
                <legend className="mb-1 text-[13px] font-semibold text-ink">Agendas</legend>
                {links.map((link, index) => {
                    const invalid = submitted && link.url.trim() !== "" && !parseBookingUrl(link.url);
                    return (
                        <div key={index} className="rounded-xl border border-line-subtle bg-surface-2 p-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    value={link.label}
                                    onChange={(e) => patchLink(index, { label: e.target.value })}
                                    placeholder="Nom du créneau, ex. Découverte"
                                    aria-label={`Nom du lien ${index + 1}`}
                                    maxLength={80}
                                    className={cn(INPUT, "min-w-[160px] flex-1")}
                                />
                                <select
                                    value={link.durationMinutes}
                                    onChange={(e) => patchLink(index, { durationMinutes: Number(e.target.value) })}
                                    aria-label={`Durée du lien ${index + 1}`}
                                    className={cn(INPUT, "w-28")}
                                >
                                    {[...new Set([...DURATIONS, link.durationMinutes])].sort((a, b) => a - b).map((d) => (
                                        <option key={d} value={d}>{d} min</option>
                                    ))}
                                </select>
                                <button type="button" onClick={() => setLinks((prev) => prev.filter((_, i) => i !== index))} className={ICON_BUTTON} aria-label={`Retirer le lien ${index + 1}`} title="Retirer ce lien">
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                </button>
                            </div>
                            <input
                                type="url"
                                inputMode="url"
                                value={link.url}
                                onChange={(e) => patchLink(index, { url: e.target.value })}
                                placeholder="https://calendly.com/prenom-nom"
                                aria-label={`Adresse du lien ${index + 1}`}
                                aria-invalid={invalid}
                                className={cn(INPUT, "mt-2", invalid && "border-rose-400")}
                            />
                        </div>
                    );
                })}
                <button type="button" onClick={() => setLinks((prev) => [...prev, emptyLink()])} className="inline-flex items-center gap-1 rounded text-[13px] font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <Plus className="h-3.5 w-3.5" aria-hidden /> Ajouter un lien
                </button>
            </fieldset>

            {isManager && (
                <>
                    <Field label="Notes internes" hint="Jamais visibles par le client.">
                        {(id) => <textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={cn(INPUT, "h-auto py-2")} />}
                    </Field>
                    {commercial && (
                        <div className="flex items-center justify-between gap-3 rounded-xl border border-line-subtle p-3">
                            <div>
                                <p className="text-[13px] font-semibold text-ink">Commercial actif</p>
                                <p className="text-[13px] text-ink-3">
                                    {isActive ? "Ses agendas sont proposés aux SDR." : `Ses agendas ne sont plus proposés${commercial.portal ? " et son accès au portail est suspendu" : ""}.`}
                                </p>
                            </div>
                            <Toggle checked={isActive} onChange={setIsActive} label="Commercial actif" />
                        </div>
                    )}
                </>
            )}

            <FormStatus error={error} />
            <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
                    {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}
                    Enregistrer
                </button>
                <button type="button" onClick={onClose} disabled={saving} className={SECONDARY_BUTTON}>Annuler</button>
            </div>
        </form>
    );
}
