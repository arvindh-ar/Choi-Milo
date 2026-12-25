import { NextResponse } from "next/server";
import { sendChatMessage } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json()) as {
    senderId: string;
    messageType: "text" | "audio";
    textContent?: string;
    audioDataUrl?: string | null;
    durationSec?: number;
  };

  const result = sendChatMessage({
    matchId: id,
    senderId: body.senderId,
    messageType: body.messageType,
    textContent: body.textContent,
    audioDataUrl: body.audioDataUrl,
    durationSec: body.durationSec,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 403 });
  }
  return NextResponse.json({ message: result.message });
}
