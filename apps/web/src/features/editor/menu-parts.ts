import { lazy } from "solid-js";
import { brought } from "./late.ts";

/* The effects' pictures and fields of the header's Appearance (Corner.tsx): an open editor's alone, which hands them to
   the corner with itself, so no other page carries them; and the menu's as it is opened, never the editor's start. The
   server draws none of them, and each says so by picking its component itself: one named by its export is looked for in
   the server's page wherever it is first drawn as that page is taken up. */
export const MENU_PARTS = {
  GlassArt: lazy(() =>
    brought(() => import("./GlassArt.tsx").then(m => ({ default: m.GlassArt })))
  ),
  BlobArt: lazy(() => brought(() => import("./BlobArt.tsx").then(m => ({ default: m.BlobArt })))),
  FxArt: lazy(() => brought(() => import("./FxArt.tsx").then(m => ({ default: m.FxArt })))),
  BlobFields: lazy(() =>
    brought(() => import("./BlobControls.tsx").then(m => ({ default: m.BlobFields })))
  ),
  EffectFields: lazy(() =>
    brought(() => import("./GlassControls.tsx").then(m => ({ default: m.EffectFields })))
  )
};
