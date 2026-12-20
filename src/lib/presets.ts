import { PhotoPreset } from "./types";

export const REAL_ITEM_IMAGES = {
  blankets: "/images/wool-blankets.jpg",
  jackets: "/images/puffer-jackets.jpg",
  sweaters: "/images/wool-sweaters.jpg",
  shawls: "/images/wool-shawls.jpg",
} as const;

export const FALLBACK_IMAGE = "/images/wool-blankets.jpg";

export const REPLACEMENT_ITEMS = [
  {
    key: "wool-shawl",
    label: "Wool Shawl Pack",
    itemCount: 12,
    warmthGrade: "MEDIUM" as const,
    photoUrl: REAL_ITEM_IMAGES.shawls,
  },
  {
    key: "heavy-jacket",
    label: "Heavy Winter Jacket Pack",
    itemCount: 9,
    warmthGrade: "HEAVY_WINTER" as const,
    photoUrl: REAL_ITEM_IMAGES.jackets,
  },
  {
    key: "wool-blankets",
    label: "Heavy Wool Blankets",
    itemCount: 10,
    warmthGrade: "HEAVY_WINTER" as const,
    photoUrl: REAL_ITEM_IMAGES.blankets,
  },
  {
    key: "knit-sweaters",
    label: "Knit Sweater Pack",
    itemCount: 10,
    warmthGrade: "MEDIUM" as const,
    photoUrl: REAL_ITEM_IMAGES.sweaters,
  },
] as const;

export const PHOTO_PRESETS: PhotoPreset[] = [
  {
    id: "preset-jackets-hyd",
    label: "9× Winter Puffer Jackets",
    subtitle: "Banjara Hills Hub • Hyderabad",
    city: "Hyderabad",
    collectionPointId: "cp-hyd-banjara",
    collectionPointName: "Banjara Hills Relief Desk",
    warmthGrade: "HEAVY_WINTER",
    itemCount: 9,
    condition: "Clean, insulated, verified zips",
    itemBreakdown: "6 adult puffer jackets, 3 kids thermal parkas",
    title: "Puffer Jacket Pack",
    svgDataUrl: REAL_ITEM_IMAGES.jackets,
    description: "Insulated adult and child winter jackets ready for Nampally & Charminar shelters.",
  },
  {
    id: "preset-sweaters-hyd",
    label: "10× Knit Wool Sweaters",
    subtitle: "Secunderabad Hub • Hyderabad",
    city: "Hyderabad",
    collectionPointId: "cp-hyd-secunderabad",
    collectionPointName: "Secunderabad Station Hub",
    warmthGrade: "MEDIUM",
    itemCount: 10,
    condition: "Freshly laundered, thick knit",
    itemBreakdown: "10 heavyweight wool crew-neck sweaters",
    title: "Knit Sweater Pack",
    svgDataUrl: REAL_ITEM_IMAGES.sweaters,
    description: "Thick knit sweaters packed for brisk overnight wind chill near Musi riverfront.",
  },
  {
    id: "preset-wool-delhi",
    label: "12× Heavy Wool Blankets",
    subtitle: "Hauz Khas Hub • Delhi",
    city: "Delhi",
    collectionPointId: "cp-del-hauzkhas",
    collectionPointName: "Hauz Khas Community Hub",
    warmthGrade: "HEAVY_WINTER",
    itemCount: 12,
    condition: "Clean, strapped, dry wool",
    itemBreakdown: "8 double-layer wool blankets, 4 fleece throws",
    title: "Heavy Wool Blankets",
    svgDataUrl: REAL_ITEM_IMAGES.blankets,
    description: "Folded heavy-duty wool blankets packed for 6°C Delhi overnight fog.",
  },
  {
    id: "preset-shawls-delhi",
    label: "14× Warm Wool Shawls",
    subtitle: "Kashmere Gate • Delhi",
    city: "Delhi",
    collectionPointId: "cp-del-kashmere",
    collectionPointName: "Kashmere Gate Relief Van",
    warmthGrade: "MEDIUM",
    itemCount: 14,
    condition: "Verified dry & bundled",
    itemBreakdown: "8 handloom wool shawls, 6 thermal wraps",
    title: "Wool Shawl Pack",
    svgDataUrl: REAL_ITEM_IMAGES.shawls,
    description: "Warm wool shawls and wraps for elderly residents at flyover night shelters.",
  },
];
