import { createFileRoute } from "@tanstack/solid-router";
import { BrandFrame } from "../app/Frames.tsx";
import { BindingsPage } from "../features/bindings/BindingsPage.tsx";
import { PAGE } from "../lib/cache.ts";
import { pageHeadOf } from "../lib/head.ts";

export const Route = createFileRoute("/bindings")({
  staticData: { frame: "brand", still: true },
  headers: () => PAGE,
  head: pageHeadOf({ kind: "bindings" }),
  component: () => (
    <BrandFrame page="bindings">
      <BindingsPage />
    </BrandFrame>
  )
});
