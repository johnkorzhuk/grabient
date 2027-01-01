import { createFileRoute } from "@tanstack/solid-router";
import { AppPage } from "../app/Frames.tsx";
import { GeneratorPage } from "../features/generator/GeneratorPage.tsx";
import { PAGE } from "../lib/cache.ts";
import { pageHeadOf } from "../lib/head.ts";

export const Route = createFileRoute("/gradient-generator")({
  staticData: { frame: "app" },
  headers: () => PAGE,
  head: pageHeadOf({ kind: "generator" }),
  component: () => (
    <AppPage page="generator">
      <GeneratorPage />
    </AppPage>
  )
});
