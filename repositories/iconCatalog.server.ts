import "server-only";
import { isValidElement, type ReactNode } from "react";
import type { IconType } from "react-icons";
import { iconKey } from "@/lib/iconKey";
import type { PickedIcon } from "./links";

// Every icon the links editor can pick from. Server-only because the sets are
// several megabytes of path data: the browser is sent the few that match a
// search, and the page stores only the one that was picked.
//
// react-icons components have no hooks of their own, so calling one returns
// its element tree, and the shapes are read straight off that.

interface CatalogEntry {
  key: string;
  /** Lowercase words of the name; one word for a brand, whose name has no breaks. */
  words: string[];
  label: string;
  isBrand: boolean;
  component: IconType;
}

export interface IconMatch {
  label: string;
  /** Whether this is a company's logo rather than a general icon. */
  isBrand: boolean;
  icon: PickedIcon;
}

const MAX_RESULTS = 48;

// Brands Simple Icons doesn't carry, taken from Font Awesome's set instead.
const EXTRA_BRANDS = ["Linkedin", "Amazon", "Slack", "Microsoft", "Windows", "Xbox", "Playstation", "Skype"];

// What people type for an icon that goes by another name.
const SYNONYMS: Record<string, string> = {
  twitter: "x",
  email: "mail",
  website: "globe",
  location: "mappin",
};

// Shown before anything is typed.
const SUGGESTED = [
  "instagram", "youtube", "tiktok", "x", "threads", "facebook", "discord", "twitch",
  "buymeacoffee", "kofi", "patreon", "spotify", "pinterest", "snapchat", "whatsapp", "telegram",
  "linkedin", "reddit", "amazon", "myanimelist", "anilist", "crunchyroll", "letterboxd", "bluesky",
  "globe", "mail", "phone", "store", "shoppingbag", "gift", "heart", "star",
];

/** "ShoppingBag2" → ["Shopping", "Bag", "2"] */
function splitName(name: string): string[] {
  return name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? [name];
}

function toEntry(exportName: string, component: IconType, isBrand: boolean): CatalogEntry {
  const name = exportName.replace(/^(Si|Fa|Lu)/, "");
  const words = isBrand ? [name] : splitName(name);
  const label = words.join(" ").toLowerCase();
  return {
    key: iconKey(name),
    words: words.map((word) => word.toLowerCase()),
    label: label.charAt(0).toUpperCase() + label.slice(1),
    isBrand,
    component,
  };
}

async function loadCatalog(): Promise<CatalogEntry[]> {
  const [simple, fontAwesome, lucide] = await Promise.all([
    import("react-icons/si"),
    import("react-icons/fa6"),
    import("react-icons/lu"),
  ]);
  const icons = (set: object, prefix: string) =>
    Object.entries(set as Record<string, IconType>).filter(([name]) => name.startsWith(prefix));

  const brands = icons(simple, "Si").map(([name, icon]) => toEntry(name, icon, true));
  const known = new Set(brands.map((entry) => entry.key));
  const extras = icons(fontAwesome, "Fa")
    .filter(([name]) => EXTRA_BRANDS.includes(name.slice(2)))
    .map(([name, icon]) => toEntry(name, icon, true))
    .filter((entry) => !known.has(entry.key));

  return [...brands, ...extras, ...icons(lucide, "Lu").map(([name, icon]) => toEntry(name, icon, false))];
}

let catalog: Promise<CatalogEntry[]> | null = null;

function getCatalog(): Promise<CatalogEntry[]> {
  catalog ??= loadCatalog().catch((error: unknown) => {
    // Not kept, so the next search tries again.
    catalog = null;
    throw error;
  });
  return catalog;
}

type ShapeProps = Record<string, string | undefined>;

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
}

function rectPath(props: ShapeProps): string {
  const [x, y, width, height] = [props.x, props.y, props.width, props.height].map((value) => Number(value ?? 0));
  const rx = Math.min(Number(props.rx ?? props.ry ?? 0), width / 2);
  const ry = Math.min(Number(props.ry ?? props.rx ?? 0), height / 2);
  if (!rx || !ry) return `M${x} ${y}h${width}v${height}h${-width}Z`;
  const [h, v] = [width - 2 * rx, height - 2 * ry];
  return (
    `M${x + rx} ${y}h${h}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${v}a${rx} ${ry} 0 0 1 ${-rx} ${ry}` +
    `h${-h}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}v${-v}a${rx} ${ry} 0 0 1 ${rx} ${-ry}Z`
  );
}

/** One SVG shape as path data, so a stored icon is only ever a list of paths. */
function shapePath(type: unknown, props: ShapeProps): string | null {
  switch (type) {
    case "path":
      return props.d ?? null;
    case "circle":
      return ellipsePath(Number(props.cx), Number(props.cy), Number(props.r), Number(props.r));
    case "ellipse":
      return ellipsePath(Number(props.cx), Number(props.cy), Number(props.rx), Number(props.ry));
    case "line":
      return `M${props.x1} ${props.y1}L${props.x2} ${props.y2}`;
    case "polyline":
      return `M${props.points}`;
    case "polygon":
      return `M${props.points}Z`;
    case "rect":
      return rectPath(props);
    default:
      return null;
  }
}

function toPickedIcon(entry: CatalogEntry): PickedIcon | null {
  const element = entry.component({});
  if (!isValidElement<{ attr?: ShapeProps; children?: ReactNode }>(element)) return null;
  const { attr, children } = element.props;

  const paths: string[] = [];
  for (const child of Array.isArray(children) ? children : [children]) {
    if (!isValidElement<ShapeProps>(child)) return null;
    const path = shapePath(child.type, child.props);
    // A shape that can't be carried over would leave a broken icon.
    if (!path) return null;
    paths.push(path);
  }
  if (!attr?.viewBox || paths.length === 0) return null;
  return { name: entry.label, viewBox: attr.viewBox, style: attr.stroke ? "stroke" : "fill", paths };
}

/** Lower is closer; null is no match. */
function rank(entry: CatalogEntry, query: string): number | null {
  if (entry.key === query) return 0;
  if (entry.key.startsWith(query)) return 1;
  if (entry.words.some((word) => word.startsWith(query))) return 2;
  // Two letters inside a name match hundreds of unrelated icons.
  return query.length > 2 && entry.key.includes(query) ? 3 : null;
}

function findEntries(entries: CatalogEntry[], search: string): CatalogEntry[] {
  const typed = iconKey(search);
  if (!typed) {
    return SUGGESTED.flatMap((key) => entries.find((entry) => entry.key === key) ?? []);
  }

  // Simple Icons spells punctuation out: "node.js" is "nodedotjs".
  const spelled = iconKey(search.replace(/\./g, "dot").replace(/\+/g, "plus").replace(/&/g, "and"));
  const queries = [...new Set([typed, spelled, SYNONYMS[typed]].filter(Boolean))];

  return entries
    .flatMap((entry) => {
      const ranks = queries.flatMap((query) => rank(entry, query) ?? []);
      return ranks.length > 0 ? [{ entry, rank: Math.min(...ranks) }] : [];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.entry.isBrand) - Number(a.entry.isBrand) ||
        a.entry.key.length - b.entry.key.length ||
        a.entry.key.localeCompare(b.entry.key)
    )
    .slice(0, MAX_RESULTS)
    .map((match) => match.entry);
}

/** The icons that best match `search`, closest first; a starter set when it is empty. */
export async function searchIcons(search: string): Promise<IconMatch[]> {
  return findEntries(await getCatalog(), search).flatMap((entry) => {
    const icon = toPickedIcon(entry);
    return icon ? [{ label: entry.label, isBrand: entry.isBrand, icon }] : [];
  });
}
