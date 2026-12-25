import { NextResponse } from "next/server";
import { getUsers, resetDemoState } from "@/lib/store";

export async function GET() {
  const users = getUsers().map((u) => ({
    id: u.id,
    displayName: u.displayName,
    age: u.age,
    gender: u.gender,
    location: u.location,
    avatarId: u.avatarId,
    languages: u.languages,
  }));
  return NextResponse.json({ users });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action === "reset") {
    resetDemoState();
    return NextResponse.json({ ok: true, message: "Demo state reset" });
  }
  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
