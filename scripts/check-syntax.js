import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const sourceRoots = ["backend/src", "backend/scripts", "backend/tests", "frontend/src", "frontend/tests", "prisma", "scripts"];

function javascriptFiles(directory) {
    const files = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const fullPath = join(directory, entry.name);
        if (entry.isDirectory()) files.push(...javascriptFiles(fullPath));
        else if (entry.isFile() && entry.name.endsWith(".js")) files.push(fullPath);
    }
    return files;
}

const files = sourceRoots.flatMap(sourceRoot => javascriptFiles(join(root, sourceRoot)));
for (const file of files) {
    const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
}

process.stdout.write(`Syntax check passed for ${files.length} JavaScript files.\n`);
