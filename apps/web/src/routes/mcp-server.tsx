import { localHref } from "@grabient/i18n";
import { createFileRoute } from "@tanstack/solid-router";
import { homeLink, Languages } from "../app/Frames.tsx";
import { footerLinks, navLinks, siteFacts } from "../app/site.ts";
import { isAdmin } from "../features/account/session.ts";
import { McpServerPage } from "../features/connect/McpServer.tsx";
import { PAGE } from "../lib/cache.ts";
import { pageHeadOf } from "../lib/head.ts";
import { siteOrigin } from "../lib/page-meta.ts";

export const Route = createFileRoute("/mcp-server")({
  staticData: { frame: "brand", still: true },
  headers: () => PAGE,
  head: pageHeadOf({ kind: "mcp" }),
  component: McpServer
});

function McpServer() {
  const site = siteFacts();
  return (
    <McpServerPage
      origin={siteOrigin()}
      nav={navLinks("mcp", site().stars, localHref, site().newsletter || isAdmin())}
      all={homeLink()}
      footer={footerLinks("mcp", site().stars, localHref)}
      languages={<Languages />}
    />
  );
}
