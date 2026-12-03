import { Link2 } from "lucide-react";
import {
  SiBuymeacoffee,
  SiDiscord,
  SiInstagram,
  SiTiktok,
  SiX,
  SiYoutube,
} from "react-icons/si";
import type { IconType } from "react-icons";

// lucide-react dropped its brand glyphs in v1, so platform marks come from
// react-icons' Simple Icons set. Both render plain SVG with no hooks, so
// this stays a server component.
// Keys are in iconKey() form: lowercase letters and digits only.
const ICONS: Record<string, IconType> = {
  instagram: SiInstagram,
  youtube: SiYoutube,
  tiktok: SiTiktok,
  x: SiX,
  twitter: SiX,
  discord: SiDiscord,
  buymeacoffee: SiBuymeacoffee,
  bmc: SiBuymeacoffee,
};

/**
 * The platform is free text typed in the editor (and a card's label for
 * social cards), so "Buy Me a Coffee", "buy-me-a-coffee" and "buymeacoffee"
 * all have to find the same icon. The readable spelling also reads better as
 * the icon's aria-label on the public page.
 */
function iconKey(platform: string): string {
  return platform.toLowerCase().replace(/[^a-z0-9]/g, "");
}

interface SocialIconProps {
  platform: string;
  size?: number;
}

export function SocialIcon({ platform, size = 26 }: SocialIconProps) {
  const Icon = ICONS[iconKey(platform)];
  // Unknown platform: a generic link glyph beats rendering nothing, so
  // adding a platform to the data never leaves a blank gap.
  if (!Icon) return <Link2 size={size} aria-hidden />;
  return <Icon size={size} aria-hidden />;
}
