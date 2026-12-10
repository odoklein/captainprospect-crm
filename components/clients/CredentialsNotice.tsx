"use client";

import { Check, Copy } from "@/components/icons";
import { useToast } from "@/components/ui";
import { SECONDARY_BUTTON } from "@/components/settings/SettingsUI";

export interface Credentials {
    email: string;
    password: string;
}

/** A login that was just created or reset, shown until the manager dismisses it. */
export function CredentialsNotice({ title, credentials, onClose }: { title: string; credentials: Credentials; onClose: () => void }) {
    const toast = useToast();
    return (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[13px] text-ink-2">
            <p className="font-semibold text-ink">{title}</p>
            <p className="mt-1 break-all">Identifiant : {credentials.email}</p>
            <p className="break-all">Mot de passe : <span className="font-mono">{credentials.password}</span></p>
            <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => { void navigator.clipboard.writeText(`${credentials.email}\n${credentials.password}`); toast.success("Copié", credentials.email); }} className={SECONDARY_BUTTON}>
                    <Copy className="h-3.5 w-3.5" aria-hidden /> Copier
                </button>
                <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
                    <Check className="h-3.5 w-3.5" aria-hidden /> C’est noté
                </button>
            </div>
        </div>
    );
}
