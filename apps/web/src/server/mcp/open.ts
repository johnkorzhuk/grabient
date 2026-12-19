import type { Env } from "@grabient/server/env.ts";
import { clientAddress } from "@grabient/server/limits/address.ts";
import type { LimitCheck, LimitResult } from "@grabient/server/limits/check.ts";
import { type LimitName, limitOf } from "@grabient/server/limits/config.ts";
import type { Payer } from "../search/model.ts";
import { countedBy, per, waitWords } from "./tool.ts";

/* The MCP server's open door: a request that carries no token. It connects, lists the tools and runs the ones marked
   `open`, which read only what any visitor of the site may read or compute from what they are given, so an app works
   the moment it is added. A call to a tool of the account's is answered with the sign-in challenge before it runs,
   which an app answers by signing the person in and calling again (Claude names it lazy authentication). The
   `mcp-open` flag shuts the door, and every request without a token is then challenged as before.

   What the door can cost is what its tool calls can: each counts against its address's minute and day, and against
   ten minutes and a day for the whole site (limits/config.ts mcpOpen), the site's asked before the tool runs, so no
   burst, no stream of new addresses and no new isolate runs past them. A call past an allowance is told so in words and how to
   sign in, where the account's own allowances count; never an error, since an allowance spent is how the door is
   meant to work, and an app counts an error against the server. */

/** Who a request with no token is from. */
export interface OpenCaller {
  /** what its allowances count by: its address, or `local` outside Cloudflare */
  address: string;
  /** an app whose servers carry everyone's calls from a few addresses, by its name: no address of it is a person's */
  network: string | null;
  /** the app as its request names itself, for the usage counts: never trusted */
  app: string;
}

type Range = readonly [base: number, bits: number];
/* an address written as four numbers and nothing else: an IPv6 address that ends in four is another address */
const v4 = (address: string): number | null => {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!parts) return null;
  const bytes = parts.slice(1).map(Number);
  return bytes.some(byte => byte > 255)
    ? null
    : ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
};
const range = (cidr: string): Range => {
  const [address, bits] = cidr.split("/");
  return [v4(address!)!, Number(bits)];
};
const within = (address: number, [base, bits]: Range) =>
  bits === 0 || address >>> (32 - bits) === base >>> (32 - bits);

/* Anthropic's outbound addresses, from which Claude's apps on the web, the desktop and a phone reach an MCP server
   for every one of their people: https://platform.claude.com/docs/en/api/ip-addresses#outbound-ip-addresses (read
   18 Dec 2026: "All Anthropic customers share these outbound addresses"). The page says some calls come from
   addresses it does not list: those, and a range it adds, are counted by their addresses until named here, which is
   only a smaller allowance, and the usage counts name them (`Claude-User elsewhere`), so the drift shows. */
const NETWORKS: readonly { name: string; ranges: readonly Range[] }[] = [
  { name: "claude", ranges: [range("160.79.104.0/21"), range("153.61.208.0/20")] }
];
/** The name Claude's apps reach a server under, which anyone may write: it tells nothing without the address. */
const CLAUDE_AGENT = /^Claude-User\b/i;

/** The app network an address belongs to, or null: an IPv4 address written whole, or the same mapped into IPv6. */
export function networkOf(address: string): string | null {
  const numbered = v4(address.replace(/^::ffff:/i, ""));
  if (numbered === null) return null;
  return NETWORKS.find(network => network.ranges.some(r => within(numbered, r)))?.name ?? null;
}

/* The app as its User-Agent names it: the product before the first slash or space, where it is written as a product
   is, in letters, digits and . _ + - alone. Any other is "An app": the name is anyone's to write, the usage counts
   keep it, and the people and agents who run the site read them, so it is never a sentence. A browser's is a page's
   script, and says nothing of the page. */
const PRODUCT = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
function appOf(agent: string): string {
  if (/^Mozilla\//i.test(agent)) return "A browser app";
  const product = agent.split(/[\s/(]/)[0]?.slice(0, 40) ?? "";
  return PRODUCT.test(product) ? product : "An app";
}

export function openCaller(request: Request): OpenCaller {
  // the network by the address as Cloudflare wrote it, never by what a limit's key makes of it
  const network = networkOf(request.headers.get("CF-Connecting-IP")?.trim() ?? "");
  const agent = (request.headers.get("User-Agent") ?? "").trim();
  const app = appOf(agent);
  return {
    address: clientAddress(request) ?? "local",
    network,
    app: !network && CLAUDE_AGENT.test(agent) ? `${app} elsewhere` : app
  };
}

/** Whether a call with no token comes from Claude's apps, which draw the palette view: from Anthropic's addresses
    under their own name. Claude Code, which draws none, calls from a person's machine under its own. */
export const fromClaudeApp = (caller: OpenCaller, request: Request): boolean =>
  caller.network === "claude" && CLAUDE_AGENT.test(request.headers.get("User-Agent") ?? "");

/** Who a search's model read is charged to with nobody signed in: the address, or the open door's day alone for an
    app network, whose addresses are everyone's. */
export const openPayer = (caller: OpenCaller): Payer => ({
  open: caller.network ? null : caller.address
});

const key = (caller: OpenCaller) => `mcp-open:${caller.address}`;
const SITE = "mcp-open";

/** The site's day of open calls: production's, and a tenth of it for every other deploy. Staging and its Previews
    count against one limiter (apps/web/cloudflare.config.ts), so that tenth is theirs together. */
export const openDay = (env: Pick<Env, "DEPLOYMENT">): LimitName =>
  env.DEPLOYMENT === "production" ? "mcpOpenBudget" : "mcpOpenTrial";

/** A tool call's checks before the tool runs: the address's minute in this isolate, then the site's day and ten
    minutes, asked of their one object together, which takes both or neither: a call the ten minutes refuse spends
    nothing of the day. The day is named first, so a call both refuse is told of the day, the wait that holds, and
    the day's owner is told it ran out: a loop that spends the day ends on a full ten minutes too, the day being a
    whole number of them. */
export const openCallLimits = (caller: OpenCaller, env: Pick<Env, "DEPLOYMENT">): LimitCheck[] => [
  ...(caller.network ? [] : [[key(caller), "mcpOpen"] as const]),
  [SITE, [openDay(env), "mcpOpenBurst"]]
];

/** What a call counts against after its answer, and is refused by once this isolate knows it spent: the address's
    day. Its object, idle between an app's calls, takes up to half a second to ask, and a few calls past one
    address's day are still inside the site's. An app network has no address of its own to count. */
export const openLaterLimits = (caller: OpenCaller): LimitCheck[] =>
  caller.network ? [] : [[key(caller), "mcpOpenDaily"]];

/** Every other request's check (connecting, listing): the address's minute in this isolate. */
export const openListLimits = (caller: OpenCaller): LimitCheck[] =>
  caller.network ? [] : [[key(caller), "mcpOpenList"]];

/** How a person lifts an allowance: the tools' own words, since a model acts on them. */
const SIGN_IN =
  "Signing in to a free Grabient account gives the account an allowance of its own: get_account starts the sign-in.";

/** An allowance of the open door reached, in words a model can act on: whose it is, what it allows, when it starts
    again, and that signing in lifts it. */
export function openLimitWords(result: LimitResult): string {
  const wait = waitWords(Math.max(1, result.reset - Math.floor(Date.now() / 1000)));
  const type: LimitName = result.type ?? "mcpOpen";
  const limit = limitOf(type);
  const allows = `${result.limit.toLocaleString("en-US")} ${countedBy(type)} ${per(limit.window)}`;
  const whose = limit.site
    ? `Grabient's allowance for apps nobody is signed in to, ${allows} for all of them together, is used up`
    : `Without sign-in an address may make ${allows}, and this one has`;
  return `${whose}. It starts again in ${wait}. ${SIGN_IN}`;
}

/** What a call is told while the limiter cannot count it: the door stays shut rather than uncounted. */
export const OPEN_UNCOUNTED = `Grabient cannot count calls made without sign-in just now, so this one was not run. Try again shortly. ${SIGN_IN}`;

/** The sign-in challenge's body, for an app that shows its person what a refusal says: the status and the header
    carry the signal, and these are the words. */
export const SIGN_IN_NEEDED = {
  error: "invalid_token",
  error_description:
    "This tool reads or changes a Grabient account. Sign in to a free Grabient account in your app, then call it again."
};
