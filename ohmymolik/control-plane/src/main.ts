import { resolve } from "node:path";
import { buildServer, validateCredential } from "./server.js";
import { DraftStore } from "./store.js";

const readOnly = process.env.OMM_DESIGN_PREVIEW === "1";
const port = Number(process.env.PORT ?? "8094");
const host = process.env.HOST ?? "0.0.0.0";
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid PORT.");
const token = process.env.OMM_ADMIN_TOKEN ?? null;
if (!readOnly) validateCredential(token);
const store = await DraftStore.create(
  readOnly
    ? null
    : resolve(process.env.OMM_DATA_DIR ?? ".omm-control-plane", "drafts.json"),
);
const server = await buildServer({ token, readOnly, store });
server.listen(port, host, () => {
  console.log(
    `OMM TypeScript preview listening on port ${port}; ${readOnly ? "PUBLIC READ-ONLY DESIGN PREVIEW" : "authenticated draft workspace"}. No Python or coding adapter is started.`,
  );
});
let closing = false;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    const deadline = setTimeout(() => process.exit(1), 5000);
    deadline.unref();
    server.close(() => {
      void store.flush().then(() => {
        clearTimeout(deadline);
        process.exit(0);
      });
    });
    server.closeIdleConnections();
  });
