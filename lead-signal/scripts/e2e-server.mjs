import { createServer } from "node:http";
import next from "next";

const port = 3100;
const hostname = "localhost";
const app = next({
  dev: false,
  dir: process.cwd(),
  hostname,
  port,
});
const handle = app.getRequestHandler();

await app.prepare();

const server = createServer((request, response) => {
  handle(request, response);
});

server.listen(port, hostname, () => {
  console.log(`LeadSignal E2E server ready at http://${hostname}:${port}`);
});

let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2_000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
