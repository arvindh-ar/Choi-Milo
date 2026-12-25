import { NextResponse } from "next/server";
import { toggleMeetingInterest } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json()) as {
    userId: string;
    interested: boolean;
  };

  const state = toggleMeetingInterest(id, body.userId, body.interested);
  if (!state) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }
  return NextResponse.json({ meetingState: state });
}
