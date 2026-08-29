import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

const serverUrl = "http://localhost:3100";

async function waitForServer(server: ChildProcess) {
  const deadline = Date.now() + 120_000;

  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`E2E server exited early with code ${server.exitCode}.`);
    }

    try {
      const response = await fetch(serverUrl);
      if (response.ok) return;
    } catch {
      // The production server is still starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out waiting for ${serverUrl}.`);
}

async function stopServer(server: ChildProcess) {
  if (server.exitCode !== null) return;

  server.kill("SIGTERM");

  await Promise.race([
    new Promise<void>((resolve) => server.once("exit", () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
  ]);

  if (server.exitCode === null) server.kill("SIGKILL");
}

export default async function globalSetup() {
  const server = spawn(process.execPath, [path.resolve("scripts/e2e-server.mjs")], {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
    windowsHide: true,
  });

  await waitForServer(server);

  return async () => stopServer(server);
}
