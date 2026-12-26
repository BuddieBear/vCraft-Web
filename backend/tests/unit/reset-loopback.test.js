import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { passwordResetDelivery } from "../../src/services/password-reset-mail.js";

test("development recovery opens on the configured loopback family", async t => {
    const keys = ["NODE_ENV", "HOST", "PORT", "RESEND_API_KEY", "PASSWORD_RESET_FROM"];
    const previous = keys.map(key => [key, process.env[key]]);
    t.after(() => {
        for (const [key, value] of previous) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });
    for (const key of keys) delete process.env[key];
    let link;
    t.mock.method(console, "info", message => { link = new URL(message.split(" ").at(-1)); });
    for (const host of ["127.0.0.1", "::1"]) {
        const server = createServer((req, res) => res.end(req.url));
        server.listen(0, host);
        await once(server, "listening");
        try {
            process.env.HOST = host === "::1" ? "[::1]" : host;
            process.env.PORT = String(server.address().port);
            await passwordResetDelivery()("", "example");
            assert.equal(link.hostname, process.env.HOST);
            assert.equal(await (await fetch(link)).text(), "/dang-nhap");
        } finally {
            server.close();
        }
    }
});
