import { NextResponse } from "next/server";
import { logRecommendationEvent, recordLikeAction } from "@/lib/store";
import { LikeActionType, RecommendationEvent } from "@/lib/types";

export async function POST(req: Request) {
  const body = (await req.json()) as {
    senderId: string;
    receiverId: string;
    action?: LikeActionType;
    eventType?: RecommendationEvent["eventType"];
  };

  if (body.eventType) {
    logRecommendationEvent(body.senderId, body.receiverId, body.eventType);
    return NextResponse.json({ ok: true });
  }

  if (!body.senderId || !body.receiverId || !body.action) {
    return NextResponse.json(
      { error: "senderId, receiverId, and action are required" },
      { status: 400 }
    );
  }

  const result = recordLikeAction(body.senderId, body.receiverId, body.action);
  return NextResponse.json(result);
}
