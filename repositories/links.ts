import linksJson from "@/data/links.json";

// "link"  : a plain destination card
// "social": a platform profile; rendered with that platform's icon
// "code"  : a creator/affiliate code, copyable, with an optional destination
export type LinkKind = "link" | "social" | "code";

// How a card is laid out, chosen per item in the editor:
//   "row"      : text only
//   "thumbnail": small round image (or the platform mark) at the left
//   "banner"   : full-width brand image above the text
export type LinkVariant = "row" | "thumbnail" | "banner";

// How a section arranges the cards inside it. Distinct from LinkVariant,
// which is one card's own shape: a section layout is the creator's decision
// about the block, and the image-led ones (everything but "list") override
// the per-item variant rather than combining with it. See shapeFor().
//   "list"    : one card per row, each card using its own variant
//   "grid"    : two columns of square tiles
//   "carousel": one row of tiles that scrolls sideways
//   "showcase": full-bleed image cards with the text laid over them
export type SectionLayout = "list" | "grid" | "carousel" | "showcase";

export const SECTION_LAYOUTS: SectionLayout[] = ["list", "grid", "carousel", "showcase"];

// An idle animation on one card, to draw the eye to it. Every one of these is
// pure CSS: a card that animates must still be a card that ships no client
// JavaScript, which is what rules out the text-scrambling and emoji-particle
// effects the same pickers elsewhere offer.
export type LinkAnimation =
  | "none"
  | "wiggle"
  | "pop"
  | "shimmer"
  | "glitch"
  | "electric"
  | "orbit";

export const LINK_ANIMATIONS: LinkAnimation[] = [
  "none",
  "wiggle",
  "pop",
  "shimmer",
  "glitch",
  "electric",
  "orbit",
];

export const LINK_KINDS: LinkKind[] = ["link", "social", "code"];
export const LINK_VARIANTS: LinkVariant[] = ["row", "thumbnail", "banner"];

/**
 * An icon chosen in the editor, stored as its own shapes rather than by name:
 * the page draws it without loading the catalog it came from, and an icon
 * later dropped from that catalog stays on the page.
 */
export interface PickedIcon {
  name: string;
  viewBox: string;
  /** Whether the paths are solid shapes or outlines. */
  style: "fill" | "stroke";
  paths: string[];
}

export interface SocialHandle {
  platform: string;
  url: string;
  // Same reversible hide as sections and items: takes the icon off the page
  // without discarding the URL behind it.
  enabled: boolean;
  /** Null means the icon goes by the platform's name: see SocialIcon. */
  icon: PickedIcon | null;
}

export interface LinkProfile {
  displayName: string;
  tagline: string;
  socials: SocialHandle[];
}

export interface LinkItem {
  // Stable across edits: links are reordered and retitled freely, so click
  // counts and any future per-link state key off this rather than the label.
  id: string;
  kind: LinkKind;
  variant: LinkVariant;
  label: string;
  sublabel: string;
  // Internal ("/mediakit") or external. Empty means the card isn't a link:
  // a creator code with nowhere to send people is still worth showing.
  url: string;
  // One image per link. `variant` decides how it's shown: cropped round at
  // 52px for "thumbnail", full width for "banner": so switching layout keeps
  // the picture instead of pointing at a second, empty slot.
  image: string;
  badge: string;
  code: string;
  animation: LinkAnimation;
  enabled: boolean;
  // ISO timestamps bounding when the item is shown; null on either side
  // means unbounded. Applied by visibleSections() in @/lib/links.
  startsAt: string | null;
  endsAt: string | null;
}

export interface LinkSection {
  id: string;
  title: string;
  layout: SectionLayout;
  // Hiding a section hides everything in it without deleting anything, so a
  // seasonal block can be switched off and back on. Item-level `enabled`
  // works the same way one level down.
  enabled: boolean;
  items: LinkItem[];
}

export interface LinksData {
  profile: LinkProfile;
  sections: LinkSection[];
}

// What may come back out of storage: records written by an older build of the
// editor, so anything added since is optional here. Kept separate from
// LinkItem so the rest of the app never has to think about the older shapes.
interface StoredLinkItem extends Partial<Omit<LinkItem, "id">> {
  id: string;
  /** Pre-migration records carried two image slots instead of one. */
  thumbnail?: string;
  banner?: string;
}

interface StoredLinkSection extends Partial<Omit<LinkSection, "id" | "items">> {
  id: string;
  items?: StoredLinkItem[];
}

interface StoredSocialHandle extends Partial<SocialHandle> {
  platform: string;
  url: string;
}

interface StoredLinksData {
  profile?: Omit<Partial<LinkProfile>, "socials"> & { socials?: StoredSocialHandle[] };
  sections?: StoredLinkSection[];
}

function normalizeItem(item: StoredLinkItem): LinkItem {
  // Pre-migration records can have BOTH slots filled with different images:
  // that is what uploading under one layout and then re-uploading after
  // switching produced. Read the slot that item's own layout was rendering,
  // so migrating never silently swaps the picture someone is looking at; the
  // other slot is only a fallback.
  const legacyImage =
    item.variant === "banner" ? item.banner || item.thumbnail : item.thumbnail || item.banner;
  const image = item.image || legacyImage || "";

  return {
    id: item.id,
    kind: item.kind ?? "link",
    variant: item.variant ?? (image ? "thumbnail" : "row"),
    label: item.label ?? "",
    sublabel: item.sublabel ?? "",
    url: item.url ?? "",
    image,
    badge: item.badge ?? "",
    code: item.code ?? "",
    // Anything unrecognised is stillness rather than a guess: a card that
    // moves when nobody asked it to is the worse failure of the two.
    animation: LINK_ANIMATIONS.includes(item.animation as LinkAnimation)
      ? (item.animation as LinkAnimation)
      : "none",
    enabled: item.enabled ?? true,
    startsAt: item.startsAt ?? null,
    endsAt: item.endsAt ?? null,
  };
}

/**
 * Reshapes whatever storage returns into the current LinkItem/LinkSection
 * contract. Every read path goes through this: the bundled seed and both
 * Redis snapshots: because a published snapshot can outlive several schema
 * changes, and a missing field would otherwise reach the page as undefined.
 */
export function normalizeLinksData(data: StoredLinksData): LinksData {
  return {
    profile: {
      displayName: data.profile?.displayName ?? "",
      tagline: data.profile?.tagline ?? "",
      socials: (data.profile?.socials ?? []).map((social) => ({
        platform: social.platform,
        url: social.url,
        // Records written before socials could be hidden are all visible.
        enabled: social.enabled ?? true,
        icon: social.icon
          ? {
              name: social.icon.name,
              viewBox: social.icon.viewBox,
              style: social.icon.style,
              paths: social.icon.paths,
            }
          : null,
      })),
    },
    sections: (data.sections ?? []).map((section) => ({
      id: section.id,
      title: section.title ?? "",
      // Every section predates the layout picker, and the stacked rows they
      // were written under are what "list" means.
      layout: SECTION_LAYOUTS.includes(section.layout as SectionLayout)
        ? (section.layout as SectionLayout)
        : "list",
      enabled: section.enabled ?? true,
      items: (section.items ?? []).map(normalizeItem),
    })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOptional(value: unknown, type: "string" | "boolean"): boolean {
  return value === undefined || typeof value === type;
}

function isOptionalTimestamp(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): boolean {
  return value === undefined || allowed.includes(value as T);
}

const ITEM_TEXT_FIELDS = ["label", "sublabel", "url", "image", "badge", "code", "animation"] as const;

function isStoredItem(value: unknown): value is StoredLinkItem {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id !== "" &&
    ITEM_TEXT_FIELDS.every((field) => isOptional(value[field], "string")) &&
    isOneOf(value.kind, LINK_KINDS) &&
    isOneOf(value.variant, LINK_VARIANTS) &&
    isOptional(value.enabled, "boolean") &&
    isOptionalTimestamp(value.startsAt) &&
    isOptionalTimestamp(value.endsAt)
  );
}

function isStoredSection(value: unknown): value is StoredLinkSection {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id !== "" &&
    isOptional(value.title, "string") &&
    isOptional(value.layout, "string") &&
    isOptional(value.enabled, "boolean") &&
    (value.items === undefined || (Array.isArray(value.items) && value.items.every(isStoredItem)))
  );
}

// Far above any icon in the catalog (the longest is about 54,000 characters);
// it only stops a page being filled with something that isn't an icon.
const MAX_ICON_PATH_LENGTH = 100_000;

function isPickedIcon(value: unknown): value is PickedIcon {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.viewBox === "string" &&
    /^-?[\d.]+( -?[\d.]+){3}$/.test(value.viewBox) &&
    (value.style === "fill" || value.style === "stroke") &&
    Array.isArray(value.paths) &&
    value.paths.length > 0 &&
    value.paths.every((path) => typeof path === "string") &&
    value.paths.join("").length <= MAX_ICON_PATH_LENGTH
  );
}

function isStoredSocial(value: unknown): value is StoredSocialHandle {
  return (
    isRecord(value) &&
    typeof value.platform === "string" &&
    typeof value.url === "string" &&
    isOptional(value.enabled, "boolean") &&
    (value.icon === undefined || value.icon === null || isPickedIcon(value.icon))
  );
}

/**
 * A links page as a Save or Publish sent it, in the current shape, or null
 * when it isn't one. The editor sends a LinksData, but a server action is an
 * endpoint like any other and receives whatever JSON arrives: a stale tab
 * from an older build, say. What is stored here is served to every visitor
 * of /links, so it is checked before it is kept rather than after.
 */
export function parseLinksData(value: unknown): LinksData | null {
  if (!isRecord(value)) return null;
  const { profile, sections } = value;
  if (profile !== undefined) {
    if (!isRecord(profile)) return null;
    if (!isOptional(profile.displayName, "string") || !isOptional(profile.tagline, "string")) return null;
    if (profile.socials !== undefined && !(Array.isArray(profile.socials) && profile.socials.every(isStoredSocial))) {
      return null;
    }
  }
  if (sections !== undefined && !(Array.isArray(sections) && sections.every(isStoredSection))) return null;
  return normalizeLinksData(value as StoredLinksData);
}

export interface ILinksRepository {
  get(): LinksData;
}

class JsonLinksRepository implements ILinksRepository {
  get(): LinksData {
    return normalizeLinksData(linksJson as StoredLinksData);
  }
}

export const linksRepository: ILinksRepository = new JsonLinksRepository();
