function csvCell(value) {
    if (typeof value === "number") return String(value);
    let text = value == null ? "" : String(value);
    if (/^[\t\r\n]/.test(text) || /^\s*[=+\-@]/.test(text)) text = "'" + text;
    if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
    return text;
}

export function csvRow(cells) {
    return cells.map(csvCell).join(",");
}
