/** Browser side of lib/actions/live-table: applies an answer to the rows already on screen, newest first. */
export function mergeLiveRows<R extends { id: string; createdAt: string }>(
    current: R[],
    changed: R[],
    removed: string[],
): R[] {
    if (changed.length === 0 && removed.length === 0) return current;
    const byId = new Map(current.map((r) => [r.id, r]));
    removed.forEach((id) => byId.delete(id));
    changed.forEach((r) => byId.set(r.id, r));
    // Same order as the server: createdAt, then id, both descending.
    return [...byId.values()].sort((a, b) =>
        a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1);
}
