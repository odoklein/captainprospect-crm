"use client";

// The call note's text area. It keeps the text being typed for itself: the pane around it is large,
// and drawing it again at every letter made typing lag. The pane's copy follows at low priority.

import { startTransition, useCallback, useRef, useState, type Ref, type TextareaHTMLAttributes } from "react";

export interface NoteDraft {
    /** The text exactly as typed, to save from: the pane's copy can be a few letters behind. */
    live: { current: string };
    /** Goes up when the text is replaced from outside the field. */
    revision: number;
    onType: (next: string) => void;
}

/** [the pane's copy, replace the text from outside (reset, AI summary), what NoteField needs]. */
export function useNoteDraft(initial = "") {
    const [text, setText] = useState(initial);
    const [revision, setRevision] = useState(0);
    const live = useRef(initial);

    const replace = useCallback((next: string) => {
        live.current = next;
        setText(next);
        setRevision((r) => r + 1);
    }, []);

    const onType = useCallback((next: string) => {
        const wasEmpty = !live.current.trim();
        live.current = next;
        // Empty or not decides whether the action can be saved: that one is never late.
        if (wasEmpty !== !next.trim()) setText(next);
        else startTransition(() => setText(next));
    }, []);

    const draft: NoteDraft = { live, revision, onType };
    return [text, replace, draft] as const;
}

export function NoteField({
    draft,
    ref,
    ...rest
}: { draft: NoteDraft; ref?: Ref<HTMLTextAreaElement> } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">) {
    const [text, setText] = useState(() => draft.live.current);
    const [revision, setRevision] = useState(draft.revision);
    if (revision !== draft.revision) {
        setRevision(draft.revision);
        setText(draft.live.current);
    }
    return (
        <textarea
            {...rest}
            ref={ref}
            value={text}
            onChange={(e) => {
                setText(e.target.value);
                draft.onType(e.target.value);
            }}
            onKeyDown={(e) => {
                rest.onKeyDown?.(e);
                // Échap leaves the note first; only a second Échap closes the pane (the text stays).
                if (e.key === "Escape" && !e.defaultPrevented && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.blur();
                }
            }}
        />
    );
}
