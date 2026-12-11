"use client";

// ============================================
// In-context help for the Appeler list.
//
// - A « Bien démarrer » line above the list for a new SDR: three steps that
//   tick themselves when they are actually done (open a prospect, call, log
//   the result). It never blocks anything, can be hidden, and goes away once
//   the three are done. Remembered per person on this browser.
// - The keyboard sheet: « ? » anywhere on the page, or the help button.
//   Single-key shortcuts can be turned off (lib/sdr/shortcuts, WCAG 2.1.4):
//   the sheet says so and where; the guide then names no single key.
// ============================================

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, Keyboard, X } from "@/components/icons";
import { Kbd, Modal } from "@/components/ui";
import { cn } from "@/lib/utils";
import { CALL_APP_GUIDE_URL } from "@/lib/guides";
import { singleKeyShortcutsOn, useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";

type Step = "opened" | "called" | "saved";
type GuideState = Record<Step, boolean> & { hidden: boolean };
const EMPTY: GuideState = { opened: false, called: false, saved: false, hidden: false };

function storageKey(userId: string) {
    return `cp_appeler_guide_${userId}`;
}

function read(userId: string | null | undefined): GuideState {
    if (!userId || typeof window === "undefined") return EMPTY;
    try {
        const raw = localStorage.getItem(storageKey(userId));
        return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<GuideState>) } : EMPTY;
    } catch {
        return EMPTY;
    }
}

/** Progress of the first-run guide; `mark` ticks a step (idempotent). */
export function useAppelerGuide(userId: string | null | undefined) {
    const [state, setState] = useState<GuideState>(() => read(userId));
    const [loadedFor, setLoadedFor] = useState(userId);
    // The session can arrive after the first render: load that person's progress then.
    if (loadedFor !== userId) {
        setLoadedFor(userId);
        setState(read(userId));
    }
    useEffect(() => {
        if (!userId) return;
        try {
            localStorage.setItem(storageKey(userId), JSON.stringify(state));
        } catch {
            /* private mode: the guide simply comes back next time */
        }
    }, [userId, state]);

    const mark = useCallback((step: Step) => setState((s) => (s[step] ? s : { ...s, [step]: true })), []);
    const hide = useCallback(() => setState((s) => ({ ...s, hidden: true })), []);
    const done = state.opened && state.called && state.saved;
    return { state, mark, hide, visible: !!userId && !state.hidden && !done };
}

/** `keys`: the hint with single keys; `plain`: the same without them (single keys off). */
const STEPS: { id: Step; label: string; keys: React.ReactNode; plain: React.ReactNode }[] = [
    {
        id: "opened",
        label: "Ouvrir un prospect",
        keys: <>clic sur une ligne, ou <Kbd>J</Kbd> puis <Kbd>Entrée</Kbd></>,
        plain: <>clic sur une ligne</>,
    },
    { id: "called", label: "L'appeler", keys: <>bouton vert « Appeler » du panneau</>, plain: <>bouton vert « Appeler » du panneau</> },
    {
        id: "saved",
        label: "Noter le résultat",
        keys: <><Kbd>1</Kbd> à <Kbd>6</Kbd> puis <Kbd>Ctrl</Kbd>+<Kbd>Entrée</Kbd></>,
        plain: <>choisir le résultat puis <Kbd>Ctrl</Kbd>+<Kbd>Entrée</Kbd></>,
    },
];

export function AppelerGuide({
    state,
    onHide,
    onShortcuts,
}: {
    state: GuideState;
    onHide: () => void;
    onShortcuts: () => void;
}) {
    const next = STEPS.find((s) => !state[s.id]);
    const keysOn = useSingleKeyShortcuts();
    return (
        <section aria-label="Bien démarrer" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-surface px-4 py-2.5">
            <p className="text-[13px] font-semibold text-ink">Bien démarrer</p>
            <ol className="flex min-w-0 basis-full flex-wrap items-center gap-x-4 gap-y-1.5 sm:basis-0 sm:flex-1">
                {STEPS.map((s, i) => {
                    const done = state[s.id];
                    const current = next?.id === s.id;
                    return (
                        <li key={s.id} className="flex items-center gap-2 text-[13px]">
                            <span
                                aria-hidden
                                className={cn(
                                    "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums transition-colors",
                                    done ? "bg-success text-white" : current ? "bg-primary text-primary-fg" : "bg-surface-3 text-ink-3",
                                )}
                            >
                                {done ? <Check className="size-3" /> : i + 1}
                            </span>
                            <span className={cn(done ? "text-ink-3 line-through decoration-line-strong" : current ? "font-medium text-ink" : "text-ink-3")}>
                                {s.label}
                                <span className="sr-only">{done ? " (fait)" : ""}</span>
                            </span>
                            {current && <span className="hidden text-ink-3 xl:inline">{keysOn ? s.keys : s.plain}</span>}
                        </li>
                    );
                })}
            </ol>
            <div className="ml-auto flex items-center gap-1">
                <button
                    type="button"
                    onClick={onShortcuts}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium text-ink-3 hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <Keyboard className="size-3.5" aria-hidden /> Raccourcis {keysOn && <Kbd>?</Kbd>}
                </button>
                <button
                    type="button"
                    onClick={onHide}
                    aria-label="Masquer le guide"
                    title="Masquer le guide"
                    className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <X className="size-3.5" aria-hidden />
                </button>
            </div>
        </section>
    );
}

/** `single`: a key without Ctrl or Alt, off when the SDR turns single keys off. */
type ShortcutRow = { keys: React.ReactNode; label: string; single: boolean };

const GROUPS: { title: string; rows: ShortcutRow[] }[] = [
    {
        title: "Partout",
        rows: [
            { keys: <><Kbd>Alt</Kbd> + <Kbd>1</Kbd> à <Kbd>5</Kbd></>, label: "Aller à Appeler, Agenda, Messages, Historique, Moi", single: false },
            { keys: <><Kbd>Ctrl</Kbd> + <Kbd>K</Kbd></>, label: "Rechercher dans tout le CRM", single: false },
            { keys: <Kbd>?</Kbd>, label: "Ouvrir cette liste de raccourcis", single: true },
        ],
    },
    {
        title: "Dans la file",
        rows: [
            { keys: <Kbd>/</Kbd>, label: "Rechercher (nom, société, numéro, note)", single: true },
            { keys: <><Kbd>J</Kbd> <Kbd>K</Kbd></>, label: "Prospect suivant, précédent", single: true },
            { keys: <><Kbd>↓</Kbd> <Kbd>↑</Kbd></>, label: "Parcourir les lignes de la file", single: false },
            { keys: <Kbd>Entrée</Kbd>, label: "Ouvrir le prochain prospect", single: true },
            { keys: <Kbd>B</Kbd>, label: "Lire le brief de la mission", single: true },
            { keys: <><Kbd>R</Kbd> <Kbd>V</Kbd> <Kbd>S</Kbd></>, label: "Rappels, Mes RDV, Mes stats (sans fiche ouverte)", single: true },
        ],
    },
    {
        title: "Sur la fiche",
        rows: [
            { keys: <Kbd>C</Kbd>, label: "Appeler le numéro affiché", single: true },
            { keys: <><Kbd>1</Kbd> à <Kbd>9</Kbd>, <Kbd>0</Kbd></>, label: "Choisir le résultat (1, « Pas de réponse », passe au suivant)", single: true },
            { keys: <Kbd>M</Kbd>, label: "Mauvais interlocuteur", single: true },
            { keys: <Kbd>O</Kbd>, label: "Orienté vers un autre interlocuteur", single: true },
            { keys: <Kbd>S</Kbd>, label: "Géré par le siège (sans fiche ouverte, S ouvre Mes stats)", single: true },
            { keys: <Kbd>Même touche</Kbd>, label: "Valider le résultat choisi et passer au suivant", single: true },
            { keys: <><Kbd>Ctrl</Kbd> + <Kbd>Entrée</Kbd></>, label: "Enregistrer et passer au suivant, même depuis la note", single: false },
            { keys: <Kbd>E</Kbd>, label: "Écrire un email", single: true },
            { keys: <><Kbd>←</Kbd> <Kbd>→</Kbd></>, label: "Changer d'onglet (Appel, Script, Messages, Fiche)", single: false },
            { keys: <Kbd>Échap</Kbd>, label: "Fermer la fiche", single: false },
        ],
    },
];

export function AppelerShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
    const keysOn = useSingleKeyShortcuts();
    return (
        <Modal isOpen={open} onClose={onClose} title="Raccourcis clavier" description="Ils ne s'appliquent pas pendant la saisie d'un texte." size="md">
            <div className="space-y-5">
                <p className={cn("rounded-panel px-3 py-2.5 text-[13px] text-pretty", keysOn ? "bg-surface-2 text-ink-2" : "bg-warning-soft text-warning-ink")}>
                    {keysOn
                        ? "Les raccourcis à une touche (lettres, chiffres, / et ?) peuvent se déclencher par erreur, par exemple avec la dictée vocale. "
                        : "Les raccourcis à une touche sont désactivés : seuls ceux avec Ctrl ou Alt fonctionnent. "}
                    <Link
                        href="/sdr/settings?section=raccourcis"
                        onClick={onClose}
                        className="rounded-sm font-medium underline underline-offset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        {keysOn ? "Les désactiver dans Paramètres" : "Les réactiver dans Paramètres"}
                    </Link>
                </p>
                {GROUPS.map((g) => (
                    <section key={g.title}>
                        <h3 className="mb-1 text-[12px] font-semibold text-ink-3">{g.title}</h3>
                        <dl className="divide-y divide-line-subtle">
                            {g.rows.map((row, i) => {
                                const off = row.single && !keysOn;
                                return (
                                    <div key={i} className="flex items-center justify-between gap-4 py-2 text-[13px]">
                                        <dt className={off ? "text-ink-3" : "text-ink-2"}>
                                            {row.label}
                                            {off && <span className="ms-1.5 text-[12px] text-ink-3">(désactivé)</span>}
                                        </dt>
                                        <dd className={cn("flex shrink-0 items-center gap-1 text-ink-3", off && "opacity-50")}>{row.keys}</dd>
                                    </div>
                                );
                            })}
                        </dl>
                    </section>
                ))}
                <p className="text-[12px] text-ink-3">
                    « Appeler » ouvre la mauvaise application ?{" "}
                    <a
                        href={CALL_APP_GUIDE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-sm font-medium text-ink-2 underline underline-offset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        Guide Windows et Mac (PDF)
                    </a>
                </p>
            </div>
        </Modal>
    );
}

/** « ? » opens the sheet (outside text fields and other dialogs). */
export function useQuestionMarkKey(onOpen: () => void, enabled = true) {
    useEffect(() => {
        if (!enabled) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey) return;
            // « ? » is a single key: off with the others (the « Plus d'actions » menu still opens the sheet).
            if (!singleKeyShortcutsOn()) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            if (document.querySelector('[aria-modal="true"]')) return;
            e.preventDefault();
            onOpen();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onOpen, enabled]);
}
