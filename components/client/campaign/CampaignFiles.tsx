"use client";

// « Fichiers partagés »: what the client and the team exchange, in one small card.

import { useRef, useState, type FormEvent } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Link2, Trash2, Upload } from "@/components/icons";
import { Button, ConfirmModal, Drawer, EmptyState, IconButton, Input, Skeleton, useToast } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";

interface SharedFile {
    id: string;
    name: string;
    isLink: boolean;
    externalUrl: string | null;
    formattedSize: string;
    createdAt: string;
    uploadedBy?: { id: string; name: string | null } | null;
}

interface FilesPage {
    files: SharedFile[];
    pagination: { total: number; page: number; hasMore: boolean };
}

const KEY = ["client", "files"];
const PAGE = 8;
/** What /api/files/upload accepts. */
const ACCEPT = "image/*,video/*,audio/*,text/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
    return json.data as T;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Réessayez dans un instant.");
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

export function CampaignFiles() {
    const toast = useToast();
    const queryClient = useQueryClient();
    const input = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [addingLink, setAddingLink] = useState(false);
    const [toDelete, setToDelete] = useState<SharedFile | null>(null);
    const [deleting, setDeleting] = useState(false);

    const query = useInfiniteQuery({
        queryKey: KEY,
        initialPageParam: 1,
        queryFn: ({ pageParam, signal }) => request<FilesPage>(`/api/client/files?page=${pageParam}&limit=${PAGE}`, { signal, cache: "no-store" }),
        getNextPageParam: (last) => (last.pagination.hasMore ? last.pagination.page + 1 : undefined),
        retry: 1,
    });
    const files = query.data?.pages.flatMap((p) => p.files) ?? [];
    const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });

    const upload = async (list: FileList | null) => {
        if (!list?.length) return;
        setUploading(true);
        let sent = 0;
        for (const file of Array.from(list)) {
            const body = new FormData();
            body.append("file", file);
            try {
                await request("/api/files/upload", { method: "POST", body });
                sent++;
            } catch (e) {
                toast.error(`« ${file.name} » n'a pas été envoyé`, errorText(e));
            }
        }
        if (input.current) input.current.value = "";
        setUploading(false);
        if (sent) toast.success(sent > 1 ? `${sent} fichiers partagés` : "Fichier partagé", "Votre équipe peut l'ouvrir.");
        await refresh();
    };

    const remove = async () => {
        if (!toDelete) return;
        setDeleting(true);
        try {
            await request(`/api/client/files/${toDelete.id}`, { method: "DELETE" });
            toast.success(toDelete.isLink ? "Lien supprimé" : "Fichier supprimé");
            setToDelete(null);
            await refresh();
        } catch (e) {
            toast.error("Non supprimé", errorText(e));
        } finally {
            setDeleting(false);
        }
    };

    return (
        <section aria-labelledby="campaign-files" className={cn(BOARD_CARD, "p-5")}>
            <h2 id="campaign-files" className="text-base font-semibold text-ink">Fichiers partagés</h2>
            <p className="mt-0.5 text-[13px] text-ink-3">Présentations, plaquettes, listes : tout ce qui aide l&apos;équipe.</p>

            <div className="mt-3 flex flex-wrap gap-2">
                <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => void upload(e.target.files)} />
                <Button variant="secondary" size="sm" isLoading={uploading} leftIcon={<Upload className="size-4" aria-hidden />} onClick={() => input.current?.click()}>Ajouter un fichier</Button>
                <Button variant="ghost" size="sm" leftIcon={<Link2 className="size-4" aria-hidden />} onClick={() => setAddingLink(true)}>Ajouter un lien</Button>
            </div>

            <div className="mt-3">
                {query.isPending ? (
                    <div aria-busy="true" aria-label="Chargement des fichiers" className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
                ) : query.isError ? (
                    <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">Les fichiers n&apos;ont pas pu être chargés. <Button variant="link" size="sm" onClick={() => void query.refetch()}>Réessayer</Button></div>
                ) : files.length === 0 ? (
                    <EmptyState variant="inline" icon={FileText} title="Aucun fichier partagé" className="py-5" />
                ) : (
                    <ul className="-mx-2">
                        {files.map((f) => (
                            <li key={f.id} className="flex items-center gap-1 rounded-lg transition-colors hover:bg-surface-2">
                                <a
                                    href={f.isLink && f.externalUrl ? f.externalUrl : `/api/files/${f.id}/download`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={cn("flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5", FOCUS_RING)}
                                >
                                    {f.isLink ? <Link2 className="size-4 shrink-0 text-ink-3" aria-hidden /> : <FileText className="size-4 shrink-0 text-ink-3" aria-hidden />}
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm font-medium text-ink">{f.name}</span>
                                        <span className="block truncate text-xs text-ink-3">{[f.formattedSize, day(f.createdAt), f.uploadedBy?.name].filter(Boolean).join(", ")}</span>
                                    </span>
                                </a>
                                <IconButton icon={Trash2} label={`Supprimer ${f.name}`} variant="danger" size="sm" onClick={() => setToDelete(f)} />
                            </li>
                        ))}
                    </ul>
                )}
                {query.hasNextPage && <Button variant="ghost" size="sm" className="mt-1" isLoading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>Voir plus de fichiers</Button>}
            </div>

            {addingLink && <LinkForm onClose={() => setAddingLink(false)} onSaved={() => { setAddingLink(false); void refresh(); }} />}
            <ConfirmModal
                isOpen={!!toDelete}
                onClose={() => setToDelete(null)}
                onConfirm={remove}
                title={toDelete?.isLink ? "Supprimer ce lien ?" : "Supprimer ce fichier ?"}
                message={`« ${toDelete?.name ?? ""} » ne sera plus visible, ni pour vous ni pour l'équipe.`}
                confirmText="Supprimer"
                variant="danger"
                isLoading={deleting}
            />
        </section>
    );
}

function LinkForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
    const toast = useToast();
    const [title, setTitle] = useState("");
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string>();
    const [saving, setSaving] = useState(false);

    const save = async (e: FormEvent) => {
        e.preventDefault();
        const address = /^[a-z][a-z\d+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
        setSaving(true);
        setError(undefined);
        try {
            await request("/api/client/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: title.trim(), url: address }) });
            toast.success("Lien partagé", "Votre équipe peut l'ouvrir.");
            onSaved();
        } catch (err) {
            setError(errorText(err));
            setSaving(false);
        }
    };

    return (
        <Drawer
            isOpen
            onClose={onClose}
            size="md"
            title="Ajouter un lien"
            description="Votre site, une présentation en ligne, un dossier partagé."
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={onClose}>Annuler</Button>
                    <Button type="submit" form="share-link" size="sm" disabled={!url.trim()} isLoading={saving}>Partager le lien</Button>
                </div>
            }
        >
            <form id="share-link" onSubmit={save} className="space-y-4 pb-4 pt-2">
                <Input label="Adresse" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" error={error} required />
                <Input label="Nom (facultatif)" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Présentation de l'offre" />
            </form>
        </Drawer>
    );
}
