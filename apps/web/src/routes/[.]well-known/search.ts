import { env, waitUntil } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/solid-router";
import { json } from "../../lib/responses.ts";

/* The search for agents, in Markdown (server/search/agents.ts), which loads with its first request. A QUERY of it
   reaches this route as the GET that asks the same (pipeline.ts). */
export const Route = createFileRoute("/.well-known/search")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { agentSearchResponse } = await import("../../server/search/agents.ts");
        return agentSearchResponse(request, env, { waitUntil });
      },
      ANY: () =>
        json(
          { error: "Method not allowed" },
          { status: 405, headers: { Allow: "GET, HEAD, QUERY" } }
        )
    }
  }
});
