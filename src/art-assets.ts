// Art asset manifest for generated concept images. Authored SVG entries
// are defined in art.tsx; artForSize selects the registered image when present.
//
// Resolution order in artForSize: asset manifest → authored SVG → joke placeholder.
// Tests assert no *published concept* falls through to the placeholder.
import artManifest from "../content/art-manifest.json";

export type ArtSize = "xs" | "sm" | "lg" | "hero";

interface ArtEntry {
  /** Square source image, 512px. */
  file: string;
  /** Dominant background, so the card can match before the image decodes. */
  bg: string;
}

const MANIFEST = artManifest as { concepts: Record<string, ArtEntry> };

export function assetFor(id: string): ArtEntry | undefined {
  return Object.hasOwn(MANIFEST.concepts, id) ? MANIFEST.concepts[id] : undefined;
}

export function hasAsset(id: string): boolean {
  return Boolean(assetFor(id));
}

/** Pixel size per art slot; xs/sm are chips, lg is an answer tile, hero is the teach stage. */
const SIZE_PX: Record<ArtSize, number> = { xs: 28, sm: 40, lg: 72, hero: 168 };

export function artAssetElement(id: string, size: ArtSize): string | null {
  const entry = assetFor(id);
  if (!entry) return null;
  const px = SIZE_PX[size];
  // The 128px variant covers 3× displays for both chip sizes. The teaching
  // and home pair sit above the fold and should load before the lesson list.
  const src = size === "xs" || size === "sm" ? entry.file.replace(/\.webp$/, "@128.webp") : entry.file;
  const loading = size === "hero" ? "eager" : "lazy";
  return `<img class="term-art-img ${size}" src="${src}" width="${px}" height="${px}" alt="" decoding="async" loading="${loading}" />`;
}

export { SIZE_PX };
