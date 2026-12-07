import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClient | undefined;
    prismaDirect: PrismaClient | undefined;
};

/**
 * Connections per process. One dashboard load runs over 10 queries at once, so 5 made
 * requests wait for each other. Behind a transaction pooler (pgbouncer=true) the pooler's own
 * limit is the scarce one: keep 5 there. `connection_limit` in the URL, or PRISMA_CONNECTION_LIMIT, wins.
 */
const CONNECTION_LIMIT = Number(process.env.PRISMA_CONNECTION_LIMIT) || 12;
const POOLED_CONNECTION_LIMIT = Number(process.env.PRISMA_CONNECTION_LIMIT) || 5;
const POOL_TIMEOUT = 20;

function poolUrl(url: string | undefined): string | undefined {
    if (!url) return url;
    const hasParams = url.includes("?");
    const params: string[] = [];
    if (!url.includes("connection_limit=")) params.push(`connection_limit=${url.includes("pgbouncer=true") ? POOLED_CONNECTION_LIMIT : CONNECTION_LIMIT}`);
    if (!url.includes("pool_timeout=")) params.push(`pool_timeout=${POOL_TIMEOUT}`);
    if (params.length === 0) return url;
    return url + (hasParams ? "&" : "?") + params.join("&");
}

export const prisma = globalForPrisma.prisma ?? new PrismaClient({
    datasources: process.env.DATABASE_URL ? { db: { url: poolUrl(process.env.DATABASE_URL) } } : undefined,
});

/** Uses DIRECT_URL (session mode) for operations requiring transactional consistency (e.g. CSV import).
 * Prevents P2003 FK violations when pooler transaction mode (6543) causes read-your-writes issues. */
export const prismaDirect = globalForPrisma.prismaDirect ?? new PrismaClient({
    datasources: process.env.DIRECT_URL
        ? { db: { url: poolUrl(process.env.DIRECT_URL) } }
        : undefined,
});

if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
    globalForPrisma.prismaDirect = prismaDirect;
}

export default prisma;
