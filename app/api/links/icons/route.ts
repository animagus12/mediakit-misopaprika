import { type NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { searchIcons } from "@/repositories/iconCatalog.server";

// Behind the links editor's icon picker. A route rather than a server action
// because it is called as someone types: actions run one at a time and can't
// be cancelled, so every keystroke would wait for the one before it.

const MAX_QUERY_LENGTH = 60;

export async function GET(request: NextRequest) {
  const authenticated = await verifySessionToken(request.cookies.get(COOKIE_NAME)?.value);
  if (!authenticated) {
    return NextResponse.json({ error: "Your session has expired. Log in again." }, { status: 401 });
  }

  const query = (request.nextUrl.searchParams.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);
  return NextResponse.json({ icons: await searchIcons(query) });
}
