/// <reference types="vite/client" />
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import type { Env } from "@grabient/server/env.ts";
import { checkLimits } from "@grabient/server/limits/check.ts";
import { LIMITS } from "@grabient/server/limits/config.ts";
import { expect, it } from "vitest";
import { serveMcp } from "../src/server/mcp/server.ts";
import { ORIGIN, testEnv, watchLimits } from "./helpers.ts";

/* The open door's pace, on the limiter's own object: a file of its own, since it spends the site's ten minutes, which
   every other test of the door in a file would then meet. */

let id = 0;
/** One of Anthropic's addresses, which no address's own allowance holds: the site's are all that count. */
const claude = () => `160.79.${104 + (id % 8)}.${1 + (id % 250)}`;

/** A call of compose_palette with nobody signed in: whether its tool ran, and what it was told if not. */
async function call(env: Env) {
  const ctx = createExecutionContext();
  const response = await serveMcp(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": claude(),
        "MCP-Protocol-Version": "2025-11-25"
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++id,
        method: "tools/call",
        params: {
          name: "compose_palette",
          arguments: { palettes: [{ colors: ["#ff0000", "#0000ff"] }] }
        }
      })
    }),
    env,
    ctx
  );
  await waitOnExecutionContext(ctx);
  const body = (await response.json()) as { result: { content: { text: string }[] } };
  const value = JSON.parse(body.result.content[0]!.text) as { palettes?: unknown[]; note?: string };
  return { ran: !!value.palettes, note: value.note ?? "" };
}

it("lets no burst past the site's ten minutes, however many calls come at once or into however many isolates", async () => {
  const env = testEnv();
  const burst = LIMITS.mcpOpenBurst.requests;
  // the day as it stands, and all but ten of the ten minutes taken
  const before = await checkLimits(watchLimits(env).env, [["mcp-open", "mcpOpenTrial"]]);
  await checkLimits(watchLimits(env).env, [["mcp-open", "mcpOpenBurst", burst - 10]]);

  // two hundred calls at once into one isolate: ten run, and the rest are told when the ten minutes start again
  const one = watchLimits(env).env;
  const wave = await Promise.all(Array.from({ length: 200 }, () => call(one)));
  expect(wave.filter(answer => answer.ran)).toHaveLength(10);
  const refused = wave.filter(answer => !answer.ran);
  expect(refused).toHaveLength(190);
  for (const answer of refused)
    expect(answer.note).toMatch(
      /^Grabient's allowance for apps nobody is signed in to, 500 tool calls in 10 minutes for all of them together, is used up\. It starts again in (\d+ seconds|\d+ minutes)\./
    );
  // the isolate knows: its next call asks nobody
  expect((await call(one)).ran).toBe(false);

  // twenty isolates that have heard nothing run nothing either, each asking once and then knowing
  let ran = 0;
  for (let isolate = 0; isolate < 20; isolate++) {
    const fresh = watchLimits(env);
    for (let calls = 0; calls < 3; calls++) if ((await call(fresh.env)).ran) ran++;
    expect(fresh.asked).toEqual(["mcpOpenTrial", "mcpOpenBurst"]);
  }
  expect(ran).toBe(0);
  // and another wave into one more
  const late = watchLimits(env).env;
  const again = await Promise.all(Array.from({ length: 100 }, () => call(late)));
  expect(again.filter(answer => answer.ran)).toHaveLength(0);

  // a call the ten minutes refused took nothing of the day: the ten that ran did, and this ask
  const after = await checkLimits(watchLimits(env).env, [["mcp-open", "mcpOpenTrial"]]);
  expect(before!.remaining - after!.remaining).toBe(11);
});
