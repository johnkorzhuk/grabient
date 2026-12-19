import { insufficientScope, type OAuthResourceContext } from "@cloudflare/workers-oauth-provider";
import { NO_STORE, readBytes } from "@grabient/server/auth/http.ts";
import type { Env } from "@grabient/server/env.ts";
import { flagOff, pausedBy } from "@grabient/server/flags/flags.ts";
import { clientAddress } from "@grabient/server/limits/address.ts";
import {
  checkLimits,
  checkLimitsLater,
  knownLimit,
  type LimitCheck,
  type LimitResult,
  mcpListLimits
} from "@grabient/server/limits/check.ts";
import { countUsage } from "@grabient/server/usage/count.ts";
import { appName, MCP_PATH } from "../oauth/clients.ts";
import {
  type Background,
  discovery,
  type GrantProps,
  libraryContext,
  type McpProps,
  onSiteOrigin,
  RESOURCE_METADATA_PATH,
  resourceServer
} from "../oauth/server.ts";
import { type ArgsRead, readArgs } from "./args.ts";
import { instructions, serverInfo, type Tier } from "./info.ts";
import {
  fromClaudeApp,
  OPEN_UNCOUNTED,
  type OpenCaller,
  openCaller,
  openCallLimits,
  openDay,
  openLaterLimits,
  openLimitWords,
  openListLimits,
  openPayer,
  SIGN_IN_NEEDED
} from "./open.ts";
import {
  BAD_PARAMS,
  eraOf,
  type Failure,
  failure,
  failureBody,
  LEGACY,
  META,
  NO_METHOD,
  NO_RESOURCE,
  readMessage,
  SUPPORTED
} from "./protocol.ts";
import { readSkill, SKILL_RESOURCE, SKILLS_EXTENSION, skillsGet, skillsList } from "./skill.ts";
import {
  answer as answerOf,
  type Grant,
  LIMITER_DOWN,
  limitWords,
  type OpenContext,
  refuse,
  type Tool,
  type ToolContext,
  type ToolResult
} from "./tool.ts";
import { accountTools } from "./tools/account.ts";
import { adminTools } from "./tools/admin.ts";
import {
  drawsView,
  drawsViewOpen,
  KEPT,
  PALETTES_VIEW,
  VIEW_TOOL,
  VIEW_TOOL_META,
  viewExtension,
  viewOn
} from "./view.ts";
import { readView, viewResource } from "./view-page.ts";

/* The MCP server at /mcp. A request that carries an access token is an account's app: the OAuth library answers a
   token it does not know with its 401 challenge, checks the token's audience and expiry, and reads the account's role
   from the database (oauth/server.ts) before anything here runs. A request that carries none comes in by the open
   door (open.ts): it connects, lists the tools and runs the ones that only read or compute, within the door's own
   allowances, and its call to a tool of the account's is answered with the library's challenge before the tool runs,
   which an app answers by signing the person in and calling again. While an admin has the door shut (the mcp-open
   flag), every request without a token is challenged.

   Three tiers. Every connection is shown the account's tools (tools/account.ts), and with nobody signed in runs the
   open ones alone. A connection of an admin account that holds the `admin` scope, which an admin chooses at consent,
   also has the admins' tools (tools/admin.ts), which change the site. What a call is shown and told is its tier's
   alone: no other connection is told the admins' tools exist, and asking for one answers as for any unknown tool. */

/** An account's call carries a few palettes; an admin's a whole collection with its titles, or a batch for the queue. */
const BODY_MAX = 64 * 1024;
const ADMIN_BODY_MAX = 512 * 1024;
/** The tools and the instructions change with a deploy: an app may keep them an hour. */
const LISTED = { ttlMs: 3_600_000, cacheScope: "private" } as const;

/** What a request waited on, for whoever measures the server from outside: the token check (the library's, before
    the handler), the limiter and the tool, in the order each began. */
class Timings {
  readonly started = performance.now();
  readonly #spent = new Map<string, number>();
  add(name: string, ms: number) {
    this.#spent.set(name, (this.#spent.get(name) ?? 0) + ms);
  }
  async time<T>(name: string, work: () => Promise<T>): Promise<T> {
    const from = performance.now();
    try {
      return await work();
    } finally {
      this.add(name, performance.now() - from);
    }
  }
  header(): string {
    return [...this.#spent].map(([name, ms]) => `${name};dur=${ms.toFixed(1)}`).join(", ");
  }
}

/** What the handler is given: what the library verified, and the Worker's own way to finish work after the answer. */
type McpContext = OAuthResourceContext<McpProps> & { worker: Background; timings: Timings };

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
const fail = (error: Failure) => reply(failureBody(error), error.status);

/** A refusal before the library, readable from a browser app as the library's answers are. */
function refused(
  request: Request,
  body: unknown,
  status: number,
  headers: Record<string, string> = {}
) {
  const from = request.headers.get("Origin");
  const cors: Record<string, string> = from
    ? {
        "Access-Control-Allow-Origin": from,
        "Access-Control-Expose-Headers": "Retry-After",
        Vary: "Origin"
      }
    : {};
  return reply(body, status, { ...headers, ...cors });
}

/** A tool as a connection lists it, every hint stated as it holds for this connection's account: Anthropic's
    directory asks each tool for a title and its hints, and an app reads a hint left out at its worst. */
const listed = (tool: Tool, grant: Grant | null, view = false) => ({
  name: tool.name,
  title: tool.title,
  description: tool.description,
  inputSchema: tool.inputSchema,
  annotations: {
    title: tool.title,
    readOnlyHint: tool.hints.readOnly,
    destructiveHint: tool.hints.destructive,
    idempotentHint: tool.hints.idempotent,
    openWorldHint:
      typeof tool.hints.openWorld === "function"
        ? tool.hints.openWorld(grant)
        : tool.hints.openWorld
  },
  ...(view && tool.name === VIEW_TOOL
    ? { _meta: VIEW_TOOL_META }
    : tool.meta
      ? { _meta: tool.meta }
      : {})
});

/** An ordinary account's tools as its connection lists them while the view is on: what the site's server card and
    agent catalog name. */
export const accountToolList = () => accountTools.map(tool => listed(tool, null, true));
/** The ones of them that run with nobody signed in. */
export const openToolNames = () => accountTools.filter(tool => tool.open).map(tool => tool.name);
export { SUPPORTED, serverInfo };

const HANDLER = {
  fetch: (request: Request, env: Env, ctx: OAuthResourceContext<McpProps>) =>
    answer(request, env, ctx as McpContext)
};

/** /mcp and its metadata document. */
export async function serveMcp(request: Request, env: Env, ctx: Background): Promise<Response> {
  const asked = new URL(request.url);
  // a person who opens the address in a browser is shown how an app connects; an app never asks for a page
  if (
    asked.pathname === MCP_PATH &&
    request.method === "GET" &&
    (request.headers.get("Accept") ?? "").includes("text/html")
  ) {
    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, Location: new URL("/mcp-server", asked).toString() }
    });
  }
  // with no sign-in secret nobody can sign in, so no app is told to
  if (!env.BETTER_AUTH_SECRET || !env.OAUTH_KV)
    return refused(request, { error: "Sign-in is unavailable." }, 503);
  request = onSiteOrigin(env, request);
  const url = new URL(request.url);
  const server = resourceServer(url.origin, HANDLER);
  const timings = new Timings();
  const context = libraryContext(ctx, { worker: ctx, timings });
  if (url.pathname === RESOURCE_METADATA_PATH)
    return discovery(await server.fetch(request, env, context));
  if (request.method !== "OPTIONS") {
    if (await flagOff(env, "mcp")) {
      return refused(request, { error: "The MCP server is paused." }, 503, {
        "Retry-After": "300",
        ...pausedBy("mcp")
      });
    }
    // an Origin that is no origin is refused; any real one is allowed, a desktop app's own scheme too, since a token
    // and never a cookie opens the server
    const from = request.headers.get("Origin");
    if (from !== null && !/^[a-z][a-z0-9+.-]*:\/\/[^\s/]+$/i.test(from))
      return refused(request, { error: "Invalid Origin." }, 403);
  }
  /* A token of the library's shape costs a KV read to look up. The lookups that found nothing are counted by address in
     this isolate, and past mcpChallenge in a minute that address's tokens are refused before the read, a good one with
     them: an app's servers carry every account's tokens from a few addresses, so the allowance is a wide one. A request
     with no such token is read nowhere and never counted. */
  const authorization = request.headers.get("Authorization") ?? "";
  /* A request that carries no token comes in by the open door, while an admin leaves it open. The library is asked
     for its challenge alone, of a request with no body: what a call to a tool of the account's is answered with, in
     the library's own status and header and with words for an app that shows its person a refusal's. The door's
     answers say nothing of how long they took: what a tool read is no stranger's to time.

     An address that carries a query (/mcp?signin=1) is no door: every request to it is challenged, as every request
     was before the door opened. An app that can sign a person in only as it is added, and never part-way through,
     is given that address, and signs in on connecting. */
  if (
    !authorization.trim() &&
    url.pathname === MCP_PATH &&
    !url.search &&
    request.method !== "OPTIONS" &&
    !(await flagOff(env, "mcp-open"))
  ) {
    const from = request.headers.get("Origin");
    const challenge = async () => {
      const refusal = await server.fetch(
        new Request(url, { method: "POST", headers: from === null ? {} : { Origin: from } }),
        env,
        context
      );
      const headers = new Headers(refusal.headers);
      headers.set("Content-Type", "application/json");
      return new Response(JSON.stringify(SIGN_IN_NEEDED), { status: refusal.status, headers });
    };
    const caller: Caller = { grant: null, admin: false, open: openCaller(request), challenge };
    return crossOrigin(request, await respond(request, env, caller, ctx, timings));
  }
  const bearer = /^Bearer\s/i.test(authorization);
  const lookup = /^Bearer[\t ]+([^\s,]+)$/i.exec(authorization)?.[1]?.split(":").length === 3;
  const challenge: LimitCheck = [
    `mcp-challenge:${clientAddress(request) ?? "local"}`,
    "mcpChallenge"
  ];
  const stopped = lookup ? knownLimit(env, challenge) : null;
  if (stopped) {
    countUsage(env, "mcp", "challenge", "token", "limited", url.pathname);
    return refused(request, { error: "Too many requests. Try again later." }, 429, {
      "Retry-After": String(Math.max(1, stopped.reset - Math.floor(Date.now() / 1000)))
    });
  }
  const response = await server.fetch(request, env, context);
  if (response.status === 401) {
    countUsage(env, "mcp", "challenge", bearer ? "token" : "none", "refused", url.pathname);
    if (lookup) await checkLimits(env, [challenge]);
  }
  return timed(response, timings);
}

/** An answer with what the request waited on, but for a challenge, which waited on nothing an app could act on. */
function timed(response: Response, timings: Timings): Response {
  const spent = timings.header();
  if (!spent || response.status === 401) return response;
  const out = new Response(response.body, response);
  out.headers.append("Server-Timing", spent);
  return out;
}

/** An answer of the open door as a browser app may read it, as the library's answers are: any origin may ask, since
    nothing but what the request itself carries opens the door, and the challenge and the wait are exposed. What the
    answer already says of itself is kept, the library's own challenge among them. */
function crossOrigin(request: Request, response: Response): Response {
  const from = request.headers.get("Origin");
  if (from === null) return response;
  const out = new Response(response.body, response);
  const unlessSaid = (name: string, value: string) => {
    if (!out.headers.has(name)) out.headers.set(name, value);
  };
  unlessSaid("Access-Control-Allow-Origin", from);
  unlessSaid("Access-Control-Allow-Methods", "*");
  unlessSaid("Access-Control-Allow-Headers", "Authorization, *");
  unlessSaid("Access-Control-Max-Age", "86400");
  unlessSaid("Access-Control-Expose-Headers", "WWW-Authenticate, Retry-After");
  if (!/(^|,)\s*Origin\s*(,|$)/i.test(out.headers.get("Vary") ?? ""))
    out.headers.append("Vary", "Origin");
  return out;
}

/** Who a request is from: an account's app, as the library verified it and as it named itself at consent (by which
    an app known to draw the view is told), or an app nobody is signed in to, with the sign-in challenge its call to a
    tool of the account's is answered with. */
type Caller =
  | {
      grant: Grant;
      admin: boolean;
      app: { clientId: string } & Pick<GrantProps, "kind" | "host">;
      open?: undefined;
    }
  | { grant: null; admin: false; open: OpenCaller; challenge: () => Promise<Response> };

/** A request the library let through. */
async function answer(request: Request, env: Env, ctx: McpContext): Promise<Response> {
  const timings = ctx.timings;
  timings.add("auth", performance.now() - timings.started);
  if (!ctx.auth.scope.includes("account")) return insufficientScope(ctx.auth, ["account"]);
  const grant: Grant = {
    userId: ctx.auth.userId ?? ctx.props.userId,
    role: ctx.props.role,
    scopes: ctx.auth.scope,
    clientId: ctx.auth.clientId ?? "",
    clientName: appName(ctx.props.app)
  };
  // the admin tier is the role and the scope together, the role read with this call
  const admin = grant.role === "admin" && grant.scopes.includes("admin");
  const app = { clientId: grant.clientId, kind: ctx.props.kind, host: ctx.props.host };
  return respond(request, env, { grant, admin, app }, ctx.worker, timings);
}

/** The words an allowance of the open door answers a call with: an answer, never an error. */
const openLimited = (words: string) => answerOf({ limited: true, note: words });

/** A request answered: an account's, or with nobody signed in the open door's. */
async function respond(
  request: Request,
  env: Env,
  who: Caller,
  worker: Background,
  timings: Timings
): Promise<Response> {
  // no stream is offered and no session is kept: only POST
  if (request.method !== "POST")
    return reply({ error: "Send JSON-RPC requests with POST." }, 405, { Allow: "POST, OPTIONS" });
  const { grant, admin } = who;
  const tier: Tier = who.open ? "open" : admin ? "admin" : "account";
  /** the app, for the usage counts: as the consent recorded it, or as a request with no token names itself */
  const app = who.open ? who.open.app : who.grant.clientName;

  const bytes = await readBytes(request, admin ? ADMIN_BODY_MAX : BODY_MAX).catch(() => null);
  const message = readMessage(bytes);
  if (message === "notification") return new Response(null, { status: 202, headers: NO_STORE });
  if ("code" in message) return fail(message);
  const era = eraOf(message, request.headers);
  if ("code" in era) return fail(era);
  const { modern } = era;
  const { id, method, params, meta } = message;
  const origin = new URL(request.url).origin;
  const done = (result: Record<string, unknown>) =>
    reply({
      jsonrpc: "2.0",
      id,
      result: modern
        ? {
            resultType: "complete",
            ...result,
            _meta: {
              ...(result._meta as Record<string, unknown> | undefined),
              [`${META}serverInfo`]: serverInfo(origin)
            }
          }
        : result
    });
  const toolResult = (result: ToolResult) =>
    done({
      content: result.content,
      ...(result._meta ? { _meta: result._meta } : {}),
      ...(result.isError ? { isError: true } : {})
    });

  const calls = method === "tools/call";
  /* the tool a call names. A name that is no string names none: it is never made one, since a value's own toString
     is the caller's to write, and one that throws would answer for the whole server */
  const named = calls && typeof params.name === "string" ? params.name : "";
  if (who.open) {
    /* The open door. A call to a tool of the account's is answered with the sign-in challenge before anything is
       counted or run. Any other call counts against its address's minute and the site's ten minutes and day before
       its tool runs, and against the address's day after the answer, which refuses the next once this isolate knows
       it spent; every other request counts against the address's minute. A call past an allowance, or one the
       limiter cannot count, is answered in words that say how to sign in. */
    const name = named;
    const tool = calls ? accountTools.find(candidate => candidate.name === name) : undefined;
    if (tool && !tool.open) {
      countUsage(env, "mcp", tier, name, "sign-in", MCP_PATH, app);
      return who.challenge();
    }
    const checks = calls ? openCallLimits(who.open, env) : openListLimits(who.open);
    const later = calls ? openLaterLimits(who.open) : [];
    const spent = later.map(check => knownLimit(env, check)).find(known => known !== null);
    const allowed: LimitResult | null =
      spent ?? (await timings.time("limiter", () => checkLimits(env, checks)));
    if (!allowed?.success) {
      if (calls) {
        // the site's day ran out: its owner is told once, by a module no other request loads
        if (allowed?.type === openDay(env)) {
          const ranOut = allowed;
          worker.waitUntil(
            import("../alerts/alerts.ts").then(alerts => alerts.openDaySpent(env, ranOut))
          );
        }
        countUsage(
          env,
          "mcp",
          tier,
          tool?.name ?? NO_TOOL,
          allowed ? "limited" : "uncounted",
          MCP_PATH,
          app
        );
        return toolResult(openLimited(allowed ? openLimitWords(allowed) : OPEN_UNCOUNTED));
      }
      return allowed
        ? reply({ error: openLimitWords(allowed) }, 429, {
            "Retry-After": String(Math.max(1, allowed.reset - Math.floor(Date.now() / 1000)))
          })
        : reply({ error: LIMITER_DOWN }, 503, { "Retry-After": "5" });
    }
    if (later.length) worker.waitUntil(checkLimits(env, later));
  } else {
    /* A tool call counts against the account's minute in this isolate, its day and the site's day. Everything else,
       which apps send every turn, counts against a minute of its own and, past the isolate's first two hundred of a
       day, a day of its own, so listing never spends the tools' allowance. The days are counted without the answer
       waiting on them: their objects, idle between an app's calls, take half a second to ask, and a few calls past a
       day cost nothing. */
    const account = `mcp:${who.grant.userId}`;
    const checks: LimitCheck[] = calls
      ? [
          [account, admin ? ["mcpAdmin", "mcpAdminDaily"] : ["mcpAccount", "mcpAccountDaily"]],
          ["mcp-account", "mcpAccountBudget"]
        ]
      : mcpListLimits(env, account);
    const { result: allowed, later } = await timings.time("limiter", () =>
      checkLimitsLater(env, checks)
    );
    if (later) worker.waitUntil(later);
    /* a production deploy without its limiter: a read goes on, as an app's connecting and listing do, since a refusal
       is an error the app counts against the server and a read changes nothing; a write still waits for it, its
       allowances being what keeps the site's day */
    const goesOn = !allowed && (!calls || readsOnly(params.name, admin));
    if (goesOn) console.warn("mcp: the limiter could not answer; a read went on");
    if (!allowed?.success && !goesOn) {
      // the limit's own words, or that the limiter could not answer: never too many requests when it may not be so
      const words = allowed ? limitWords(allowed) : LIMITER_DOWN;
      if (calls) return toolResult(refuse(words));
      return allowed
        ? reply({ error: words }, 429, {
            "Retry-After": String(Math.max(1, allowed.reset - Math.floor(Date.now() / 1000)))
          })
        : reply({ error: words }, 503, { "Retry-After": "5" });
    }
  }

  const view = await viewOn(env);
  const capabilities = {
    resources: {},
    extensions: { [SKILLS_EXTENSION]: {}, ...viewExtension(view) }
  };
  /* an app connecting with nobody signed in is counted, where an account's is by its consent: what the door is for
     is told by how many came in by it */
  if (who.open && (method === "server/discover" || (method === "initialize" && !modern)))
    countUsage(env, "mcp", tier, "connect", "ok", MCP_PATH, app);
  if (method === "initialize" && !modern) {
    const wanted = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    return done({
      protocolVersion: LEGACY.includes(wanted) ? wanted : LEGACY[0],
      capabilities: { tools: { listChanged: false }, ...capabilities },
      serverInfo: serverInfo(origin),
      instructions: instructions(origin, tier)
    });
  }
  if (method === "ping" && !modern) return done({});
  if (method === "server/discover") {
    return done({
      supportedVersions: SUPPORTED,
      capabilities: { tools: {}, ...capabilities },
      instructions: instructions(origin, tier),
      ...LISTED
    });
  }
  // the list is its tier's: it varies by the token, never by the connection
  if (method === "tools/list") {
    return done({
      tools: [
        ...accountTools.map(tool => listed(tool, grant, view)),
        ...(admin ? adminTools.map(tool => listed(tool, grant)) : [])
      ],
      ...(modern ? LISTED : {})
    });
  }
  if (method === "resources/list") {
    return done({ resources: [viewResource(origin), SKILL_RESOURCE], ...(modern ? KEPT : {}) });
  }
  if (method === "resources/templates/list")
    return done({ resourceTemplates: [], ...(modern ? KEPT : {}) });
  if (method === "resources/read") {
    const read =
      params.uri === PALETTES_VIEW
        ? readView(origin, modern)
        : await readSkill(params.uri, origin, modern);
    if (read) return done(read);
    const uri = typeof params.uri === "string" ? params.uri.slice(0, 200) : null;
    return fail(failure(id, modern ? BAD_PARAMS : NO_RESOURCE, "Resource not found", 200, { uri }));
  }
  if (method === "skills/list") return done(await skillsList(origin, modern));
  if (method === "skills/get") {
    const skill = await skillsGet(params.uri, origin, modern);
    return skill ? done(skill) : fail(failure(id, BAD_PARAMS, "Skill not found"));
  }
  if (calls) {
    const name = named;
    const own = accountTools.find(tool => tool.name === name);
    const tool = own ?? (admin ? adminTools.find(candidate => candidate.name === name) : undefined);
    if (!tool) {
      // counted under one name for every tool there is none of, never under the name sent
      countUsage(env, "mcp", tier, NO_TOOL, "refused", MCP_PATH, app);
      return fail(failure(id, BAD_PARAMS, `Unknown tool: ${name.slice(0, 80)}`));
    }
    const args =
      params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};
    // with nobody signed in only an open tool is run: any other was challenged above, and is again were it not
    if (who.open && !tool.open) return who.challenge();
    // an account's tool is handed its arguments read as its schema says; an admin's reads its own
    const read: ArgsRead = own ? readArgs(tool.inputSchema, args) : { args, notes: [] };
    const c: OpenContext = {
      env,
      ctx: worker,
      request,
      origin,
      grant,
      payer: who.open ? openPayer(who.open) : { app: who.grant.userId },
      admin,
      view:
        view &&
        (who.open
          ? drawsViewOpen(meta, modern, fromClaudeApp(who.open, request))
          : drawsView(meta, modern, who.app))
    };
    if ("error" in read) return toolResult(counted(env, tier, name, app, refuse(read.error)));
    // a palette no seed or address reads is answered as one nothing has, never refused
    if ("unknown" in read) {
      countUsage(env, "mcp", tier, name, "unknown", MCP_PATH, app);
      const unchanged = tool.hints.readOnly ? "" : " Nothing was changed.";
      return toolResult(answerOf({ found: false, note: `${read.unknown} ${FINDING}${unchanged}` }));
    }
    return toolResult(withNotes(await run(tool, read.args, c, tier, timings, app), read.notes));
  }
  return fail(
    failure(id, NO_METHOD, `Method not found: ${method.slice(0, 80)}`, modern ? 404 : 200)
  );
}

/** What the usage counts call a tool a call named that the server has none of. The counts keep a tool's name only
    where it is one of the server's own: the name is the caller's to write, a door with nobody signed in takes it from
    anyone, and the people and agents who run the site read the counts (admin/usage.ts, the day's alert). */
const NO_TOOL = "unknown-tool";

/** How long a failed read waits before it is run again, at least: up to twice this. */
const AGAIN_MS = 250;

/** What a call that named no palette is told it can do instead. */
const FINDING =
  "search_palettes finds palettes by words, colors or a palette's seed, and compose_palette makes one from hex colors.";

/** Whether the tool a call names only reads: what goes on while the limiter cannot answer. */
function readsOnly(name: unknown, admin: boolean): boolean {
  const tool =
    accountTools.find(candidate => candidate.name === name) ??
    (admin ? adminTools.find(candidate => candidate.name === name) : undefined);
  return !!tool?.hints.readOnly;
}

/** A tool's answer with what reading its arguments said of them, in the answer's own `note` where it is an object. */
function withNotes(result: ToolResult, notes: readonly string[]): ToolResult {
  if (!notes.length) return result;
  const said = notes.join(" ");
  const [first, ...rest] = result.content;
  if (first?.type !== "text")
    return { ...result, content: [...result.content, { type: "text", text: said }] };
  let value: unknown = null;
  try {
    value = JSON.parse(first.text);
  } catch {
    // words, not an object
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ...result, content: [{ ...first, text: `${first.text}\n\n${said}` }, ...rest] };
  const own = (value as { note?: unknown }).note;
  const note = typeof own === "string" && own ? `${said} ${own}` : said;
  return { ...result, content: [{ ...first, text: JSON.stringify({ ...value, note }) }, ...rest] };
}

const counted = (env: Env, tier: Tier, name: string, app: string, result: ToolResult) => {
  countUsage(env, "mcp", tier, name, result.isError ? "refused" : "ok", MCP_PATH, app);
  return result;
};

/** A call's context as a tool of the account's takes it. Nobody signed in never reaches one (respond), and were one
    reached so it throws before the tool runs. */
function signedIn(c: OpenContext): ToolContext {
  if (!c.grant) throw new Error("a tool of the account's was reached with nobody signed in");
  return { ...c, grant: c.grant };
}

/** A tool's run, timed and counted. A throw is logged and answered in words that say nothing was changed unless the
    tool said so. */
async function run(
  tool: Tool,
  args: Record<string, unknown>,
  c: OpenContext,
  tier: Tier,
  timings: Timings,
  app: string
) {
  const ran = () => (tool.open ? tool.run(args, c) : tool.run(args, signedIn(c)));
  const once = async () => counted(c.env, tier, tool.name, app, await timings.time("tool", ran));
  try {
    return await once();
  } catch (first) {
    /* a tool that only reads, or whose call again finds it done, is run once more a moment later: the database busy or
       dropped for a moment (D1's "overloaded" and "internal error", which its own reads do not ask again) answers then,
       and the app never sees the blip */
    let error = first;
    if (tool.hints.readOnly || tool.hints.idempotent) {
      await new Promise(resolve => setTimeout(resolve, AGAIN_MS + Math.random() * AGAIN_MS));
      try {
        return await once();
      } catch (again) {
        error = again;
      }
    }
    countUsage(c.env, "mcp", tier, tool.name, "failed", MCP_PATH, app);
    console.error(
      "mcp: a tool failed",
      tool.name,
      error instanceof Error ? `${error.name}: ${error.message}` : error
    );
    return refuse(
      "The tool failed on the server. Nothing was changed by this call unless it says so; try again."
    );
  }
}
