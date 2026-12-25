"use client";

import { Loader2, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { iconKey } from "@/lib/iconKey";
import type { IconMatch } from "@/repositories/iconCatalog.server";
import type { SocialHandle } from "@/repositories/links";
import { SocialIcon } from "../SocialIcon";

const SEARCH_DELAY_MS = 200;

interface IconPickerProps {
  social: SocialHandle;
  /** What the row is called, for the button's label. */
  name: string;
  onChange: (patch: Partial<SocialHandle>) => void;
}

interface SearchResult {
  query: string;
  icons: IconMatch[];
  error: string | null;
}

async function fetchIcons(query: string, signal: AbortSignal): Promise<SearchResult> {
  const response = await fetch(`/api/links/icons?q=${encodeURIComponent(query)}`, { signal });
  const body = (await response.json().catch(() => null)) as { icons?: IconMatch[]; error?: string } | null;
  if (!response.ok || !body?.icons) {
    return { query, icons: [], error: body?.error ?? "Couldn't load the icons. Try again." };
  }
  return { query, icons: body.icons, error: null };
}

/** The icon at the start of a social row: press it to choose another. */
export function IconPicker({ social, name, onChange }: IconPickerProps) {
  const [open, setOpen] = useState(false);

  function pick(patch: Partial<SocialHandle>) {
    onChange(patch);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="size-9 shrink-0 p-0 pointer-coarse:size-11 pointer-coarse:p-0"
          aria-label={`Choose an icon for ${name}`}
          title="Choose an icon"
        >
          <SocialIcon platform={social.platform} icon={social.icon} size={20} className="size-5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="top-[10vh] sm:top-[15vh]">
        <DialogHeader>
          <DialogTitle>Choose an icon</DialogTitle>
          <DialogDescription>Search thousands of brand logos and general icons by name.</DialogDescription>
        </DialogHeader>
        {/* Mounted with the dialog, so each opening starts from the row's own name. */}
        <IconSearch social={social} onPick={pick} />
      </DialogContent>
    </Dialog>
  );
}

interface IconSearchProps {
  social: SocialHandle;
  onPick: (patch: Partial<SocialHandle>) => void;
}

function IconSearch({ social, onPick }: IconSearchProps) {
  const [query, setQuery] = useState(social.icon ? "" : social.platform);
  const [result, setResult] = useState<SearchResult | null>(null);
  const isLoading = result?.query !== query;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchIcons(query, controller.signal)
        .catch(() => ({ query, icons: [], error: "Couldn't load the icons. Check your connection." }))
        .then((next) => {
          if (!controller.signal.aborted) setResult(next);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function pick({ label, icon }: IconMatch) {
    // The name is what a screen reader announces, so an unnamed row takes the
    // icon's: as it was typed when that is the same name, since the catalog
    // has "Buymeacoffee" where someone wrote "Buy Me a Coffee".
    const typed = query.trim();
    const platform = social.platform.trim() || (iconKey(typed) === iconKey(label) ? typed : label);
    onPick({ icon, platform });
  }

  return (
    <div className="flex flex-col gap-3">
      <InputGroup>
        <InputGroupAddon>{isLoading ? <Loader2 className="animate-spin" /> : <Search />}</InputGroupAddon>
        <InputGroupInput
          autoFocus
          aria-label="Search icons"
          placeholder="patreon, spotify, gift..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </InputGroup>

      <div className="h-[45vh] overflow-y-auto" aria-busy={isLoading}>
        {result?.error ? <p className="text-destructive py-6 text-center text-xs">{result.error}</p> : null}
        {result && !result.error && result.icons.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-xs">
            No icon called &ldquo;{result.query}&rdquo;. Try a shorter or more general word.
          </p>
        ) : null}
        <ul className="grid grid-cols-3 gap-1 sm:grid-cols-5">
          {result?.icons.map((match) => (
            <li key={`${match.isBrand ? "brand" : "general"}-${match.label}`}>
              <Button
                type="button"
                variant="ghost"
                className="h-18 w-full flex-col gap-2 px-1 pointer-coarse:h-18 pointer-coarse:px-1"
                title={match.label}
                onClick={() => pick(match)}
              >
                <SocialIcon platform="" icon={match.icon} size={24} className="size-6" />
                <span className="w-full truncate text-[11px] font-normal">{match.label}</span>
              </Button>
            </li>
          ))}
        </ul>
      </div>

      {social.icon ? (
        <Button type="button" variant="outline" className="self-start" onClick={() => onPick({ icon: null })}>
          Remove chosen icon
        </Button>
      ) : null}
    </div>
  );
}
