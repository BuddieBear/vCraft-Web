const BIN_PATTERN = /^\d{6}$/;

function readTrimmed(value) {
    return typeof value === "string" ? value.trim() : "";
}

function normalizeAsciiCode(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[đĐ]/g, "D")
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .slice(0, 40);
}

export function bankTransferConfig(settings = process.env) {
    const bankBin = readTrimmed(settings.BANK_TRANSFER_BANK_BIN);
    const bankCode = readTrimmed(settings.BANK_TRANSFER_BANK_CODE) || null;
    const bankName = readTrimmed(settings.BANK_TRANSFER_BANK_NAME) || null;
    const accountNumber = readTrimmed(settings.BANK_TRANSFER_ACCOUNT_NUMBER);
    const accountName = readTrimmed(settings.BANK_TRANSFER_ACCOUNT_NAME);
    const collectionScope = readTrimmed(settings.BANK_TRANSFER_COLLECTION_SCOPE) || "ORDER";

    if (!BIN_PATTERN.test(bankBin) || !accountNumber || !accountName) {
        return null;
    }

    return {
        collectionScope,
        bankBin,
        bankCode,
        bankName,
        accountNumber,
        accountName,
    };
}

export function bankTransferConfigured(settings = process.env) {
    return Boolean(bankTransferConfig(settings));
}

export function buildTransferContent(orderCode) {
    return `VCRAFT ${normalizeAsciiCode(orderCode)}`;
}
