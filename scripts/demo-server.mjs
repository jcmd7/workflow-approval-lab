// One command, two loopback processes, synthetic input, no keys or external services.
import { fixture, propose, request } from "../tests/server/harness.mjs";
const lab = await fixture();
try {
  const p = await propose(lab.api);
  const uncertain = await request(lab.api.url, p.path + "/execute", {
    workspace: "northstar",
    fault: "disconnect-after-commit",
  });
  console.log(
    "Provider committed but dropped its HTTP response:",
    uncertain.body.status,
  );
  await lab.api.stop();
  const restarted = await lab.apiWorker();
  const replay = await request(restarted.url, p.path + "/execute", {
    workspace: "northstar",
  });
  console.log(
    "API restarted; replay returns the existing record:",
    replay.body.status,
  );
  const recovery = await request(restarted.url, p.path + "/reconcile", {
    workspace: "northstar",
  });
  const receipts = (await request(lab.provider.url, "/tickets", null, "GET"))
    .body.receipts;
  if (recovery.body.status !== "succeeded" || receipts.length !== 1)
    throw new Error("Recovery invariant failed.");
  console.log(
    "Discovery recovered:",
    JSON.stringify({
      status: recovery.body.status,
      providerCreates: receipts.length,
      receipt: recovery.body.receiptId,
    }),
  );
} finally {
  await lab.close();
}
