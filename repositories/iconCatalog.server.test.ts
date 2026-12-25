import { describe, expect, it } from "vitest";
import { parseLinksData } from "./links";
import { searchIcons } from "./iconCatalog.server";

async function firstLabel(query: string): Promise<string | undefined> {
  return (await searchIcons(query))[0]?.label;
}

describe("searchIcons", () => {
  it("finds a brand however its name is typed", async () => {
    for (const query of ["Buy Me a Coffee", "buy-me-a-coffee", "buymeacoffee"]) {
      expect(await firstLabel(query)).toBe("Buymeacoffee");
    }
    expect(await firstLabel("Ko-fi")).toBe("Kofi");
    expect(await firstLabel("node.js")).toBe("Nodedotjs");
  });

  it("finds brands missing from the main set, and names that changed", async () => {
    expect(await firstLabel("LinkedIn")).toBe("Linkedin");
    expect(await firstLabel("amazon")).toBe("Amazon");
    expect(await firstLabel("twitter")).toBe("X");
  });

  it("finds general icons by any word in their name", async () => {
    expect(await firstLabel("shopping cart")).toBe("Shopping cart");
    expect((await searchIcons("bag")).map((match) => match.label)).toContain("Shopping bag");
    expect(await firstLabel("email")).toBe("Mail");
  });

  it("offers a starter set for an empty search and nothing for nonsense", async () => {
    expect(await searchIcons("  ")).toHaveLength(32);
    expect(await searchIcons("zzqqxx")).toEqual([]);
  });

  it("only returns icons a links page can store", async () => {
    const queries = ["", "a", "circle", "square", "book", "chart"];
    const matches = (await Promise.all(queries.map(searchIcons))).flat();
    const socials = matches.map(({ icon }) => ({ platform: "x", url: "", icon }));
    expect(parseLinksData({ profile: { socials } })?.profile.socials).toHaveLength(matches.length);
    expect(matches.flatMap(({ icon }) => icon.paths).join("")).not.toMatch(/NaN|undefined/);
  });
});
