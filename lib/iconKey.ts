/**
 * The form an icon is looked up by: lowercase letters and digits only. Names
 * are typed by hand (a social's platform, a card's label, a search), so "Buy
 * Me a Coffee", "buy-me-a-coffee" and "buymeacoffee" all have to find the
 * same icon.
 */
export function iconKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
