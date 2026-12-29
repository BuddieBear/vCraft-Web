import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { privateBatchDirectory } from "../src/config/media-storage.js";
import { batchImagePath } from "../../frontend/src/data/batch-media.js";

/** Writes a real evidence file for the lot and returns the URL a production log stores. */
export async function evidenceImage(batchId) {
    const filename = randomUUID() + ".webp";
    await mkdir(privateBatchDirectory(batchId), { recursive: true });
    await writeFile(join(privateBatchDirectory(batchId), filename), "evidence");
    return batchImagePath(batchId, filename);
}

/** A completed standalone lot with its own evidence image: makes that much shelf stock buyable. */
export async function coveredLot(prisma, productId, quantity, data = {}) {
    const id = randomUUID();
    const code = "FX-" + id.slice(0, 13);
    return prisma.productBatch.create({ data: {
        id, productId, batchCode: code, qrCodeUrl: "https://example.test/trace/batch/" + code,
        totalQuantity: quantity, status: "COMPLETED", completedAt: new Date(), productionSteps: [],
        logs: { create: { stage: "CUSTOM", stageTitle: "Hoàn thiện", description: "Fixture", stepOrder: 1, evidenceImageUrls: [await evidenceImage(id)] } },
        ...data,
    } });
}
