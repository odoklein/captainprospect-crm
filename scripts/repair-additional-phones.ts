/**
 * Repair: secondary phone numbers saved as one "a,b,c" string instead of a list.
 *
 * Imports that updated an existing company wrote Company.customData.additionalPhones
 * as a comma-joined string (fixed in app/api/lists/import/route.ts). Every reader
 * expected a list, so those numbers were invisible to the fiche, the queue and
 * inbound-call matching. This rewrites each string as a list of numbers, without
 * repeats and without the record's main number. Contact.additionalPhones gets the
 * same treatment in case anything wrote it the same way.
 *
 *   npx tsx scripts/repair-additional-phones.ts           # dry run, writes nothing
 *   npx tsx scripts/repair-additional-phones.ts --apply   # rewrites the rows
 *
 * Reads DATABASE_URL: check which database you are pointed at before --apply.
 * Re-runs are safe: rows already holding a list are not touched.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readAdditionalPhones, unionPhones } from "@/lib/phones/additional";

const APPLY = process.argv.includes("--apply");

async function main() {
    const companies = await prisma.$queryRaw<{ id: string; phone: string | null; customData: Record<string, unknown> }[]>`
        SELECT id, phone, "customData"
        FROM "Company"
        WHERE jsonb_typeof("customData"->'additionalPhones') = 'string'
    `;
    const contacts = await prisma.$queryRaw<{ id: string; phone: string | null; additionalPhones: string }[]>`
        SELECT id, phone, "additionalPhones"
        FROM "Contact"
        WHERE jsonb_typeof("additionalPhones") = 'string'
    `;

    console.log(`${companies.length} société(s) et ${contacts.length} contact(s) avec des numéros secondaires en texte.`);

    let numbers = 0;
    for (const co of companies) {
        const list = unionPhones([readAdditionalPhones(co.customData.additionalPhones)], [co.phone]);
        numbers += list.length;
        if (APPLY) {
            await prisma.company.update({
                where: { id: co.id },
                data: { customData: { ...co.customData, additionalPhones: list } as Prisma.InputJsonValue },
            });
        }
    }
    for (const c of contacts) {
        const list = unionPhones([readAdditionalPhones(c.additionalPhones)], [c.phone]);
        numbers += list.length;
        if (APPLY) await prisma.contact.update({ where: { id: c.id }, data: { additionalPhones: list } });
    }

    console.log(`${numbers} numéro(s) ${APPLY ? "remis en liste" : "à remettre en liste (relancez avec --apply)"}.`);
}

main()
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
