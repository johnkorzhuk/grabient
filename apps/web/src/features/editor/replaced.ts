import { decodePalette } from "@grabient/engine";
import { STEPS_MIN } from "@grabient/engine/view.ts";

/* The lists this browser holds, once an admin saved a palette over another (save.ts): it comes with that press, and no
   other reader loads it. */

type Held = Record<string, unknown>;
const isHeld = (value: unknown): value is Held => !!value && typeof value === "object";

/** What the browser holds of the site's lists, with the palette `to` where `from` stood: its steps never under its
    keyframes, and gone where the list already holds `to`. A list is an array of palettes by their `kseed` or `seed`,
    wherever it is in an answer. An account's collections are its own, which the server leaves as they are. What
    holds no `from` comes back as it was given. */
export function replaced<T>(data: T, from: string, to: string): T {
  const floor = Math.max(STEPS_MIN, decodePalette(to)?.anchors.length ?? 0);
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      const key = (["kseed", "seed"] as const).find(k =>
        value.some(p => isHeld(p) && p[k] === from)
      );
      if (!key) {
        const next = value.map(walk);
        return next.some((item, i) => item !== value[i]) ? next : value;
      }
      return value.some(p => isHeld(p) && p[key] === to)
        ? value.filter(p => !isHeld(p) || p[key] !== from)
        : value.map(p =>
            isHeld(p) && p[key] === from
              ? {
                  ...p,
                  [key]: to,
                  ...(typeof p.steps === "number" ? { steps: Math.max(p.steps, floor) } : {})
                }
              : p
          );
    }
    if (!isHeld(value) || (isHeld(value.owner) && value.owner.kind === "user")) return value;
    let next: Held | undefined;
    for (const [name, held] of Object.entries(value)) {
      const now = walk(held);
      if (now === held) continue;
      next ??= { ...value };
      next[name] = now;
      /* a collection that already held the new palette holds one fewer */
      if (
        (name === "items" || name === "preview") &&
        typeof value.itemCount === "number" &&
        Array.isArray(held) &&
        Array.isArray(now)
      )
        next.itemCount = Math.max(0, value.itemCount - (held.length - now.length));
    }
    return next ?? value;
  };
  return walk(data) as T;
}
