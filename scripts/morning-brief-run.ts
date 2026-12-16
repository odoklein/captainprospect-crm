// Writes one morning's « Brief du matin » in-process and waits for it, against DATABASE_URL.
//   npx tsx scripts/morning-brief-run.ts [YYYY-MM-DD]   (default: today; a past day is not announced)
import { prisma } from "@/lib/prisma";
import { startMorningBrief } from "@/lib/manager-pilotage/brief/run";
import { startIntegrationKeys } from "@/lib/integrations/store";

async function main() {
    // The keys saved in Paramètres → Intégrations, as the app and the worker load them at start.
    await startIntegrationKeys();
    const briefDate = process.argv[2] ?? null;
    const started = Date.now();
    const res = await startMorningBrief({ trigger: "manual", briefDate, wait: true });
    console.log(JSON.stringify(res));
    if (!res.started) return;
    const row = await prisma.managerMorningBrief.findUnique({ where: { briefDate: res.briefDate }, select: { status: true, readDay: true, error: true, stats: true } });
    console.log(JSON.stringify({ ...row, seconds: Math.round((Date.now() - started) / 1000) }));
}
main().catch((e) => { console.error("FAILED:", e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
