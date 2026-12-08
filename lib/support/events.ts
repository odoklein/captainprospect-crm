import { useSyncExternalStore } from "react";

/**
 * The client's support panel (components/support/ClientSupportRoot) has no button
 * of its own: the sidebar, the top bar and the pages open it with this event, and
 * the unread count it keeps is read back from here.
 */
export const OPEN_CLIENT_SUPPORT_EVENT = "cp:open-support";

export function openClientSupport(): void {
    window.dispatchEvent(new Event(OPEN_CLIENT_SUPPORT_EVENT));
}

let unread = 0;
const listeners = new Set<() => void>();

export function setClientSupportUnread(next: number): void {
    if (next === unread) return;
    unread = next;
    listeners.forEach((notify) => notify());
}

export function useClientSupportUnread(): number {
    return useSyncExternalStore(
        (notify) => {
            listeners.add(notify);
            return () => listeners.delete(notify);
        },
        () => unread,
        () => 0,
    );
}
