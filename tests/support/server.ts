import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeGemini } from "./fake-gemini";
import { startFakePortal } from "./fake-portal";

/** Starts the built app against the stand-in services, with a fresh database. */
export async function startApp(port: number) {
  const gemini = await startFakeGemini();
  const portal = await startFakePortal();
  const logs: string[] = [];
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      GEMINI_API_KEY: "test-gemini-key",
      GEMINI_BASE_URL: gemini.url,
      ALUMNX_MCP_URL: portal.url,
      SESSION_SECRET: "test-session-secret",
      DASHBOARD_PASSWORD: "test-dashboard",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      POSTGRES_URL: "",
      PGLITE_DIR: mkdtempSync(join(tmpdir(), "alumnx-")),
      ALLOW_HTTP_COOKIES: "1",
      MESSAGES_PER_10_MIN: "20",
    },
  });
  for (const stream of [app.stdout, app.stderr]) stream.on("data", (d) => logs.push(String(d)));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 80) throw new Error(`The app did not start:\n${logs.join("")}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  return {
    url, gemini, portal, logs,
    stop: async () => {
      app.kill("SIGTERM");
      await gemini.close();
      await portal.close();
    },
  };
}
