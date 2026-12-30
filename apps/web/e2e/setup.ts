import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/* Before the tests, the local database `vite dev` serves gets the newsletter turned on (newsletter-on.sql): it starts
   off until an admin turns it on, and the tests read its page, its link and its answers as readers will then. And a
   collection of the site's own that is private (private-collection.sql), which the data readers see has none of. */
export default function setup() {
  for (const file of ["newsletter-on.sql", "private-collection.sql"])
    execFileSync("node", ["scripts/d1.ts", "file", `e2e/${file}`], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      stdio: "inherit"
    });
}
