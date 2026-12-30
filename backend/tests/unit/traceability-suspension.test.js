import assert from "node:assert/strict";
import test from "node:test";
import {
    editableBatchOwner,
    editableStandaloneOwner,
    findUploadBatch,
} from "../../src/repositories/traceability.repository.js";

test("editableStandaloneOwner blocks suspended workshops while keeping approved/active checks", () => {
    const filter = editableStandaloneOwner("u-artisan-1");
    assert.deepEqual(filter, {
        product: {
            artisan: {
                userId: "u-artisan-1",
                verificationStatus: "APPROVED",
                isSuspended: false,
                user: { isActive: true, role: "ARTISAN" },
            },
        },
    });
});

test("editableBatchOwner requires isSuspended: false only for standalone lots", () => {
    const filter = editableBatchOwner("u-artisan-1");
    assert.ok(Array.isArray(filter.OR));
    assert.equal(filter.OR.length, 2);

    const [standalone, assignment] = filter.OR;
    assert.equal(standalone.orderAssignmentId, null);
    assert.equal(standalone.product.artisan.isSuspended, false);

    assert.deepEqual(assignment.orderAssignmentId, { not: null });
    assert.equal(Object.hasOwn(assignment.product.artisan, "isSuspended"), false);
    assert.equal(assignment.product.artisan.verificationStatus, "APPROVED");
});

test("findUploadBatch executes nested OR filter cleanly against Prisma", async () => {
    if (!process.env.DATABASE_URL) return;
    const result = await findUploadBatch(
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000002",
    );
    assert.equal(result, null);
});
