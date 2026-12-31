import { app } from "./app.js";
import { onlinePaymentsEnabled } from "./config/payment.js";
import { expirePendingPayments } from "./services/payment.service.js";
import { prisma } from "./database/prisma.js";
import { jwtSecret } from "./config/security.js";
import { parseHost, parsePort } from "./config/network.js";
import { closeAllNotificationStreams } from "./services/notification-stream.js";

async function start() {
    jwtSecret();
    await prisma.$connect();

    const port = parsePort();
    const host = parseHost();
    const displayHost = host.includes(":") ? `[${host}]` : host;
    const server = app.listen(port, host, () => {
        console.log(`vCraft API listening on http://${displayHost}:${port}`);
    });

    if (onlinePaymentsEnabled()) {
        const sweep = () => expirePendingPayments().catch(() => console.error("Payment expiry sweep failed."));
        const timer = setInterval(sweep, 30_000);
        timer.unref();
        server.once("close", () => clearInterval(timer));
        sweep();
    }

    server.once("close", () => {
        closeAllNotificationStreams();
        prisma.$disconnect().catch((error) => {
            console.error("Could not disconnect Prisma.", error);
            process.exitCode = 1;
        });
    });

    for (const signal of ["SIGINT", "SIGTERM"]) {
        process.once(signal, () => {
            closeAllNotificationStreams();
            server.close();
        });
    }
}

start().catch((error) => {
    console.error("Failed to start vCraft server.", error);
    prisma.$disconnect().catch(() => {});
    process.exitCode = 1;
});
