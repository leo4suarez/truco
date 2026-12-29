// Los materiales de la casa. El número es el que lee `saladillo.wgsl`.

export const KINDS = {
  plaster: 0, brick: 1, stone: 2, wood: 3, leather: 4, cloth: 5, metal: 6, enamel: 7, glaze: 8, iron: 9, horn: 10, plush: 11, wool: 12,
  print: 13, stamp: 14, woven: 15, floor: 16, screen: 17, dark: 18, bottle: 19, hammered: 20, note: 21, spot: 22, glass: 23, facade: 24, leaf: 25, hide: 26,
} as const;
export type Kind = keyof typeof KINDS;
