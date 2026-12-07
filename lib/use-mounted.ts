import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/**
 * False on the server and during hydration, true right after. The portal pages read the browser
 * (localStorage, the window's size, the clock) while rendering: they are only drawn in it.
 */
export function useMounted(): boolean {
    return useSyncExternalStore(subscribe, () => true, () => false);
}
