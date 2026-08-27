import { NextResponse } from "next/server";
import { checkHealth, DbConfigError, DbUnavailableError } from "@/lib/neo4j";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const info = await checkHealth();
    return NextResponse.json({ status: "up", address: info.address });
  } catch (error) {
    const message =
      error instanceof DbUnavailableError || error instanceof DbConfigError
        ? error.message
        : "Unexpected error contacting the database.";
    return NextResponse.json({ status: "down", message }, { status: 503 });
  }
}
