import { afterEach, beforeEach, expect, test, vi } from "vitest";

/* Code that comes late (late.ts): asked for once, then again once the site answers with every script the page names, and
   told lost where it fails even so. Each test loads the module afresh: what is lost is the document's. */

// the browser's Solid: Node resolves the server build, whose signals are told of no write
vi.mock("solid-js", async () => {
  const { createRequire } = await import("node:module");
  const server = createRequire(import.meta.url).resolve("solid-js");
  return import(/* @vite-ignore */ server.replace(/server((?:\.dev)?\.js)$/, "solid$1"));
});
const line = vi.hoisted(() => ({ offline: false }));
vi.mock("../../app/connection.ts", () => ({ offline: () => line.offline }));

/* the addresses the site answers, and what was asked of it */
let answers = new Set<string>();
let asked: string[] = [];
const SHEET = "/assets/Sheet.js";
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  line.offline = false;
  answers = new Set(["/api/build", SHEET]);
  asked = [];
  vi.stubGlobal("document", { querySelectorAll: () => [{ href: SHEET }] });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", async (address: string) => {
    asked.push(address);
    if (!answers.has(address)) throw new TypeError("Failed to fetch");
    return new Response();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const load = async () => {
  const { flush } = await import("solid-js");
  const late = { ...(await import("./late.ts")), ...(await import("./pressed.ts")) };
  const codeLost = () => {
    flush();
    return late.codeLost();
  };
  return { ...late, codeLost };
};
/** Code that fails as often as it is told, then comes. */
const failing = (times: number) => {
  let left = times;
  return vi.fn(async () => {
    if (left-- > 0) throw new TypeError("Failed to fetch dynamically imported module");
    return "code";
  });
};
/* what a promise has come to, once all that needs no time has run */
const settled = async (promise: Promise<unknown>) => {
  let state = "waits";
  promise.then(
    () => {
      state = "came";
    },
    () => {
      state = "failed";
    }
  );
  await vi.advanceTimersByTimeAsync(0);
  return state;
};

test("code that comes is asked for once, and the site for nothing else", async () => {
  const { brought, codeLost } = await load();
  const bring = failing(0);
  expect(await settled(brought(bring))).toBe("came");
  expect(bring).toHaveBeenCalledTimes(1);
  expect([asked, codeLost()]).toEqual([[], false]);
});

test("code that failed once is asked for again when the site answers, its scripts too, and no sooner", async () => {
  const { brought, codeLost } = await load();
  const bring = failing(1);
  answers.delete(SHEET);
  const code = brought(bring);
  expect(await settled(code)).toBe("waits");
  await vi.advanceTimersByTimeAsync(5000);
  expect(bring).toHaveBeenCalledTimes(1);
  answers.add(SHEET);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await settled(code)).toBe("came");
  expect(bring).toHaveBeenCalledTimes(2);
  expect(codeLost()).toBe(false);
});

test("nothing is asked for while the connection is known to be gone", async () => {
  const { brought, codeNear, pressed } = await load();
  line.offline = true;
  expect(codeNear()).toBe(false);
  const bring = failing(0);
  const code = brought(bring);
  await vi.advanceTimersByTimeAsync(9000);
  expect([bring.mock.calls.length, asked]).toEqual([0, []]);
  expect(await settled(pressed(failing(0)))).toBe("failed");
  line.offline = false;
  await vi.advanceTimersByTimeAsync(2000);
  expect(await settled(code)).toBe("came");
  expect(bring).toHaveBeenCalledTimes(1);
  // the worker that keeps the build has it with no connection
  line.offline = true;
  vi.stubGlobal("navigator", { serviceWorker: { controller: {} } });
  expect(codeNear()).toBe(true);
});

test("code that fails again though the site answers is lost to the document, and never fails its place", async () => {
  const { brought, codeLost } = await load();
  const code = brought(failing(9));
  expect(await settled(code)).toBe("waits");
  expect(codeLost()).toBe(true);
});

test("a press is told at once that its code does not come, which is there for the next one", async () => {
  const { pressed, codeLost } = await load();
  const bring = failing(1);
  expect(await settled(pressed(bring))).toBe("failed");
  expect(bring).toHaveBeenCalledTimes(2);
  expect(codeLost()).toBe(false);
});
