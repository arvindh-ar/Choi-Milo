import { NextResponse } from "next/server";
import { submitMatchAnswer, submitMatchQuestion } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json()) as {
    senderId: string;
    questionText: string;
    questionAudioUrl?: string | null;
  };

  const exchange = submitMatchQuestion({
    matchId: id,
    senderId: body.senderId,
    questionText: body.questionText,
    questionAudioUrl: body.questionAudioUrl,
  });

  if (!exchange) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }
  return NextResponse.json({ exchange });
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json()) as {
    responderId: string;
    answerText?: string;
    answerAudioUrl?: string | null;
  };

  const exchange = submitMatchAnswer({
    matchId: id,
    responderId: body.responderId,
    answerText: body.answerText,
    answerAudioUrl: body.answerAudioUrl,
  });

  if (!exchange) {
    return NextResponse.json(
      { error: "Pending question not found for responder" },
      { status: 404 }
    );
  }
  return NextResponse.json({ exchange });
}
