import { NextResponse } from "next/server";
import { getMatchesForUser } from "@/lib/store";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const userId = searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "userId is required" }, { status: 400 });
  }
  const matches = getMatchesForUser(userId);
  return NextResponse.json({ matches });
}
