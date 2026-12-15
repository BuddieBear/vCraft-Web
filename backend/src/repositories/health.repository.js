import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";

export async function pingDatabase(adapter = db) {
    await adapter.health.probeDatabase(prisma);
}
