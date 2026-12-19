import type { Env } from "@grabient/server/env.ts";
import { LIMITS } from "@grabient/server/limits/config.ts";
import { REGISTRY_NAME } from "../mcp/info.ts";
import { openDay } from "../mcp/open.ts";
import { accountToolList, openToolNames, SUPPORTED, serverInfo } from "../mcp/server.ts";
import { SKILL_URI } from "../mcp/skill.ts";
import { MCP_PATH } from "../oauth/clients.ts";
import type { Mcp } from "./agents.ts";

/** The MCP server as the agent files describe it, from the server's own list of tools and versions, and the day of
    calls without sign-in this deploy keeps. */
export const mcpFacts = (env: Pick<Env, "DEPLOYMENT">): Mcp => ({
  path: MCP_PATH,
  versions: SUPPORTED,
  skill: SKILL_URI,
  tools: accountToolList(),
  open: openToolNames(),
  openDay: LIMITS[openDay(env)].requests,
  info: serverInfo,
  registryName: REGISTRY_NAME
});
