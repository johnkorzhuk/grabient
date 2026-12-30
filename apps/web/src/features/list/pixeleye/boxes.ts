/* Where each small layer of the list ad's scene stands (../AdScene.tsx): the box the drawing keeps it in, cut to the
   part, so a layer holds no more pixels than it shows. scripts/split-ad.ts cuts the pictures by the same boxes. */

/** x, y, width and height, in the units of the frame the drawing lays the part out in. */
export type Box = readonly [x: number, y: number, w: number, h: number];

/** The frames of the drawing's own markup: the sky's plane, stretched with the card, and those that keep their shape,
    whose unit is a length of the stylesheet's (AdScene.module.css). */
export type Frame = "plane" | "desk" | "logo" | "press" | "sun";
export const PLANE: Box = [0, 0, 210, 150];

export const PARTS = {
  sun: { frame: "sun", box: [0, 0, 24, 24] },
  cloud1: { frame: "plane", box: [146, 7, 61, 16] },
  cloud2: { frame: "plane", box: [109, 33, 35, 9] },
  cloud3: { frame: "plane", box: [175, 51, 46, 12] },
  birds: { frame: "plane", box: [109, 20, 14, 6] },
  wing1: { frame: "plane", box: [115, 18, 11, 2] },
  wing2: { frame: "plane", box: [105, 23, 11, 2] },
  cursor: { frame: "desk", box: [58, 26, 3, 1] },
  steam1: { frame: "desk", box: [79, 50, 2, 6] },
  steam2: { frame: "desk", box: [80, 50, 3, 6] },
  arrow: { frame: "press", box: [94, 16, 14, 10] },
  eye: { frame: "logo", box: [0, 2, 38, 22] },
  iris: { frame: "logo", box: [11, 5, 16, 16] },
  lids: { frame: "logo", box: [0, 2, 38, 22] },
  shut: { frame: "logo", box: [2, 11, 34, 8] }
} as const satisfies Record<string, { frame: Frame; box: Box }>;
export type Part = keyof typeof PARTS;
