import assert from "node:assert/strict";
import test from "node:test";
import { bankTransferConfig, bankTransferConfigured, buildTransferContent } from "../../src/config/bank-transfer.js";
import {
    buildBankTransferSnapshot,
    buildVietQrPayload,
    crc16Ccitt,
    presentBankTransferInstructions,
    renderVietQrDataUrl,
} from "../../src/services/vietqr.service.js";

function parseTlv(input) {
    const map = new Map();
    let index = 0;
    while (index < input.length) {
        const tag = input.slice(index, index + 2);
        const len = Number(input.slice(index + 2, index + 4));
        assert.ok(Number.isInteger(len) && len >= 0, `Invalid TLV length at ${index}`);
        const value = input.slice(index + 4, index + 4 + len);
        assert.equal(value.length, len, `Truncated TLV value for tag ${tag}`);
        map.set(tag, value);
        index += 4 + len;
    }
    return map;
}

function withBankEnv(overrides, fn) {
    const keys = [
        "BANK_TRANSFER_BANK_BIN",
        "BANK_TRANSFER_BANK_CODE",
        "BANK_TRANSFER_BANK_NAME",
        "BANK_TRANSFER_ACCOUNT_NUMBER",
        "BANK_TRANSFER_ACCOUNT_NAME",
        "BANK_TRANSFER_COLLECTION_SCOPE",
    ];
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
        for (const key of keys) delete process.env[key];
        for (const [key, value] of Object.entries(overrides)) {
            if (value !== undefined) process.env[key] = value;
        }
        return fn();
    } finally {
        for (const key of keys) {
            if (saved[key] === undefined) delete process.env[key];
            else process.env[key] = saved[key];
        }
    }
}

test("crc16Ccitt matches the standard CCITT-FALSE check vector", () => {
    assert.equal(crc16Ccitt("123456789"), "29B1");
});

test("bankTransferConfig validates required fields and 6-digit NAPAS BIN", () => {
    assert.equal(bankTransferConfig({}), null);
    assert.equal(bankTransferConfigured({}), false);

    assert.equal(bankTransferConfig({
        BANK_TRANSFER_BANK_BIN: "97041",
        BANK_TRANSFER_ACCOUNT_NUMBER: "0123456789",
        BANK_TRANSFER_ACCOUNT_NAME: "VCRAFT",
    }), null);

    assert.equal(bankTransferConfig({
        BANK_TRANSFER_BANK_BIN: "9704AB",
        BANK_TRANSFER_ACCOUNT_NUMBER: "0123456789",
        BANK_TRANSFER_ACCOUNT_NAME: "VCRAFT",
    }), null);

    assert.equal(bankTransferConfig({
        BANK_TRANSFER_BANK_BIN: "970415",
        BANK_TRANSFER_ACCOUNT_NUMBER: "0123456789",
    }), null);

    const cfg = bankTransferConfig({
        BANK_TRANSFER_BANK_BIN: " 970415 ",
        BANK_TRANSFER_BANK_CODE: " ICB ",
        BANK_TRANSFER_BANK_NAME: " VietinBank ",
        BANK_TRANSFER_ACCOUNT_NUMBER: " 1122334455 ",
        BANK_TRANSFER_ACCOUNT_NAME: " HOP TAC XA NHA XA ",
    });
    assert.deepEqual(cfg, {
        collectionScope: "ORDER",
        bankBin: "970415",
        bankCode: "ICB",
        bankName: "VietinBank",
        accountNumber: "1122334455",
        accountName: "HOP TAC XA NHA XA",
    });
    assert.equal(bankTransferConfigured({
        BANK_TRANSFER_BANK_BIN: "970415",
        BANK_TRANSFER_ACCOUNT_NUMBER: "1122334455",
        BANK_TRANSFER_ACCOUNT_NAME: "HOP TAC XA NHA XA",
    }), true);
});

test("buildTransferContent returns clean uppercase ASCII with VCRAFT prefix", () => {
    assert.equal(buildTransferContent("nx-2026-001"), "VCRAFT NX-2026-001");
    assert.equal(buildTransferContent("Đơn_lụa 01!"), "VCRAFT DONLUA01");
    const longCode = "A".repeat(60);
    assert.equal(buildTransferContent(longCode), `VCRAFT ${"A".repeat(40)}`);
});

test("buildVietQrPayload emits valid EMVCo NAPAS 247 QRIBFTTA TLV and CRC16", () => {
    const dynamicPayload = buildVietQrPayload({
        bankBin: "970436",
        accountNumber: "0011001234567",
        amount: 690000,
        description: "VCRAFT ĐH-2026-01",
    });

    assert.ok(dynamicPayload.endsWith(crc16Ccitt(dynamicPayload.slice(0, -4))));
    const top = parseTlv(dynamicPayload);
    assert.equal(top.get("00"), "01");
    assert.equal(top.get("01"), "12");
    assert.equal(top.get("53"), "704");
    assert.equal(top.get("54"), "690000");
    assert.equal(top.get("58"), "VN");
    assert.equal(top.get("63"), crc16Ccitt(dynamicPayload.slice(0, -4)));

    const merchant = parseTlv(top.get("38"));
    assert.equal(merchant.get("00"), "A000000727");
    assert.equal(merchant.get("02"), "QRIBFTTA");
    const beneficiary = parseTlv(merchant.get("01"));
    assert.equal(beneficiary.get("00"), "970436");
    assert.equal(beneficiary.get("01"), "0011001234567");

    const additional = parseTlv(top.get("62"));
    assert.equal(additional.get("08"), "VCRAFT DH-2026-01");

    const staticPayload = buildVietQrPayload({
        bankBin: "970436",
        accountNumber: "0011001234567",
        amount: 0,
        description: "",
    });
    const staticTop = parseTlv(staticPayload);
    assert.equal(staticTop.get("01"), "11");
    assert.equal(staticTop.has("54"), false);
    assert.equal(staticTop.has("62"), false);

    assert.throws(() => buildVietQrPayload({ bankBin: "123", accountNumber: "12345" }));
    assert.throws(() => buildVietQrPayload({ bankBin: "970436", accountNumber: "   " }));
});

test("renderVietQrDataUrl returns a PNG data URL", async () => {
    const payload = buildVietQrPayload({
        bankBin: "970436",
        accountNumber: "0011001234567",
        amount: 100000,
        description: "VCRAFT TEST-01",
    });
    const dataUrl = await renderVietQrDataUrl(payload);
    assert.match(dataUrl, /^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
});

test("buildBankTransferSnapshot returns null when unconfigured and complete snapshot when configured", async () => {
    const unconfigured = await withBankEnv({}, () => buildBankTransferSnapshot({ orderCode: "NX-1", amount: 500000 }));
    assert.equal(unconfigured, null);

    const snapshot = await withBankEnv({
        BANK_TRANSFER_BANK_BIN: "970436",
        BANK_TRANSFER_BANK_CODE: "VCB",
        BANK_TRANSFER_BANK_NAME: "Vietcombank",
        BANK_TRANSFER_ACCOUNT_NUMBER: "001100999888",
        BANK_TRANSFER_ACCOUNT_NAME: "LANG LUA NHA XA",
    }, () => buildBankTransferSnapshot({ orderCode: "NX-2026-7", amount: 1250000 }));

    assert.equal(snapshot.collectionScope, "ORDER");
    assert.equal(snapshot.bankBin, "970436");
    assert.equal(snapshot.bankCode, "VCB");
    assert.equal(snapshot.bankName, "Vietcombank");
    assert.equal(snapshot.accountNumber, "001100999888");
    assert.equal(snapshot.accountName, "LANG LUA NHA XA");
    assert.equal(snapshot.transferContent, "VCRAFT NX-2026-7");
    assert.equal(snapshot.originalAmount, 1250000);
    assert.match(snapshot.qrDataUrl, /^data:image\/png;base64,/);
    assert.ok(snapshot.qrPayload.endsWith(crc16Ccitt(snapshot.qrPayload.slice(0, -4))));
    assert.ok(!Number.isNaN(Date.parse(snapshot.capturedAt)));
});

test("presentBankTransferInstructions keeps original snapshot bank account and regenerates QR only on amount change", async () => {
    assert.equal(await presentBankTransferInstructions(null), null);
    assert.equal(await presentBankTransferInstructions({ totalAmount: 500000 }), null);

    const snapshot = await withBankEnv({
        BANK_TRANSFER_BANK_BIN: "970436",
        BANK_TRANSFER_BANK_CODE: "VCB",
        BANK_TRANSFER_BANK_NAME: "Vietcombank",
        BANK_TRANSFER_ACCOUNT_NUMBER: "001100111222",
        BANK_TRANSFER_ACCOUNT_NAME: "OLD ACCOUNT",
        BANK_TRANSFER_COLLECTION_SCOPE: "ORDER",
    }, () => buildBankTransferSnapshot({ orderCode: "NX-SNAP-1", amount: 1000000 }));

    await withBankEnv({
        BANK_TRANSFER_BANK_BIN: "970415",
        BANK_TRANSFER_BANK_CODE: "ICB",
        BANK_TRANSFER_BANK_NAME: "VietinBank",
        BANK_TRANSFER_ACCOUNT_NUMBER: "999999999999",
        BANK_TRANSFER_ACCOUNT_NAME: "NEW ACCOUNT",
    }, async () => {
        const unchanged = await presentBankTransferInstructions({
            totalAmount: { valueOf: () => 1000000, toString: () => "1000000" },
            paymentInstructions: snapshot,
        });
        assert.equal(unchanged.accountNumber, "001100111222");
        assert.equal(unchanged.bankBin, "970436");
        assert.equal(unchanged.accountName, "OLD ACCOUNT");
        assert.equal(unchanged.originalAmount, 1000000);
        assert.equal(unchanged.payableAmount, 1000000);
        assert.equal(unchanged.qrPayload, snapshot.qrPayload);
        assert.equal(unchanged.qrDataUrl, snapshot.qrDataUrl);

        const reduced = await presentBankTransferInstructions({
            totalAmount: 650000,
            paymentInstructions: snapshot,
        });
        assert.equal(reduced.accountNumber, "001100111222");
        assert.equal(reduced.bankBin, "970436");
        assert.equal(reduced.bankCode, "VCB");
        assert.equal(reduced.bankName, "Vietcombank");
        assert.equal(reduced.accountName, "OLD ACCOUNT");
        assert.equal(reduced.transferContent, snapshot.transferContent);
        assert.equal(reduced.collectionScope, "ORDER");
        assert.equal(reduced.capturedAt, snapshot.capturedAt);
        assert.equal(reduced.originalAmount, 1000000);
        assert.equal(reduced.payableAmount, 650000);
        assert.notEqual(reduced.qrPayload, snapshot.qrPayload);
        assert.match(reduced.qrDataUrl, /^data:image\/png;base64,/);

        const top = parseTlv(reduced.qrPayload);
        assert.equal(top.get("54"), "650000");
        assert.equal(top.get("63"), crc16Ccitt(reduced.qrPayload.slice(0, -4)));
        const beneficiary = parseTlv(parseTlv(top.get("38")).get("01"));
        assert.equal(beneficiary.get("00"), "970436");
        assert.equal(beneficiary.get("01"), "001100111222");

        const cancelled = await presentBankTransferInstructions({
            totalAmount: 0,
            paymentInstructions: snapshot,
        });
        assert.equal(cancelled.originalAmount, 1000000);
        assert.equal(cancelled.payableAmount, 0);
        assert.equal(cancelled.qrPayload, null);
        assert.equal(cancelled.qrDataUrl, null);

        const paid = await presentBankTransferInstructions({
            totalAmount: 1000000,
            paymentStatus: "PAID",
            paymentInstructions: snapshot,
        });
        assert.equal(paid.qrPayload, null);
        assert.equal(paid.qrDataUrl, null);
    });
});
