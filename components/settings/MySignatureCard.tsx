"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Briefcase, Mail, PenLine, RotateCw } from "@/components/icons";
import { useToast } from "@/components/ui";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/components/ui/recipes";
import { Shimmer } from "@/components/accueil/AccueilUI";
import { SignatureEditor, SignaturePreview } from "@/components/email/signature/SignatureBits";
import { renderSignature, senderVariables } from "@/lib/email/signature-render";
import { Field, FormStatus, INPUT, SaveBar, SettingsCard } from "./SettingsUI";

// ============================================
// « Ma signature »: the SDR's job title and personal email signature, with a
// live preview, and for each mission the signature prospects really get
// (the mission's own, set by the manager, wins over the personal one).
// ============================================

interface MissionSignature {
    id: string;
    name: string;
    clientName: string | null;
    signatureHtml: string | null;
    signatureLabel: string | null;
    usesPersonal: boolean;
    fromName: string | null;
    missingFields: string[];
}

interface SignatureData {
    name: string;
    jobTitle: string;
    emailSignature: string;
    phone: string;
    missions: MissionSignature[];
}

export const MY_SIGNATURE_KEY = ["my-email-signature"] as const;
const STARTER = "{{senderName}}\n{{senderTitle}}\n{{senderPhone}}";

export function MySignatureCard() {
    const { data, isError, error, refetch, isRefetching } = useQuery<SignatureData>({
        queryKey: MY_SIGNATURE_KEY,
        queryFn: async () => {
            const res = await fetch("/api/users/me/email-signature", { cache: "no-store" });
            const json = await res.json().catch(() => null);
            if (!json?.success) throw new Error(json?.error || "Chargement impossible");
            return json.data as SignatureData;
        },
        staleTime: 30_000,
    });
    if (isError && !data) {
        return (
            <SettingsCard icon={PenLine} title="Ma signature">
                <div className="flex items-start gap-3" role="alert">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                    <p className="min-w-0 flex-1 text-[13px] text-ink-2">{(error as Error)?.message || "Votre signature n'a pas pu être chargée."}</p>
                    <button
                        type="button"
                        onClick={() => void refetch()}
                        disabled={isRefetching}
                        className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-50", FOCUS_RING)}
                    >
                        <RotateCw className={cn("size-3.5", isRefetching && "animate-spin")} aria-hidden /> Réessayer
                    </button>
                </div>
            </SettingsCard>
        );
    }
    if (!data) return <Shimmer className="h-[320px] rounded-3xl" />;
    return <MySignatureForm data={data} />;
}

function MySignatureForm({ data }: { data: SignatureData }) {
    const toast = useToast();
    const queryClient = useQueryClient();
    const [jobTitle, setJobTitle] = useState(data.jobTitle);
    const [signature, setSignature] = useState(data.emailSignature);
    const [baseline, setBaseline] = useState({ jobTitle: data.jobTitle, emailSignature: data.emailSignature });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const dirty = jobTitle !== baseline.jobTitle || signature !== baseline.emailSignature;

    // Live preview of the personal signature with this SDR's own fields
    const livePersonal = useMemo(() => {
        if (!signature.trim()) return null;
        const name = data.name;
        return renderSignature(
            signature,
            senderVariables({ name, firstName: name.split(/\s+/)[0] ?? "", title: jobTitle.trim(), phone: data.phone, email: "" }, null),
        ) || null;
    }, [signature, jobTitle, data.name, data.phone]);

    const save = async () => {
        if (!dirty || saving) return;
        setSaving(true);
        setError(null);
        try {
            const res = await fetch("/api/users/me/email-signature", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jobTitle, emailSignature: signature }),
            });
            const json = await res.json().catch(() => null);
            if (!json?.success) throw new Error(json?.error || "Enregistrement impossible");
            setBaseline({ jobTitle, emailSignature: signature });
            await queryClient.invalidateQueries({ queryKey: MY_SIGNATURE_KEY });
            toast.success("Signature enregistrée", "Elle s'applique à vos prochains emails.");
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <SettingsCard icon={PenLine} title="Ma signature" subtitle="Ajoutée sous chaque email que vous envoyez aux prospects">
                <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="space-y-5">
                        <Field label="Poste" icon={Briefcase} hint="Affiché dans la signature : « Chargée d'affaires », « Business Developer »...">
                            {(id) => (
                                <input
                                    id={id}
                                    value={jobTitle}
                                    onChange={(e) => {
                                        setJobTitle(e.target.value);
                                        setError(null);
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            void save();
                                        }
                                    }}
                                    maxLength={120}
                                    placeholder="Business Developer"
                                    className={cn(INPUT, "pl-10")}
                                />
                            )}
                        </Field>
                        <div>
                            <label htmlFor="my-signature" className="mb-1.5 block text-[13px] font-semibold text-ink">
                                Signature personnelle
                            </label>
                            <SignatureEditor
                                id="my-signature"
                                value={signature}
                                onChange={(v) => {
                                    setSignature(v);
                                    setError(null);
                                }}
                                placeholder={STARTER}
                                onSubmit={() => void save()}
                            />
                            <p className="mt-1.5 text-[12px] leading-snug text-ink-3">
                                Utilisée quand la mission n&apos;a pas sa propre signature. Les champs sont remplis à l&apos;envoi. Une ligne dont le champ est vide disparaît.
                                {!signature.trim() && (
                                    <>
                                        {" "}
                                        <button type="button" onClick={() => setSignature(STARTER)} className={cn("rounded font-semibold text-link hover:underline", FOCUS_RING)}>
                                            Partir d&apos;un modèle
                                        </button>
                                    </>
                                )}
                            </p>
                        </div>
                        {signature.trim() && (
                            <div className="rounded-xl bg-surface-2/60 px-3.5 py-3">
                                <p className="mb-1.5 text-[12px] font-medium text-ink-3">Aperçu</p>
                                <SignaturePreview html={livePersonal} empty="Tous les champs sont vides pour l'instant." />
                            </div>
                        )}
                        {!data.phone && (
                            <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[12px] leading-snug text-warning-ink">
                                <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
                                Pas de téléphone sur votre profil : le champ Téléphone restera vide. Ajoutez-le dans Informations personnelles.
                            </p>
                        )}
                        <FormStatus error={error} />
                    </div>

                    <div className="min-w-0">
                        <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                            <Mail className="size-3.5 text-ink-3" aria-hidden /> Ce que voient les prospects
                        </p>
                        {data.missions.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-line px-4 py-5 text-center">
                                <p className="text-[13px] font-medium text-ink-2">Aucune mission active</p>
                                <p className="mt-0.5 text-[12px] text-ink-3">Dès qu&apos;un manager vous affecte, la signature de chaque mission s&apos;affiche ici.</p>
                            </div>
                        ) : (
                            <ul className="space-y-2">
                                {data.missions.map((m) => (
                                    <li key={m.id} className="rounded-xl bg-surface-2/50 px-3.5 py-3 transition-colors duration-150 hover:bg-surface-2">
                                        <div className="mb-2 flex items-baseline justify-between gap-3">
                                            <span className="min-w-0 truncate text-[13px] font-semibold text-ink">
                                                {m.name}
                                                {m.clientName && <span className="font-normal text-ink-3"> pour {m.clientName}</span>}
                                            </span>
                                            {m.signatureLabel && <span className="shrink-0 text-[12px] text-ink-3">{m.signatureLabel}</span>}
                                        </div>
                                        {m.fromName && <p className="mb-1.5 text-[12px] text-ink-3">Expéditeur : {m.fromName}</p>}
                                        {/* A mission that uses the personal signature shows the draft being typed */}
                                        <SignaturePreview
                                            html={m.usesPersonal && dirty ? livePersonal : m.signatureHtml}
                                            empty="Pas de signature : vos emails partent sans."
                                        />
                                        {m.missingFields.length > 0 && !(m.usesPersonal && dirty) && (
                                            <p className="mt-2 text-[12px] font-medium text-warning-ink">Manque : {m.missingFields.join(", ")}</p>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            </SettingsCard>
            <SaveBar
                dirty={dirty}
                saving={saving}
                onSave={() => void save()}
                onReset={() => {
                    setJobTitle(baseline.jobTitle);
                    setSignature(baseline.emailSignature);
                    setError(null);
                }}
            />
        </>
    );
}
