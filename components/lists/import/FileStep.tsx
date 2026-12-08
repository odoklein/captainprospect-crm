"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, FileSpreadsheet } from "@/components/icons";
import { Kbd, Spinner } from "@/components/ui";
import { BOARD_CARD } from "@/components/ui/board";
import { cn } from "@/lib/utils";
import { ACCEPT, readPasted, readSource, UnreadableFile, type ImportSource } from "./source";

/** Step 1: one thing to do. Drop, choose or paste; the next step opens by itself. */
export function FileStep({ onSource, destination }: { onSource: (source: ImportSource) => void; destination?: string }) {
    const [over, setOver] = useState(false);
    const [reading, setReading] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const id = useId();

    const read = async (name: string, get: () => Promise<ImportSource> | ImportSource) => {
        setError(null);
        setReading(name);
        // Let « Lecture… » paint before a big file blocks the page.
        await new Promise((r) => setTimeout(r, 30));
        try {
            onSource(await get());
        } catch (e) {
            setError(e instanceof UnreadableFile ? e.message : "Ce fichier n'a pas pu être lu. Enregistrez-le en .xlsx ou en .csv, puis réessayez.");
            if (input.current) input.current.value = "";
        } finally {
            setReading(null);
        }
    };
    const take = (files: FileList | null) => {
        const file = files?.[0];
        if (file) void read(file.name, () => readSource(file));
    };

    const latest = useRef({ read, take });
    useEffect(() => {
        latest.current = { read, take };
    });
    useEffect(() => {
        const onPaste = (e: ClipboardEvent) => {
            if ((e.target as HTMLElement | null)?.closest?.("input:not([type=file]), textarea, [contenteditable=true]")) return;
            if (e.clipboardData?.files.length) return latest.current.take(e.clipboardData.files);
            const text = e.clipboardData?.getData("text/plain") ?? "";
            if (text.trim()) void latest.current.read("le tableau collé", () => readPasted(text));
        };
        // A file let go beside the box must not replace the page.
        const stay = (e: DragEvent) => e.preventDefault();
        window.addEventListener("paste", onPaste);
        window.addEventListener("dragover", stay);
        window.addEventListener("drop", stay);
        return () => {
            window.removeEventListener("paste", onPaste);
            window.removeEventListener("dragover", stay);
            window.removeEventListener("drop", stay);
        };
    }, []);

    return (
        <div className="mx-auto w-full max-w-[640px] px-4 py-8 sm:px-6 sm:py-12">
            <label
                htmlFor={id}
                onDragOver={(e) => {
                    e.preventDefault();
                    setOver(true);
                }}
                onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
                }}
                onDrop={(e) => {
                    e.preventDefault();
                    setOver(false);
                    if (!reading) take(e.dataTransfer.files);
                }}
                className={cn(
                    BOARD_CARD,
                    "block cursor-pointer p-2 transition-[box-shadow] duration-200 hover:shadow-[0_4px_16px_-6px_rgb(0_0_0/0.12)]",
                    "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus has-[:focus-visible]:ring-offset-2",
                    reading && "cursor-progress",
                )}
            >
                <span
                    className={cn(
                        "flex min-h-[248px] flex-col items-center justify-center rounded-[10px] border border-dashed px-6 py-8 text-center transition-colors duration-150",
                        over ? "border-primary bg-primary-soft" : "border-line-strong bg-surface-2",
                    )}
                >
                    <span className="inline-flex size-11 items-center justify-center rounded-xl bg-surface text-ink shadow-[0_1px_2px_0_rgb(0_0_0/0.1)]">
                        {reading ? <Spinner className="size-5" /> : <FileSpreadsheet className="size-5" aria-hidden />}
                    </span>
                    <span className="mt-4 text-[16px] font-semibold tracking-[-0.01em] text-ink">
                        {reading ? `Lecture de ${reading}` : over ? "Lâchez le fichier" : "Déposez votre fichier de prospects"}
                    </span>
                    <span className="mt-1 text-[13px] text-ink-3">Excel ou CSV, tel quel : les colonnes sont reconnues toutes seules.</span>
                    <span aria-hidden className="mt-5 inline-flex h-9 items-center rounded-[10px] bg-primary px-4 text-[13px] font-semibold text-primary-fg">
                        Choisir un fichier
                    </span>
                    <span className="mt-3 hidden items-center gap-1.5 text-[12px] text-ink-3 sm:inline-flex">
                        ou collez un tableau avec <Kbd>Ctrl</Kbd> <Kbd>V</Kbd>
                    </span>
                </span>
                <input
                    ref={input}
                    id={id}
                    type="file"
                    accept={ACCEPT}
                    disabled={Boolean(reading)}
                    onChange={(e) => take(e.target.files)}
                    aria-describedby={error ? `${id}-error` : undefined}
                    className="sr-only"
                />
            </label>

            <div role="alert" id={`${id}-error`}>
                {error && (
                    <p className="mt-3 flex items-start gap-2 rounded-panel bg-danger-soft px-4 py-3 text-[13px] leading-relaxed text-danger-ink">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                        {error}
                    </p>
                )}
            </div>

            <ul className="mt-6 grid gap-x-8 gap-y-2 text-[12.5px] leading-relaxed text-ink-3 sm:grid-cols-2">
                <li>Une ligne par personne ou par société, avec une ligne de titres.</li>
                <li>Seul le nom de la société est indispensable.</li>
                <li>Plusieurs numéros par prospect : ils sont tous gardés.</li>
                <li>{destination ? `Les prospects iront dans ${destination}.` : "Rien n'est enregistré avant votre accord."}</li>
            </ul>
        </div>
    );
}
