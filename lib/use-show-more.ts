import { useCallback, useRef, useState } from "react";

/**
 * Draws a long list by slices: `step` rows, then more each time the element holding `moreRef`
 * comes near the screen. Starts over when `items` changes (new filter, new search).
 */
export function useShowMore<T>(items: T[], step: number) {
    const [state, setState] = useState({ items, count: step });
    if (state.items !== items) setState({ items, count: step });
    const count = state.items === items ? state.count : step;

    const observer = useRef<IntersectionObserver | null>(null);
    const moreRef = useCallback(
        (el: HTMLElement | null) => {
            observer.current?.disconnect();
            if (!el) return;
            observer.current = new IntersectionObserver(
                ([entry]) => {
                    if (entry.isIntersecting) setState((s) => ({ ...s, count: s.count + step }));
                },
                { rootMargin: "800px" },
            );
            observer.current.observe(el);
        },
        // A new observer after each slice: one that stays in view only reports once.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [step, count],
    );

    return { visible: count >= items.length ? items : items.slice(0, count), moreRef };
}
