import { prisma } from "../database/prisma.js";
import { probeDatabase } from "../database/postgresql/health.js";

export async function pingDatabase() {
    await probeDatabase(prisma);
}
