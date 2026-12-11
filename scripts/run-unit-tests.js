import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const testRoots = ["backend/tests/unit", "frontend/tests"];

function collectUnitTests(directory) {
    const files = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const fullPath = join(directory, entry.name);
        if (entry.isDirectory()) {
            files.push(...collectUnitTests(fullPath));
        } else if (entry.isFile() && entry.name.endsWith(".test.js")) {
            files.push(fullPath);
        }
    }
    return files;
}

const files = testRoots.flatMap(testRoot => collectUnitTests(join(root, testRoot))).sort();
const result = spawnSync(
    process.execPath,
    ["--test", "--test-concurrency=1", ...files],
    { stdio: "inherit" }
);

if (result.error) throw result.error;
process.exit(result.status ?? 1);
