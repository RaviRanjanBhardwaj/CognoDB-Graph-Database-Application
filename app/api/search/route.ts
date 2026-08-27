import { NextResponse } from "next/server";
import { search } from "@/lib/queries";
import { DbConfigError, DbUnavailableError } from "@/lib/neo4j";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const term = new URL(request.url).searchParams.get("q") ?? "";
  try {
    return NextResponse.json({ hits: await search(term) });
  } catch (error) {
    const unavailable =
      error instanceof DbUnavailableError || error instanceof DbConfigError;
    return NextResponse.json(
      { hits: [], message: unavailable ? error.message : "Search failed." },
      { status: unavailable ? 503 : 500 },
    );
  }
}
