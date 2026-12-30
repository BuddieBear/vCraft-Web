import QRCode from "qrcode";
import { bankTransferConfig, buildTransferContent } from "../config/bank-transfer.js";

const BIN_PATTERN = /^\d{6}$/;
const NAPAS_GUID = "A000000727";
const SERVICE_CODE_ACCOUNT = "QRIBFTTA";

function tlv(id, value) {
    const str = String(value);
    return `${id}${String(str.length).padStart(2, "0")}${str}`;
}

function sanitizeDescription(description) {
    return String(description ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[đĐ]/g, "D")
        .replace(/[^A-Za-z0-9 \-]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 50);
}

function formatAmount(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return null;
    if (Number.isInteger(value)) return String(value);
    return value.toFixed(2).replace(/\.?0+$/, "");
}

export function crc16Ccitt(text) {
    let crc = 0xffff;
    const bytes = Buffer.from(String(text), "utf8");
    for (const byte of bytes) {
        crc ^= byte << 8;
        for (let bit = 0; bit < 8; bit += 1) {
            if ((crc & 0x8000) !== 0) {
                crc = ((crc << 1) ^ 0x1021) & 0xffff;
            } else {
                crc = (crc << 1) & 0xffff;
            }
        }
    }
    return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function buildVietQrPayload({ bankBin, accountNumber, amount, description }) {
    const bin = String(bankBin ?? "").trim();
    const account = String(accountNumber ?? "").trim();
    if (!BIN_PATTERN.test(bin)) {
        throw new Error("VietQR bankBin must be a 6-digit NAPAS BIN.");
    }
    if (!account) {
        throw new Error("VietQR accountNumber is required.");
    }

    const formattedAmount = formatAmount(amount);
    const beneficiary = tlv("00", bin) + tlv("01", account);
    const merchantInfo = tlv("00", NAPAS_GUID) + tlv("01", beneficiary) + tlv("02", SERVICE_CODE_ACCOUNT);

    const parts = [
        tlv("00", "01"),
        tlv("01", formattedAmount ? "12" : "11"),
        tlv("38", merchantInfo),
        tlv("53", "704"),
    ];
    if (formattedAmount) {
        parts.push(tlv("54", formattedAmount));
    }
    parts.push(tlv("58", "VN"));

    const cleanDescription = sanitizeDescription(description);
    if (cleanDescription) {
        parts.push(tlv("62", tlv("08", cleanDescription)));
    }

    const withoutCrc = `${parts.join("")}6304`;
    return `${withoutCrc}${crc16Ccitt(withoutCrc)}`;
}

export function renderVietQrDataUrl(payload) {
    return QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 2, width: 240 });
}

export async function buildBankTransferSnapshot({ orderCode, amount }) {
    const config = bankTransferConfig();
    if (!config) return null;

    const transferContent = buildTransferContent(orderCode);
    const originalAmount = Number(amount);
    const qrPayload = buildVietQrPayload({
        bankBin: config.bankBin,
        accountNumber: config.accountNumber,
        amount: originalAmount,
        description: transferContent,
    });
    const qrDataUrl = await renderVietQrDataUrl(qrPayload);

    return {
        collectionScope: config.collectionScope,
        bankBin: config.bankBin,
        bankCode: config.bankCode,
        bankName: config.bankName,
        accountNumber: config.accountNumber,
        accountName: config.accountName,
        transferContent,
        originalAmount,
        qrPayload,
        qrDataUrl,
        capturedAt: new Date().toISOString(),
    };
}

export async function presentBankTransferInstructions(order) {
    if (!order?.paymentInstructions) return null;

    const snapshot = order.paymentInstructions;
    const originalAmount = Number(snapshot.originalAmount ?? 0);
    const payableAmount = Number(order.totalAmount ?? originalAmount);

    let { qrPayload, qrDataUrl } = snapshot;
    // A paid order keeps its transfer record, but no code that would take the money a second time.
    if (payableAmount <= 0 || order.paymentStatus === "PAID") {
        qrPayload = null;
        qrDataUrl = null;
    } else if (payableAmount !== originalAmount) {
        qrPayload = buildVietQrPayload({
            bankBin: snapshot.bankBin,
            accountNumber: snapshot.accountNumber,
            amount: payableAmount,
            description: snapshot.transferContent,
        });
        qrDataUrl = await renderVietQrDataUrl(qrPayload);
    }

    return {
        collectionScope: snapshot.collectionScope,
        bankBin: snapshot.bankBin,
        bankCode: snapshot.bankCode,
        bankName: snapshot.bankName,
        accountNumber: snapshot.accountNumber,
        accountName: snapshot.accountName,
        transferContent: snapshot.transferContent,
        originalAmount,
        payableAmount,
        qrPayload,
        qrDataUrl,
        capturedAt: snapshot.capturedAt,
    };
}
