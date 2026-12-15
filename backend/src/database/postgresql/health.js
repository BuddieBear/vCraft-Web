export function probeDatabase(client) {
    return client.$queryRaw`SELECT 1`;
}
