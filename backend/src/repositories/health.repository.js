import { prisma } from "../database/prisma.js";

export async function pingDatabase() {
    await prisma.$queryRaw`SELECT 1`;
}
