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
import { iconKey } from "@/lib/iconKey";
import type { PickedIcon } from "@/repositories/links";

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

interface SocialIconProps {
  platform: string;
  /** One chosen in the editor; without it the platform's name decides. */
  icon?: PickedIcon | null;
  size?: number;
  className?: string;
}

export function SocialIcon({ platform, icon, size = 26, className }: SocialIconProps) {
  if (icon) return <PickedGlyph icon={icon} size={size} className={className} />;

  const Icon = ICONS[iconKey(platform)];
  // Unknown platform: a generic link glyph beats rendering nothing, so
  // adding a platform to the data never leaves a blank gap.
  if (!Icon) return <Link2 size={size} className={className} aria-hidden />;
  return <Icon size={size} className={className} aria-hidden />;
}

function PickedGlyph({ icon, size, className }: { icon: PickedIcon; size: number; className?: string }) {
  const paint =
    icon.style === "stroke"
      ? ({
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        } as const)
      : { fill: "currentColor" };
  return (
    <svg viewBox={icon.viewBox} width={size} height={size} className={className} aria-hidden {...paint}>
      {icon.paths.map((path, index) => (
        <path key={index} d={path} />
      ))}
    </svg>
  );
}
