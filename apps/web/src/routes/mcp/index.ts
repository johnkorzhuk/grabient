import { env, waitUntil } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/solid-router";

/* The MCP server: an app signed in to an account sends its token, an app nobody is signed in to comes in by the open
   door (server/mcp/open.ts), and a browser that opens the address is shown how an app connects. */
export const Route = createFileRoute("/mcp/")({
  server: {
    handlers: {
      ANY: async ({ request }) => {
        const { serveMcp } = await import("../../server/mcp/server.ts");
        return serveMcp(request, env, { waitUntil });
      }
    }
  }
});
