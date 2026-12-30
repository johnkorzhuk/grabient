import { createServer } from "node:net";
import { defineConfig, devices } from "@playwright/test";

/* Smoke tests in Chromium against `vite dev`, which runs the Worker in workerd. The tests tagged @served meet what only
   a build has, the service worker above all: the build served as a deploy serves it. Each server takes a free port from
   20000 to 29999; the workers Playwright starts read the same ones from the environment. */
async function freePort(): Promise<number> {
  for (;;) {
    const port = 20000 + Math.floor(Math.random() * 10000);
    const free = await new Promise<boolean>(resolve => {
      const probe = createServer()
        .once("error", () => resolve(false))
        .listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    if (free) return port;
  }
}

process.env.E2E_PORT ??= String(await freePort());
process.env.E2E_SERVED_PORT ??= String(await freePort());
const origin = `http://localhost:${process.env.E2E_PORT}`;
const served = `http://localhost:${process.env.E2E_SERVED_PORT}`;
/* a clone with no .dev.vars binds the sign-in secret from here, so the session read every page makes answers, and the
   reviewers' address, without which their sign-in page is not found */
const env = {
  BETTER_AUTH_SECRET: "the smoke tests' own secret, not a deploy's",
  REVIEWER_EMAIL: "reviewer@grabient.test"
};
/* the workers sign a test account's session with it where there is no .dev.vars (journeys.spec.ts) */
process.env.E2E_AUTH_SECRET ??= env.BETTER_AUTH_SECRET;
/* E2E_SERVED=off leaves the served build and its project out, and with them every @served test: a run of specs that
   have none (the vector, embed, video and examples specs a new effect is checked by) then waits on no build, and
   starts where `vite preview` cannot, as on a machine without the Cloudflare token the video container's image is
   pulled with (CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID: preview stops asking for them since 7f486b89). */
const servedToo = process.env.E2E_SERVED !== "off";

export default defineConfig({
  testDir: ".",
  globalSetup: "./setup.ts",
  fullyParallel: true,
  forbidOnly: true,
  reporter: "list",
  use: {
    baseURL: origin,
    /* a page reports its errors only from a browser no program drives (app/error-report.ts): this Chromium says none
       does, so a report still fails the test that watches for one */
    launchOptions: { args: ["--disable-blink-features=AutomationControlled"] }
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      grepInvert: /@served|@iphone/
    },
    {
      // the tests tagged @firefox, which hold each kind of page to an engine that reads some markup otherwise
      name: "firefox",
      use: { ...devices["Desktop Firefox"], launchOptions: {} },
      grep: /@firefox/
    },
    {
      // the tests tagged @iphone: a finger in the engine of every browser on an iPhone, which takes taps its own way
      name: "iphone",
      use: { ...devices["iPhone 15"], launchOptions: {} },
      grep: /@iphone/
    },
    ...(servedToo
      ? [
          {
            name: "served",
            use: { ...devices["Desktop Chrome"], baseURL: served },
            grep: /@served/
          }
        ]
      : [])
  ],
  webServer: [
    {
      command: `pnpm exec vite dev --port ${process.env.E2E_PORT}`,
      cwd: "..",
      url: `${origin}/api/build`,
      timeout: 90_000,
      env
    },
    ...(servedToo
      ? [
          {
            command: `pnpm exec vite build --mode staging && pnpm exec vite preview --mode staging --port ${process.env.E2E_SERVED_PORT}`,
            cwd: "..",
            url: `${served}/api/build`,
            timeout: 180_000,
            env
          }
        ]
      : [])
  ]
});
