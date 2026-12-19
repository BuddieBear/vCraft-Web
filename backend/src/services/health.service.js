import { pingDatabase } from "../repositories/health.repository.js";

export function checkDatabaseHealth() {
    return pingDatabase();
}
