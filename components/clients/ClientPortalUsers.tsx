"use client";

/**
 * Who can sign in to a client's portal, in the client drawer: create a client
 * access, change it, reset its password, cut it. Commercial accounts are listed
 * too, but they are created and removed with the commercial ("Commerciaux").
 */

import { useState, type FormEvent } from "react";
import { Loader2, Plus } from "@/components/icons";
import { ConfirmModal, useToast } from "@/components/ui";
import { DANGER_BUTTON, Field, FormStatus, INPUT, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/settings/SettingsUI";
import { apiCall, errorMessage } from "@/lib/clients/api-call";
import { cn } from "@/lib/utils";
import { CredentialsNotice, type Credentials } from "./CredentialsNotice";

export interface PortalUser {
    id: string;
    name: string | null;
    email: string;
    role: string;
    isActive: boolean;
    createdAt: string;
    lastSignInAt: string | null;
    lastConnectedAt: string | null;
    lastSignInIp?: string | null;
    lastSignInCountry?: string | null;
}

const CHIP = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium";
const MIN_PASSWORD = 6;

/** 16 characters without look-alikes (no 0/O, 1/l/I), from the browser's secure generator. */
function generatePassword(): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*?";
    return Array.from(crypto.getRandomValues(new Uint32Array(16)), (n) => alphabet[n % alphabet.length]).join("");
}

const dateTime = (value: string | null | undefined, empty: string) =>
    value ? new Date(value).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : empty;

export function ClientPortalUsers({
    clientId,
    users,
    commercialIdByUserId,
    onChanged,
    initialOpen = null,
}: {
    clientId: string;
    users: PortalUser[];
    /** Portal account id → the commercial it belongs to, for the test e-mail. */
    commercialIdByUserId: Record<string, string>;
    onChanged: () => void;
    initialOpen?: string | null;
}) {
    /** "new", a user's id, or nothing. */
    const [open, setOpen] = useState<string | null>(initialOpen);
    const [created, setCreated] = useState<Credentials | null>(null);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13px] text-ink-3">
                    {users.length === 0 ? "Aucun compte" : `${users.length} compte${users.length > 1 ? "s" : ""}`}
                </p>
                <button type="button" onClick={() => { setCreated(null); setOpen("new"); }} disabled={open === "new"} className={PRIMARY_BUTTON}>
                    <Plus className="h-4 w-4" aria-hidden /> Nouvel accès client
                </button>
            </div>

            {created && <CredentialsNotice title="Accès créé. Ce mot de passe ne sera plus affiché." credentials={created} onClose={() => setCreated(null)} />}

            {open === "new" && (
                <NewAccessForm
                    clientId={clientId}
                    onClose={() => setOpen(null)}
                    onCreated={(credentials) => { setOpen(null); setCreated(credentials); onChanged(); }}
                />
            )}

            {users.length > 0 && (
                <ul className="divide-y divide-line-subtle">
                    {users.map((user) => (
                        <li key={user.id} className="py-3">
                            <div className="flex flex-wrap items-center gap-3">
                                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-ink-2" aria-hidden>
                                    {(user.name || user.email)[0]?.toUpperCase()}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                                        <span className="truncate">{user.name || user.email}</span>
                                        <span className={cn(CHIP, user.role === "COMMERCIAL" ? "bg-sky-50 text-sky-700" : "bg-violet-50 text-violet-700")}>{user.role === "COMMERCIAL" ? "Commercial" : "Client"}</span>
                                        {!user.isActive && <span className={cn(CHIP, "bg-rose-50 text-rose-700")}>Désactivé</span>}
                                    </p>
                                    <p className="truncate text-[13px] text-ink-3">{user.email}</p>
                                </div>
                                <p className="text-[13px] text-ink-3">Vu : {dateTime(user.lastSignInAt || user.lastConnectedAt, "jamais")}</p>
                                <button type="button" onClick={() => setOpen(open === user.id ? null : user.id)} aria-expanded={open === user.id} className={SECONDARY_BUTTON}>
                                    {open === user.id ? "Fermer" : "Gérer"}
                                </button>
                            </div>
                            {open === user.id && (
                                <ManageAccess
                                    clientId={clientId}
                                    user={user}
                                    commercialId={commercialIdByUserId[user.id]}
                                    onChanged={onChanged}
                                />
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function NewAccessForm({ clientId, onClose, onCreated }: { clientId: string; onClose: () => void; onCreated: (c: Credentials) => void }) {
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (name.trim().length < 2 || !email.trim()) return setError("Le nom et l’e-mail sont obligatoires.");
        if (password && password.length < MIN_PASSWORD) return setError(`Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`);
        const secret = password || generatePassword();
        setSaving(true);
        setError(null);
        try {
            await apiCall("/api/users", "POST", { name: name.trim(), email: email.trim(), password: secret, role: "CLIENT", clientId });
            onCreated({ email: email.trim(), password: secret });
        } catch (err) {
            setError(errorMessage(err));
            setSaving(false);
        }
    };

    return (
        <form onSubmit={submit} noValidate aria-label="Nouvel accès client" className="space-y-3 rounded-xl border border-primary/40 bg-surface-2 p-3">
            <p className="text-sm font-semibold text-ink">Nouvel accès client</p>
            <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Nom complet">{(id) => <input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />}</Field>
                <Field label="E-mail">{(id) => <input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} />}</Field>
                <Field label="Mot de passe">
                    {(id) => <input id={id} type="password" autoComplete="new-password" placeholder="Auto" value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} />}
                </Field>
            </div>
            <FormStatus error={error} />
            <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
                    {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}
                    Créer l’accès
                </button>
                <button type="button" onClick={onClose} disabled={saving} className={SECONDARY_BUTTON}>Annuler</button>
            </div>
        </form>
    );
}

function ManageAccess({
    clientId,
    user,
    commercialId,
    onChanged,
}: {
    clientId: string;
    user: PortalUser;
    commercialId?: string;
    onChanged: () => void;
}) {
    const toast = useToast();
    const [name, setName] = useState(user.name ?? "");
    const [email, setEmail] = useState(user.email);
    const [password, setPassword] = useState("");
    const [reset, setReset] = useState<Credentials | null>(null);
    const [busy, setBusy] = useState<"profile" | "password" | "status" | "test" | "delete" | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const isCommercial = user.role === "COMMERCIAL";
    const label = user.name || user.email;
    const dirty = name.trim() !== (user.name ?? "") || email.trim() !== user.email;

    const run = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
        setBusy(kind);
        try {
            await action();
        } catch (err) {
            toast.error("Erreur", errorMessage(err));
        } finally {
            setBusy(null);
        }
    };
    const spinner = (kind: typeof busy) => busy === kind && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />;

    const saveProfile = (e: FormEvent) => {
        e.preventDefault();
        void run("profile", async () => {
            await apiCall(`/api/users/${user.id}`, "PUT", { name: name.trim(), email: email.trim() });
            toast.success("Enregistré", name.trim());
            onChanged();
        });
    };

    const resetPassword = (e: FormEvent) => {
        e.preventDefault();
        if (password && password.length < MIN_PASSWORD) {
            toast.error("Erreur", `Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`);
            return;
        }
        const secret = password || generatePassword();
        void run("password", async () => {
            await apiCall(`/api/users/${user.id}`, "PUT", { password: secret });
            setPassword("");
            setReset({ email: user.email, password: secret });
        });
    };

    return (
        <div className="mt-3 space-y-4 rounded-xl border border-line-subtle bg-surface-2 p-3">
            <form onSubmit={saveProfile} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Nom complet">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />}</Field>
                    <Field label="E-mail de connexion">{(id) => <input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} />}</Field>
                </div>
                {dirty && (
                    <button type="submit" disabled={busy !== null} className={PRIMARY_BUTTON}>{spinner("profile")}Enregistrer</button>
                )}
            </form>

            <form onSubmit={resetPassword} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <Field label="Nouveau mot de passe" className="flex-1">
                    {(id) => <input id={id} type="password" autoComplete="new-password" placeholder="Auto" value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} />}
                </Field>
                <button type="submit" disabled={busy !== null} className={SECONDARY_BUTTON}>{spinner("password")}Réinitialiser</button>
            </form>
            {reset && <CredentialsNotice title="Mot de passe changé. Il ne sera plus affiché." credentials={reset} onClose={() => setReset(null)} />}

            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    disabled={busy !== null || (isCommercial && !commercialId)}
                    onClick={() => void run("test", async () => {
                        const sent = await apiCall<{ to?: string }>(`/api/clients/${clientId}/rdv-email-test`, "POST",
                            isCommercial ? { recipientType: "COMMERCIAL", interlocuteurId: commercialId } : { recipientType: "CLIENT_USER", userId: user.id });
                        toast.success("E-mail de test envoyé", sent?.to || label);
                    })}
                    className={SECONDARY_BUTTON}
                >
                    {spinner("test")}Tester l’e-mail de RDV
                </button>
                <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run("status", async () => {
                        await apiCall(`/api/users/${user.id}/status`, "PUT", { isActive: !user.isActive });
                        toast.success(user.isActive ? "Accès désactivé" : "Accès réactivé", label);
                        onChanged();
                    })}
                    className={user.isActive ? DANGER_BUTTON : SECONDARY_BUTTON}
                >
                    {spinner("status")}{user.isActive ? "Désactiver" : "Réactiver"}
                </button>
                {!isCommercial && (
                    <button type="button" disabled={busy !== null} onClick={() => setConfirmDelete(true)} className={DANGER_BUTTON}>Supprimer</button>
                )}
            </div>

            <p className="text-xs text-ink-3">
                Compte créé le {dateTime(user.createdAt, "inconnu")}
                {user.lastSignInIp && `, dernière adresse IP ${user.lastSignInIp}`}
                {user.lastSignInCountry && ` (${user.lastSignInCountry})`}.
                {isCommercial && " Retrait depuis la carte du commercial."}
            </p>

            <ConfirmModal
                isOpen={confirmDelete}
                onClose={() => setConfirmDelete(false)}
                onConfirm={() => void run("delete", async () => {
                    const result = await apiCall<{ message?: string }>(`/api/users/${user.id}`, "DELETE");
                    setConfirmDelete(false);
                    toast.success("Accès retiré", result?.message || label);
                    onChanged();
                })}
                title={`Supprimer l’accès de ${label} ?`}
                message="Plus de connexion au portail."
                confirmText="Supprimer"
                variant="danger"
                isLoading={busy === "delete"}
            />
        </div>
    );
}
