import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { execute } from "./operations.js";

const commandOptions = {
    inventory: ["references", "retention-days"],
    backup: ["references", "retention-days", "backup-dir", "db-backup", "apply", "maintenance"],
    quarantine: ["references", "retention-days", "backup-dir", "db-backup", "quarantine-dir", "apply", "maintenance"],
    restore: ["backup-dir", "quarantine-dir", "apply", "maintenance"],
};
const usage = [
    "node scripts/media/index.js [inventory|backup|quarantine|restore] --upload-dir DIR",
    "inventory                  --references JSON [--retention-days 30]",
    "backup                     --references JSON --backup-dir NEW_DIR --db-backup DUMP",
    "quarantine                 --references JSON --backup-dir DIR --db-backup DUMP --quarantine-dir NEW_DIR",
    "restore                    --backup-dir DIR [--quarantine-dir DIR]",
    "All operations are read-only unless given both --apply and --maintenance.",
    "--upload-dir can also be set as the UPLOAD_DIR environment variable.",
].join("\n");

async function main() {
    const { values, positionals, tokens } = parseArgs({
        allowPositionals: true,
        tokens: true,
        options: {
            help: { type: "boolean", short: "h" },
            "upload-dir": { type: "string" },
            references: { type: "string" },
            "retention-days": { type: "string" },
            "backup-dir": { type: "string" },
            "db-backup": { type: "string" },
            "quarantine-dir": { type: "string" },
            apply: { type: "boolean" },
            maintenance: { type: "boolean" },
        },
    });
    if (values.help) {
        console.log(usage);
        return;
    }
    const [command = "inventory"] = positionals;
    if (!Object.hasOwn(commandOptions, command) || positionals.length > 1) {
        throw new Error("Specify one valid media command. See --help.");
    }
    const seen = new Set();
    for (const token of tokens.filter(item => item.kind === "option")) {
        if (seen.has(token.name)) throw new Error("Option specified more than once: --" + token.name);
        seen.add(token.name);
        if (token.name !== "upload-dir" && !commandOptions[command].includes(token.name)) {
            throw new Error("Unsupported option for " + command + ": --" + token.name);
        }
    }
    const path = key => {
        const value = values[key];
        if (value === undefined) return undefined;
        if (!value.trim()) throw new Error("Empty path for --" + key);
        return resolve(value);
    };
    const root = path("upload-dir") ?? (process.env.UPLOAD_DIR?.trim() && resolve(process.env.UPLOAD_DIR));
    if (!root) throw new Error("Specify --upload-dir or set UPLOAD_DIR.");
    const retention = values["retention-days"] ?? "30";
    const days = Number(retention);
    if (!/^\d+$/.test(retention) || !Number.isSafeInteger(days) || days < 1 || days > 36500) {
        throw new Error("--retention-days must be an integer between 1 and 36500.");
    }
    const result = await execute({
        command, root, days,
        references: path("references"),
        backup: path("backup-dir"),
        dbBackup: path("db-backup"),
        quarantine: path("quarantine-dir"),
        apply: values.apply,
        maintenance: values.maintenance,
    });
    console.log(JSON.stringify(result, null, 2));
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
