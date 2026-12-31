import { createFileRoute } from "@tanstack/solid-router";
import { BrandFrame } from "../app/Frames.tsx";
import { ContactPage } from "../features/contact/ContactPage.tsx";
import { PAGE } from "../lib/cache.ts";
import { pageHeadOf } from "../lib/head.ts";

export const Route = createFileRoute("/contact")({
  staticData: { frame: "brand", still: true },
  headers: () => PAGE,
  head: pageHeadOf({ kind: "contact" }),
  component: () => (
    <BrandFrame page="contact">
      <ContactPage />
    </BrandFrame>
  )
});
