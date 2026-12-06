import { env } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/solid-router";

/* The slowest press of a page's visit, as the page reports it when it is hidden, counted: always 204. Its reader
   (server/slow-press/slow-press.ts) loads with the first report, so no other request's start carries it. */
export const Route = createFileRoute("/api/slow-press")({
  server: {
    handlers: {
      ANY: async ({ request }) => {
        const { slowPressResponse } = await import("../../server/slow-press/slow-press.ts");
        return slowPressResponse(request, env);
      }
    }
  }
});
