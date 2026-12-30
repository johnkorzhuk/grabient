import { env } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/solid-router";

// The home's collections as markup, for the home a reader goes on down.
export const Route = createFileRoute("/api/groups")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        (await import("../../server/gallery/groups.tsx")).groupsResponse(request, env)
    }
  }
});
