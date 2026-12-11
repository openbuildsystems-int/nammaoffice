import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { MailError, sendMailMessage } from "../lib/studio/mail";

test("Resend responses without a delivery ID require review and never report sent", async () => {
  let payload: unknown = {};
  let requests = 0;
  const server = http.createServer((_request, response) => {
    requests++;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(payload));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const env = { CMS_MAIL_MODE: "resend", CMS_MAIL_FROM: "sender@example.test", RESEND_API_KEY: "re_fictional", RESEND_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  try {
    for (const body of [{}, { id: null }, { id: "" }, { id: "   " }, { id: 123 }]) {
      payload = body;
      await assert.rejects(sendMailMessage("proposal-submitted", "reviewer@example.test", { subject: "Fictional proposal", text: "Test", html: "<p>Test</p>" }, { key: "unchanged-event", env }), error => error instanceof MailError && !error.retryable && error.requiresReview);
    }
    assert.equal(requests, 5, "An uncertain acceptance must not trigger another send");
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
