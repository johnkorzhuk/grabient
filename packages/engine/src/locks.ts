/* What Random can keep of a keyframe: its lightness, chroma or hue. It stands apart from the edits that keep them
   (edits.ts), since a page's address says them and an address is read before any editing. */

export type Lock = "l" | "c" | "h";
export const LOCKS: readonly Lock[] = ["l", "c", "h"];
