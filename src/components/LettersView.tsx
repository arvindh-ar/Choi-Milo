import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Flower2,
  Heart,
  Keyboard,
  Languages,
  Lock,
  MessageCircle,
  Mic,
  Pause,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Timer,
  Unlock,
  Volume2,
  X,
} from 'lucide-react';
import type {
  MatchSummaryView,
  Message,
  ReportCategory,
  VoiceCompatibilityInsight,
  VoiceSafetyInfo,
  VoiceRecording,
} from '../../shared/types.ts';
import { BULBUL_VOICES, CURATED_PROMPTS, CURATED_QUESTIONS, MAX_AUDIO_SECONDS, MAX_MEDIA_BYTES } from '../../shared/types.ts';
import { api, type SelfUser } from '../lib/api.ts';
import { blobToDataUrl, formatDuration, measureAudioBlob } from '../lib/audio.ts';
import {
  blockUserFs,
  getActiveUid,
  isFirestoreActive,
  sendRealtimeMessageFs,
  submitMatchAnswerFs,
  submitMatchQuestionFs,
  submitReportFs,
  subscribeToMatchMessages,
  subscribeToMatchMilestones,
  subscribeToPartnerPresence,
  updateChronicleStageFs,
  updateMutualRevealFs,
} from '../lib/firestoreService.ts';
import { AudioPlayer } from './AudioPlayer.tsx';
import { VoiceSafetyBadge } from './VoiceMeta.tsx';
import {
  ChronicleSprig,
  OutlineHeart,
  VintageAvatar,
  WaxSealEnvelope,
} from './Illustrations.tsx';

interface LettersViewProps {
  user: SelfUser;
  matches: MatchSummaryView[];
  selectedMatchId: string | null;
  myRecordings: VoiceRecording[];
  onSelectMatch: (id: string | null) => void;
  onMatchesChange: (matches: MatchSummaryView[]) => void;
  onNotice: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

const EXCHANGE_STATUS_LABELS: Record<MatchSummaryView['exchangeStatus'], string> = {
  waiting_your_question: 'Waiting for your question',
  waiting_their_question: 'Waiting for their question',
  waiting_your_answer: 'Waiting for your answer',
  waiting_their_answer: 'Waiting for their answer',
  unlocked: 'Conversation unlocked',
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

export function LettersView({
  user,
  matches,
  selectedMatchId,
  myRecordings,
  onSelectMatch,
  onMatchesChange,
  onNotice,
}: LettersViewProps) {
  const [activeMatch, setActiveMatch] = useState<MatchSummaryView | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);

  const [questionDraft, setQuestionDraft] = useState(CURATED_PROMPTS[0]);
  const [answerText, setAnswerText] = useState('');
  const [answerVoiceId, setAnswerVoiceId] = useState('');
  const [submittingExchange, setSubmittingExchange] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [selectedVoiceNoteId, setSelectedVoiceNoteId] = useState('');
  const [showVoicePicker, setShowVoicePicker] = useState(false);
  const [sending, setSending] = useState(false);

  const [showRevealModal, setShowRevealModal] = useState(false);
  const [showChronicle, setShowChronicle] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] = useState<ReportCategory>('harassment');
  const [reportDesc, setReportDesc] = useState('');
  const [reportEvidenceNote, setReportEvidenceNote] = useState('');
  const [selectedMessageIds, setSelectedMessageIds] = useState<string[]>([]);
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(Boolean(selectedMatchId));
  const [partnerOnline, setPartnerOnline] = useState(false);
  const [liveMilestones, setLiveMilestones] = useState<MatchSummaryView['milestones'] | null>(null);
  const [suggestingQuestion, setSuggestingQuestion] = useState(false);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [expandedTranscripts, setExpandedTranscripts] = useState<Record<string, boolean>>({});
  const [localVoiceMeta, setLocalVoiceMeta] = useState<
    Record<string, { transcript?: string; detectedLanguage?: string; translatedText?: string; translatedLanguage?: string; safety?: VoiceSafetyInfo; isChemistryRound?: boolean; chemistryPrompt?: string }>
  >({});

  // Voice-first composer state
  const [showTextComposer, setShowTextComposer] = useState(false);
  const [isRecordingLetter, setIsRecordingLetter] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [processingVoiceLetter, setProcessingVoiceLetter] = useState(false);
  const [voiceRecordTarget, setVoiceRecordTarget] = useState<'thread' | 'chemistry'>('thread');
  const letterRecorderRef = useRef<MediaRecorder | null>(null);
  const letterStreamRef = useRef<MediaStream | null>(null);
  const letterChunksRef = useRef<Blob[]>([]);
  const letterTimerRef = useRef<number | null>(null);
  const letterElapsedRef = useRef(0);
  const letterCancelRef = useRef(false);

  // Inline voice answer for the initial question exchange
  const answerRecorderRef = useRef<MediaRecorder | null>(null);
  const answerStreamRef = useRef<MediaStream | null>(null);
  const answerChunksRef = useRef<Blob[]>([]);
  const [answerRecording, setAnswerRecording] = useState(false);
  const [processingAnswerVoice, setProcessingAnswerVoice] = useState(false);
  const [answerVoiceLabel, setAnswerVoiceLabel] = useState('');

  // Voice Compatibility & Chemistry Check state
  const [compatByMatch, setCompatByMatch] = useState<Record<string, VoiceCompatibilityInsight>>({});
  const [loadingCompat, setLoadingCompat] = useState(false);
  const [showCompatCard, setShowCompatCard] = useState(false);
  const [showChemistry, setShowChemistry] = useState(false);
  const [chemistryPrompt, setChemistryPrompt] = useState(
    'In 30 seconds, share one tiny ritual from your week that always softens a hard day.'
  );
  const [chemistryTip, setChemistryTip] = useState(
    'React to what they just said before introducing your own story.'
  );
  const [chemistryLoading, setChemistryLoading] = useState(false);
  const [chemistryTimerSec, setChemistryTimerSec] = useState(180);
  const [chemistryTimerRunning, setChemistryTimerRunning] = useState(false);

  // Accessibility: Read Thread Aloud with Bulbul voice + speed
  const [bulbulVoice, setBulbulVoice] = useState<string>(() => {
    try {
      return localStorage.getItem('choi_milo_bulbul_voice') || BULBUL_VOICES[0].id;
    } catch {
      return BULBUL_VOICES[0].id;
    }
  });
  const [bulbulPace, setBulbulPace] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('choi_milo_bulbul_pace'));
      return [0.85, 1, 1.25].includes(saved) ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [showAudioControls, setShowAudioControls] = useState(false);
  const [readingThreadAloud, setReadingThreadAloud] = useState(false);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const stopReadAloudRef = useRef(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const useFs = isFirestoreActive(user);
  const currentSenderId = useFs ? getActiveUid() || user.id : user.id;
  const effectiveId = selectedMatchId || matches[0]?.match.id || null;
  const activeExchangeStatus = useFs && effectiveId
    ? matches.find((m) => m.match.id === effectiveId)?.exchangeStatus
    : undefined;

  useEffect(() => {
    if (selectedMatchId) setMobileShowThread(true);
  }, [selectedMatchId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  // Keep activeMatch synced with live matches list when using Firestore
  useEffect(() => {
    if (!useFs || !effectiveId) return;
    const found = matches.find((m) => m.match.id === effectiveId) || null;
    if (found) {
      setActiveMatch(liveMilestones ? { ...found, milestones: liveMilestones } : found);
    }
  }, [useFs, effectiveId, matches, liveMilestones]);

  const refreshThread = async (matchId: string) => {
    if (useFs) return;
    setLoadingThread(true);
    try {
      const res = await api.getMessages(matchId);
      setActiveMatch(res.match);
      setMessages(res.messages);
      onMatchesChange(matches.map((m) => (m.match.id === matchId ? res.match : m)));
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not load conversation.', 'error');
    } finally {
      setLoadingThread(false);
    }
  };

  useEffect(() => {
    stopReadAloud();
    setShowCompatCard(false);
    setChemistryTimerRunning(false);
    // Reset the answer draft when switching matches so a drafted answer or an
    // attached voice clip never leaks into another match's question card.
    setAnswerText('');
    setAnswerVoiceId('');
    setAnswerVoiceLabel('');
    stopAnswerVoiceRecording();
    if (!effectiveId) {
      setActiveMatch(null);
      setMessages([]);
      setPartnerOnline(false);
      setLiveMilestones(null);
      return;
    }

    if (useFs) {
      const found = matches.find((m) => m.match.id === effectiveId) || null;
      if (found) setActiveMatch(found);
      const canReadMessages = found?.exchangeStatus === 'unlocked';
      setLoadingThread(canReadMessages);
      if (!canReadMessages) setMessages([]);

      const unsubMsgs = canReadMessages
        ? subscribeToMatchMessages(
            effectiveId,
            (liveMsgs) => {
              setMessages(liveMsgs);
              setLoadingThread(false);
            },
            () => setLoadingThread(false)
          )
        : () => undefined;
      const unsubMs = subscribeToMatchMilestones(effectiveId, (ms) => {
        setLiveMilestones(ms);
      });
      const partnerId = found?.partner.id;
      const unsubPresence = partnerId
        ? subscribeToPartnerPresence(partnerId, (online) => setPartnerOnline(online))
        : () => undefined;

      return () => {
        unsubMsgs();
        unsubMs();
        unsubPresence();
      };
    } else {
      refreshThread(effectiveId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveId, user.id, useFs, activeExchangeStatus]);

  const syncMatch = (updated: MatchSummaryView) => {
    setActiveMatch(updated);
    onMatchesChange(matches.map((m) => (m.match.id === updated.match.id ? updated : m)));
  };

  const handleSuggestQuestion = async () => {
    if (!activeMatch) return;
    setSuggestingQuestion(true);
    try {
      const sharedInterests = user.interests.filter((i) =>
        activeMatch.partner.interests.some((pi) => pi.toLowerCase() === i.toLowerCase())
      );
      const sharedLanguages = user.languages.filter((l) =>
        activeMatch.partner.languages.some((pl) => pl.toLowerCase() === l.toLowerCase())
      );
      const res = await api.suggestIcebreaker({
        sharedInterests,
        sharedLanguages,
        partnerBio: activeMatch.partner.bio,
      });
      setQuestionDraft(res.question);
      onNotice('Suggested with Sarvam 105B.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sarvam icebreaker unavailable.', 'error');
    } finally {
      setSuggestingQuestion(false);
    }
  };

  const saveBulbulVoice = (voiceId: string) => {
    setBulbulVoice(voiceId);
    try {
      localStorage.setItem('choi_milo_bulbul_voice', voiceId);
    } catch {
      // ignore storage errors
    }
  };

  const saveBulbulPace = (pace: number) => {
    setBulbulPace(pace);
    try {
      localStorage.setItem('choi_milo_bulbul_pace', String(pace));
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (!chemistryTimerRunning) return;
    const id = window.setInterval(() => {
      setChemistryTimerSec((prev) => {
        if (prev <= 1) {
          setChemistryTimerRunning(false);
          onNotice('3-minute Chemistry Check timer finished.', 'info');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chemistryTimerRunning]);

  useEffect(() => {
    return () => {
      stopReadAloudRef.current = true;
      activeAudioRef.current?.pause();
      if (letterTimerRef.current) window.clearInterval(letterTimerRef.current);
      letterStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopReadAloud = () => {
    stopReadAloudRef.current = true;
    activeAudioRef.current?.pause();
    activeAudioRef.current = null;
    setReadingThreadAloud(false);
    setSpeakingId(null);
  };

  const handleReadThreadAloud = async () => {
    if (readingThreadAloud) {
      stopReadAloud();
      return;
    }
    if (!activeMatch || messages.length === 0) {
      onNotice('No letters in this thread to read aloud yet.', 'info');
      return;
    }
    stopReadAloudRef.current = false;
    setReadingThreadAloud(true);
    const targetLang = user.languages[0] || 'English';
    try {
      for (const msg of messages) {
        if (stopReadAloudRef.current) break;
        const meta = localVoiceMeta[msg.id];
        const senderLabel = msg.senderId === currentSenderId ? 'You said' : `${activeMatch.partner.displayName} said`;
        const spokenBody =
          translations[msg.id] ||
          meta?.translatedText ||
          msg.translatedText ||
          meta?.transcript ||
          msg.transcript ||
          msg.text;
        if (!spokenBody?.trim()) continue;
        setSpeakingId(msg.id);
        const res = await api.synthesizeSpeech(`${senderLabel}: ${spokenBody}`, targetLang, {
          speaker: bulbulVoice,
          pace: bulbulPace,
        });
        if (stopReadAloudRef.current) break;
        await new Promise<void>((resolve) => {
          const audio = new Audio(res.audioDataUrl);
          activeAudioRef.current = audio;
          audio.playbackRate = 1;
          audio.onended = () => resolve();
          audio.onerror = () => resolve();
          audio.play().catch(() => resolve());
        });
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sarvam Bulbul TTS unavailable.', 'error');
    } finally {
      activeAudioRef.current = null;
      setSpeakingId(null);
      setReadingThreadAloud(false);
    }
  };

  const handleTranslateMessage = async (msg: Message) => {
    const sourceText = localVoiceMeta[msg.id]?.transcript || msg.transcript || msg.text;
    if (!sourceText || translatingId === msg.id) return;
    setTranslatingId(msg.id);
    try {
      const targetLang = user.languages[0] || 'English';
      const res = await api.translateText(sourceText, targetLang);
      setTranslations((prev) => ({ ...prev, [msg.id]: res.translatedText }));
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sarvam translation unavailable.', 'error');
    } finally {
      setTranslatingId(null);
    }
  };

  const handleSpeakMessage = async (msg: Message, inMyLanguage = false) => {
    if (speakingId === msg.id) {
      stopReadAloud();
      return;
    }
    const meta = localVoiceMeta[msg.id];
    const targetLang = user.languages[0] || 'English';
    let textToSpeak =
      (inMyLanguage
        ? translations[msg.id] || meta?.translatedText || msg.translatedText
        : undefined) ||
      meta?.transcript ||
      msg.transcript ||
      msg.text;
    if (!textToSpeak) return;

    stopReadAloudRef.current = false;
    setSpeakingId(msg.id);
    try {
      if (inMyLanguage && !translations[msg.id] && !meta?.translatedText && !msg.translatedText) {
        const tr = await api.translateText(textToSpeak, targetLang);
        setTranslations((prev) => ({ ...prev, [msg.id]: tr.translatedText }));
        textToSpeak = tr.translatedText;
      }
      const res = await api.synthesizeSpeech(textToSpeak, targetLang, {
        speaker: bulbulVoice,
        pace: bulbulPace,
      });
      const audio = new Audio(res.audioDataUrl);
      activeAudioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch (err) {
      setSpeakingId(null);
      onNotice(err instanceof Error ? err.message : 'Sarvam voice playback unavailable.', 'error');
    }
  };

  const handleFetchVoiceCompatibility = async () => {
    if (!activeMatch) return;
    setShowCompatCard(true);
    if (compatByMatch[activeMatch.match.id]) return;
    setLoadingCompat(true);
    try {
      const partnerTranscripts = activeMatch.partner.voiceRecordings
        .map((r) => r.transcript)
        .filter(Boolean);
      const sharedInterests = user.interests.filter((i) =>
        activeMatch.partner.interests.some((pi) => pi.toLowerCase() === i.toLowerCase())
      );
      const insight = await api.getVoiceCompatibility({
        targetUserId: activeMatch.partner.id,
        partnerName: activeMatch.partner.displayName,
        partnerTranscripts,
        partnerTags: activeMatch.partner.communicationTags,
        sharedInterests,
      });
      setCompatByMatch((prev) => ({ ...prev, [activeMatch.match.id]: insight }));
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sarvam voice compatibility unavailable.', 'error');
    } finally {
      setLoadingCompat(false);
    }
  };

  const handleGetChemistryFollowUp = async () => {
    if (!activeMatch) return;
    setChemistryLoading(true);
    try {
      const partnerVoiceMsgs = messages.filter(
        (m) => m.senderId !== currentSenderId && (m.transcript || m.text)
      );
      const latest = partnerVoiceMsgs[partnerVoiceMsgs.length - 1];
      const latestTranscript =
        (latest && (localVoiceMeta[latest.id]?.transcript || latest.transcript || latest.text)) ||
        activeMatch.partner.voiceRecordings[0]?.transcript ||
        activeMatch.partner.bio;
      const previousPrompts = messages
        .map((m) => localVoiceMeta[m.id]?.chemistryPrompt || m.chemistryPrompt)
        .filter((p): p is string => Boolean(p));
      const roundNumber = Math.min(3, previousPrompts.length + 1);

      const res = await api.getChemistryPrompt({
        partnerName: activeMatch.partner.displayName,
        partnerTranscript: latestTranscript,
        roundNumber,
        previousPrompts,
      });
      setChemistryPrompt(res.prompt);
      setChemistryTip(res.tip);
      onNotice('Fresh Sarvam 105B follow-up ready.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sarvam Chemistry Check follow-up unavailable.', 'error');
    } finally {
      setChemistryLoading(false);
    }
  };

  const cleanupLetterRecorder = () => {
    if (letterTimerRef.current) window.clearInterval(letterTimerRef.current);
    letterTimerRef.current = null;
    letterStreamRef.current?.getTracks().forEach((t) => t.stop());
    letterStreamRef.current = null;
    letterRecorderRef.current = null;
    setIsRecordingLetter(false);
    setRecordingSec(0);
    letterElapsedRef.current = 0;
  };

  const startVoiceLetterRecording = async (target: 'thread' | 'chemistry' = 'thread') => {
    if (!activeMatch || processingVoiceLetter) return;
    if (isRecordingLetter) {
      letterCancelRef.current = false;
      letterRecorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      letterStreamRef.current = stream;
      letterCancelRef.current = false;
      setVoiceRecordTarget(target);
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24_000 }) : new MediaRecorder(stream);
      letterChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) letterChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const wasCancelled = letterCancelRef.current;
        const durationFallback = Math.max(1, letterElapsedRef.current);
        const finalType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(letterChunksRef.current, { type: finalType });
        cleanupLetterRecorder();
        if (wasCancelled || blob.size === 0 || !activeMatch) return;
        if (blob.size > MAX_MEDIA_BYTES) {
          onNotice(
            `This voice letter is ${Math.round(blob.size / 1024)} KB — keep voice clips under ${Math.round(
              MAX_MEDIA_BYTES / 1024
            )} KB. Record a shorter take (up to ${MAX_AUDIO_SECONDS}s) and try again.`,
            'error'
          );
          return;
        }

        setProcessingVoiceLetter(true);
        try {
          const dataUrl = await blobToDataUrl(blob);
          const measured = await measureAudioBlob(blob, durationFallback);
          const targetLang = activeMatch.partner.languages[0] || 'English';
          const res = await api.sendVoiceLetter({
            matchId: useFs ? undefined : activeMatch.match.id,
            dataUrl,
            targetLanguage: targetLang,
            chemistryPrompt: target === 'chemistry' ? chemistryPrompt : undefined,
            isChemistryRound: target === 'chemistry',
            measured,
          });
          if (useFs) {
            await sendRealtimeMessageFs(activeMatch.match.id, {
              kind: 'voice',
              text: res.transcript || res.recording.promptText || 'Voice letter',
              voiceRecordingId: res.recording.id,
              voiceAudioUrl: res.recording.audioUrl,
              voiceDurationSec: res.recording.measured?.durationSec || measured.durationSec,
              waveformPeaks: res.recording.measured?.waveformPeaks || measured.waveformPeaks,
            });
          } else if (res.message) {
            const msgId = res.message.id;
            setMessages((prev) => [...prev, res.message!]);
            setLocalVoiceMeta((prev) => ({
              ...prev,
              [msgId]: {
                transcript: res.transcript,
                detectedLanguage: res.detectedLanguage,
                translatedText: res.translatedText,
                translatedLanguage: res.translatedLanguage,
                safety: res.safety,
                isChemistryRound: target === 'chemistry',
                chemistryPrompt: target === 'chemistry' ? chemistryPrompt : undefined,
              },
            }));
            setExpandedTranscripts((prev) => ({ ...prev, [msgId]: true }));
          }
          onNotice(
            target === 'chemistry'
              ? 'Chemistry Check reply transcribed, safety-checked, and sent.'
              : res.translatedText
                ? `Voice letter sent & translated to ${res.translatedLanguage || targetLang}.`
                : 'Voice letter transcribed, safety-checked, and sent.',
            'success'
          );
        } catch (err) {
          onNotice(
            err instanceof Error
              ? err.message
              : 'Sarvam voice letter pipeline unavailable (check SARVAM_API_KEY).',
            'error'
          );
        } finally {
          setProcessingVoiceLetter(false);
        }
      };
      letterRecorderRef.current = recorder;
      recorder.start(200);
      letterElapsedRef.current = 0;
      setRecordingSec(0);
      setIsRecordingLetter(true);
      letterTimerRef.current = window.setInterval(() => {
        letterElapsedRef.current += 1;
        setRecordingSec(letterElapsedRef.current);
        if (letterElapsedRef.current >= MAX_AUDIO_SECONDS) {
          letterRecorderRef.current?.stop();
        }
      }, 1000);
    } catch {
      cleanupLetterRecorder();
      onNotice('Microphone permission is required to send a voice letter.', 'error');
    }
  };

  const cancelVoiceLetterRecording = () => {
    letterCancelRef.current = true;
    if (letterRecorderRef.current && letterRecorderRef.current.state !== 'inactive') {
      letterRecorderRef.current.stop();
    } else {
      cleanupLetterRecorder();
    }
  };

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    setSubmittingExchange(true);
    try {
      if (useFs) {
        await api.moderateText(questionDraft, 'match question');
        await submitMatchQuestionFs(activeMatch.match.id, questionDraft);
      } else {
        const res = await api.submitQuestion(activeMatch.match.id, questionDraft);
        syncMatch(res.match);
      }
      onNotice('Question sent to your match.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not send question.', 'error');
    } finally {
      setSubmittingExchange(false);
    }
  };

  const stopAnswerVoiceRecording = () => {
    answerStreamRef.current?.getTracks().forEach((t) => t.stop());
    answerStreamRef.current = null;
    answerRecorderRef.current = null;
    setAnswerRecording(false);
  };

  /**
   * Record a voice answer for the initial question exchange in place: the clip is
   * uploaded as a question-answer recording, then attached to the pending answer.
   */
  const toggleAnswerVoiceRecording = async () => {
    if (answerRecording) {
      answerRecorderRef.current?.stop();
      return;
    }
    if (!activeMatch?.theirQuestion) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      answerStreamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24_000 }) : new MediaRecorder(stream);
      answerChunksRef.current = [];
      const startedAt = Date.now();
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) answerChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const finalType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(answerChunksRef.current, { type: finalType });
        stopAnswerVoiceRecording();
        const questionText = activeMatch?.theirQuestion ?? 'Match question answer';
        if (blob.size === 0) return;
        if (blob.size > MAX_MEDIA_BYTES) {
          onNotice(
            `This voice answer is ${Math.round(blob.size / 1024)} KB — keep clips under ${Math.round(
              MAX_MEDIA_BYTES / 1024
            )} KB. Record a shorter take and try again.`,
            'error'
          );
          return;
        }
        setProcessingAnswerVoice(true);
        try {
          const dataUrl = await blobToDataUrl(blob);
          const measured = await measureAudioBlob(blob, Math.max(1, (Date.now() - startedAt) / 1000));
          const res = await api.uploadRecording({
            dataUrl,
            kind: 'question-answer',
            promptText: questionText,
            measured,
          });
          setAnswerVoiceId(res.recording.id);
          setAnswerVoiceLabel(questionText);
          onNotice('Voice answer attached — it will be sent with your reply.', 'success');
        } catch (err) {
          onNotice(err instanceof Error ? err.message : 'Could not save the voice answer.', 'error');
        } finally {
          setProcessingAnswerVoice(false);
        }
      };
      answerRecorderRef.current = recorder;
      recorder.start(200);
      setAnswerRecording(true);
    } catch {
      onNotice('Microphone permission is required to record a voice answer.', 'error');
    }
  };

  const handleSubmitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    setSubmittingExchange(true);
    try {
      if (useFs) {
        if (answerText.trim()) {
          await api.moderateText(answerText, 'match answer');
        }
        const res = await submitMatchAnswerFs(activeMatch.match.id, {
          text: answerText,
          voiceRecordingId: answerVoiceId || undefined,
        });
        setAnswerText('');
        setAnswerVoiceId('');
        setAnswerVoiceLabel('');
        onNotice(
          res.unlocked
            ? 'Both answers received — your conversation is now unlocked!'
            : 'Your answer has been saved. Waiting on their answer to unlock chat.',
          res.unlocked ? 'success' : 'info'
        );
      } else {
        const res = await api.submitAnswer(activeMatch.match.id, {
          text: answerText,
          voiceRecordingId: answerVoiceId || undefined,
        });
        syncMatch(res.match);
        setAnswerText('');
        setAnswerVoiceId('');
        setAnswerVoiceLabel('');
        if (res.match.exchangeStatus === 'unlocked') {
          onNotice('Both answers received — your conversation is now unlocked!', 'success');
          await refreshThread(res.match.match.id);
        } else {
          onNotice('Your answer has been saved. Waiting on their answer to unlock chat.', 'info');
        }
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not submit answer.', 'error');
    } finally {
      setSubmittingExchange(false);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch || !composerText.trim() || sending) return;
    setSending(true);
    try {
      if (useFs) {
        await api.moderateText(composerText, 'chat message');
        await sendRealtimeMessageFs(activeMatch.match.id, {
          kind: 'text',
          text: composerText,
        });
      } else {
        const res = await api.sendMessage(activeMatch.match.id, {
          kind: 'text',
          text: composerText,
        });
        setMessages((prev) => [...prev, res.message]);
      }
      setComposerText('');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Message could not be sent.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSendVoiceNote = async () => {
    if (!activeMatch || !selectedVoiceNoteId || sending) return;
    setSending(true);
    try {
      const rec = myRecordings.find((r) => r.id === selectedVoiceNoteId);
      if (useFs) {
        await sendRealtimeMessageFs(activeMatch.match.id, {
          kind: 'voice',
          text: rec?.accompanyingText || rec?.promptText || 'Voice note',
          voiceRecordingId: selectedVoiceNoteId,
          voiceAudioUrl: rec?.audioUrl,
          voiceDurationSec: rec?.measured?.durationSec,
          waveformPeaks: rec?.measured?.waveformPeaks,
        });
      } else {
        const res = await api.sendMessage(activeMatch.match.id, {
          kind: 'voice',
          text: rec?.accompanyingText || rec?.promptText || 'Voice note',
          voiceRecordingId: selectedVoiceNoteId,
        });
        setMessages((prev) => [...prev, res.message]);
      }
      setSelectedVoiceNoteId('');
      setShowVoicePicker(false);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not send voice note.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleMeetInterest = async (consent: boolean) => {
    if (!activeMatch) return;
    try {
      let revealed = false;
      if (useFs) {
        const res = await updateMutualRevealFs(activeMatch.match.id, consent);
        revealed = res.photosRevealed;
      } else {
        const res = await api.setMeetInterest(activeMatch.match.id, consent);
        syncMatch(res.match);
        revealed = res.match.match.meetingInterest.photosRevealed;
      }
      setShowRevealModal(false);
      if (revealed) {
        onNotice('Both of you consented — photographs are now revealed.', 'success');
      } else if (consent) {
        onNotice('Your interest is recorded privately. Photos stay sealed until mutual consent.', 'info');
      } else {
        onNotice('You withdrew your photo-reveal interest.', 'info');
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not update reveal preference.', 'error');
    }
  };

  const handleChronicleUpdate = async (stage: 'continue' | 'date' | 'ended') => {
    if (!activeMatch) return;
    try {
      if (useFs) {
        await updateChronicleStageFs(activeMatch.match.id, stage);
      } else {
        const res = await api.updateChronicle(activeMatch.match.id, stage);
        syncMatch(res.match);
      }
      onNotice(
        stage === 'ended'
          ? 'Connection ended privately without penalty.'
          : `Chronicle updated: ${stage === 'continue' ? 'Chose to continue' : 'Chose to date'}.`,
        'info'
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not update chronicle.', 'error');
    }
  };

  const handleBlock = async () => {
    if (!activeMatch) return;
    try {
      if (useFs) {
        await blockUserFs(activeMatch.partner.id);
      } else {
        await api.blockUser(activeMatch.partner.id);
      }
      onNotice(`Blocked ${activeMatch.partner.displayName}. They can no longer contact you.`, 'info');
      onMatchesChange(matches.filter((m) => m.match.id !== activeMatch.match.id));
      onSelectMatch(null);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not block user.', 'error');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    try {
      if (useFs) {
        await submitReportFs({
          reportedUserId: activeMatch.partner.id,
          matchId: activeMatch.match.id,
          category: reportCategory,
          description: reportDesc,
          messageIds: selectedMessageIds,
          evidenceNote: reportEvidenceNote,
        });
      } else {
        await api.submitReport({
          reportedUserId: activeMatch.partner.id,
          matchId: activeMatch.match.id,
          category: reportCategory,
          description: reportDesc,
          messageIds: selectedMessageIds,
          evidenceNote: reportEvidenceNote,
        });
      }
      setShowReportModal(false);
      setReportDesc('');
      setReportEvidenceNote('');
      setSelectedMessageIds([]);
      onNotice('Private report submitted for moderation review.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not submit report.', 'error');
    }
  };

  // Compute progress stage (Intro -> Chat -> Reveal -> Date) matching UI Components bar
  const activeStageIdx = activeMatch
    ? activeMatch.milestones.some((m) => m.title.toLowerCase().includes('date'))
      ? 3
      : activeMatch.match.meetingInterest.photosRevealed
        ? 2
        : activeMatch.exchangeStatus === 'unlocked'
          ? 1
          : 0
    : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-4 sm:space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-medium sm:text-4xl">Letters &amp; Matches</h1>
        <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
          Exchange one question each before open chat unlocks. Photos reveal only when both of you independently agree.
        </p>
      </div>

      {matches.length === 0 ? (
        <div className="paper-card rounded-[2rem] p-8 sm:p-12 text-center space-y-3">
          <WaxSealEnvelope size={142} className="mx-auto" />
          <h2 className="font-serif text-2xl font-medium">Your letter box is quiet for now</h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Head to The Letters or The Gallery to discover voices. When two people like each other—from either path—exactly one mutual match appears here.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:gap-5 lg:grid-cols-12">
          {/* Match List */}
          <aside
            className={`paper-card overflow-hidden rounded-[2rem] p-3 lg:col-span-4 ${
              mobileShowThread ? 'hidden lg:block' : 'block'
            }`}
          >
            <p className="px-3 pt-2 pb-2 text-xs font-medium text-[var(--text-muted)] tabular-nums">
              {matches.length} {matches.length === 1 ? 'connection' : 'connections'}
            </p>
            <div className="space-y-1">
              {matches.map((m) => {
                const selected = activeMatch?.match.id === m.match.id;
                return (
                  <button
                    key={m.match.id}
                    type="button"
                    onClick={() => {
                      onSelectMatch(m.match.id);
                      setMobileShowThread(true);
                    }}
                    className={`flex min-h-[58px] w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--bg-well)] text-[var(--text-primary)]'
                        : 'hover:bg-[var(--bg-canvas)]/60'
                    }`}
                  >
                    <VintageAvatar avatarId={m.partner.avatarId} size={46} label={m.partner.displayName} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-serif text-base font-medium">
                          {m.partner.displayName}
                        </span>
                        <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                          {m.match.meetingInterest.photosRevealed ? 'Revealed' : m.exchangeStatus === 'unlocked' ? 'Open' : 'Q&A'}
                        </span>
                      </div>
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {m.match.closedAt
                          ? 'Connection ended'
                          : m.exchangeStatus !== 'unlocked'
                            ? EXCHANGE_STATUS_LABELS[m.exchangeStatus]
                            : m.lastMessage?.text || 'Start your first letter…'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Active Conversation / Question Exchange / Chronicle */}
          <section
            className={`paper-card flex h-[calc(100dvh-13.5rem)] min-h-[480px] lg:h-[min(78dvh,780px)] flex-col overflow-hidden rounded-[2rem] lg:col-span-8 ${
              !mobileShowThread ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {!activeMatch ? (
              <div className="flex flex-1 items-center justify-center p-10 text-sm text-[var(--text-secondary)]">
                Select a match to open correspondence.
              </div>
            ) : (
              <>
                {/* Thread Header */}
                <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pt-3.5 pb-3 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => setMobileShowThread(false)}
                        aria-label="Back to matches"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] lg:hidden cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <VintageAvatar avatarId={activeMatch.partner.avatarId} size={42} label={activeMatch.partner.displayName} />
                      <div className="min-w-0">
                        <h2 className="flex items-center gap-1.5 truncate font-serif text-base sm:text-lg font-medium">
                          <span>{activeMatch.partner.displayName}, {activeMatch.partner.age}</span>
                          {partnerOnline && (
                            <span
                              title="Active now"
                              aria-label="Active now"
                              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#6C7058]"
                            />
                          )}
                        </h2>
                        <p className="truncate text-[11px] sm:text-xs text-[var(--text-muted)]">
                          {activeMatch.match.closedAt
                            ? 'Connection closed'
                            : partnerOnline
                              ? `Active · ${EXCHANGE_STATUS_LABELS[activeMatch.exchangeStatus]}`
                              : EXCHANGE_STATUS_LABELS[activeMatch.exchangeStatus]}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeMatch.exchangeStatus === 'unlocked' && !activeMatch.match.closedAt && (
                        <>
                          <button
                            type="button"
                            onClick={handleFetchVoiceCompatibility}
                            className="inline-flex items-center gap-1 rounded-full border border-[#8B8E76]/45 bg-[#8B8E76]/12 px-3 py-1.5 text-xs font-medium text-[#5A5F47] dark:text-[#D5D9C3] hover:bg-[#8B8E76]/20 cursor-pointer"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>
                              {compatByMatch[activeMatch.match.id]
                                ? `${compatByMatch[activeMatch.match.id].score}% Voice`
                                : 'Voice Match'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowChemistry((v) => !v)}
                            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                              showChemistry
                                ? 'border-[#A96B63] bg-[#A96B63]/14 text-[#A96B63]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                            }`}
                          >
                            <Timer className="h-3 w-3" />
                            <span>Chemistry Check</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowAudioControls((v) => !v)}
                            title="Read thread aloud with Sarvam Bulbul TTS"
                            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                              readingThreadAloud || showAudioControls
                                ? 'border-[#684637] bg-[#684637] text-[#FBF1E6]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                            }`}
                          >
                            <Volume2 className="h-3 w-3" />
                            <span>{readingThreadAloud ? 'Reading…' : 'Listen'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowRevealModal(true)}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                              activeMatch.match.meetingInterest.photosRevealed
                                ? 'bg-[#6C7058] text-[#FCF4EC]'
                                : activeMatch.myMeetConsent
                                  ? 'border border-[#A96B63] bg-[#A96B63]/14 text-[#A96B63]'
                                  : 'bg-[#A96B63] text-[#FCF4EC]'
                            }`}
                          >
                            {activeMatch.match.meetingInterest.photosRevealed ? (
                              <Unlock className="h-3.5 w-3.5" />
                            ) : (
                              <Heart className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {activeMatch.match.meetingInterest.photosRevealed
                                ? 'Photos revealed'
                                : activeMatch.myMeetConsent
                                  ? 'Waiting for them'
                                  : "I'd like to meet you."}
                            </span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowChronicle((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>Chronicle</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowReportModal(true)}
                        aria-label="Report user"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[#A96B63]/15 hover:text-[#A96B63] cursor-pointer"
                      >
                        <Flag className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={handleBlock}
                        aria-label="Block user"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[#A96B63]/15 hover:text-[#A96B63] cursor-pointer"
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Horizontal Relationship Stage Bar from UI Components sheet (Intro — Chat — Reveal — Date) */}
                  <div className="mt-3 flex items-center gap-2 px-1">
                    {['Intro', 'Chat', 'Reveal', 'Date'].map((stage, idx) => {
                      const reached = idx <= activeStageIdx;
                      return (
                        <React.Fragment key={stage}>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2.5 w-2.5 rounded-full border transition-colors ${
                                reached
                                  ? 'border-[#684637] bg-[#684637] dark:border-[#C88C83] dark:bg-[#C88C83]'
                                  : 'border-[var(--border-strong)] bg-transparent'
                              }`}
                            />
                            <span
                              className={`text-[10px] font-medium ${
                                reached ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {stage}
                            </span>
                          </div>
                          {idx < 3 && (
                            <span
                              className={`h-[1.5px] flex-1 ${
                                idx < activeStageIdx
                                  ? 'bg-[#684637]/60 dark:bg-[#C88C83]/60'
                                  : 'bg-[var(--border-subtle)]'
                              }`}
                            />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </header>

                {/* Read Thread Aloud Bar (Sarvam Bulbul TTS + Voice Style + Speed) */}
                {showAudioControls && activeMatch.exchangeStatus === 'unlocked' && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-well)]/70 px-4 py-2.5 sm:px-5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--text-primary)]">Bulbul voice:</span>
                      <select
                        value={bulbulVoice}
                        onChange={(e) => saveBulbulVoice(e.target.value)}
                        aria-label="Select Bulbul TTS voice style"
                        className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs"
                      >
                        {BULBUL_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} ({v.tone})
                          </option>
                        ))}
                      </select>
                      <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                        {[0.85, 1, 1.25].map((speed) => (
                          <button
                            key={speed}
                            type="button"
                            onClick={() => saveBulbulPace(speed)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-mono cursor-pointer ${
                              bulbulPace === speed
                                ? 'bg-[#684637] text-[#FBF1E6]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {speed}x
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleReadThreadAloud}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#684637] px-3.5 py-1.5 text-xs font-medium text-[#FBF1E6] cursor-pointer"
                      >
                        {readingThreadAloud ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}
                        <span>{readingThreadAloud ? 'Stop reading' : 'Read This Thread Aloud'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Voice Compatibility Insight Drawer */}
                {showCompatCard && (
                  <div className="border-b border-[var(--border-subtle)] bg-[#8B8E76]/10 px-4 py-3.5 sm:px-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-[#5A5F47] dark:text-[#D5D9C3]">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Sarvam 105B Voice Compatibility</span>
                        </p>
                        {loadingCompat ? (
                          <p className="text-xs text-[var(--text-secondary)]">Comparing spoken rhythms, pacing, and topics…</p>
                        ) : compatByMatch[activeMatch.match.id] ? (
                          (() => {
                            const c = compatByMatch[activeMatch.match.id];
                            return (
                              <>
                                <p className="font-serif text-base font-medium text-[var(--text-primary)]">
                                  {c.score}% Match — “{c.reason}”
                                </p>
                                <div className="flex flex-wrap gap-1.5 text-[11px]">
                                  <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-[var(--text-secondary)]">
                                    Pacing: {c.pacingMatch}
                                  </span>
                                  <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-[var(--text-secondary)]">
                                    Energy: {c.energyMatch}
                                  </span>
                                  {c.highlights.map((h) => (
                                    <span key={h} className="rounded-full border border-[#8B8E76]/40 px-2.5 py-0.5 text-[#5A5F47] dark:text-[#D5D9C3]">
                                      {h}
                                    </span>
                                  ))}
                                </div>
                              </>
                            );
                          })()
                        ) : (
                          <p className="text-xs text-[var(--text-muted)]">
                            Unavailable right now. Configure SARVAM_API_KEY on the server for live Sarvam 105B scoring.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCompatCard(false)}
                        aria-label="Close voice compatibility"
                        className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-well)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* 3-Minute Guided Chemistry Check Exchange */}
                {showChemistry && activeMatch.exchangeStatus === 'unlocked' && !activeMatch.match.closedAt && (
                  <div className="border-b border-[var(--border-subtle)] bg-[#A96B63]/8 px-4 py-4 sm:px-5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-medium text-[#91554D] dark:text-[#F0C7C0]">
                          <Timer className="h-3.5 w-3.5" />
                          <span>3-Minute Guided Chemistry Check</span>
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          Turn-based voice prompt exchange reacting to what {activeMatch.partner.displayName} just said.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-medium tabular-nums text-[var(--text-primary)]">
                          {formatDuration(chemistryTimerSec)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setChemistryTimerRunning((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] cursor-pointer"
                        >
                          {chemistryTimerRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                          <span>{chemistryTimerRunning ? 'Pause' : 'Start'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setChemistryTimerRunning(false);
                            setChemistryTimerSec(180);
                          }}
                          className="rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                    <div className="stationery-inset rounded-2xl p-3 space-y-1">
                      <p className="font-serif text-sm sm:text-base font-medium text-[var(--text-primary)]">
                        “{chemistryPrompt}”
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">{chemistryTip}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={processingVoiceLetter}
                        onClick={() => startVoiceLetterRecording('chemistry')}
                        className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium text-[#FCF4EC] cursor-pointer ${
                          isRecordingLetter && voiceRecordTarget === 'chemistry'
                            ? 'bg-[#684637]'
                            : 'bg-[#A96B63]'
                        }`}
                      >
                        <Mic className="h-3.5 w-3.5" />
                        <span>
                          {isRecordingLetter && voiceRecordTarget === 'chemistry'
                            ? `Stop & send (${formatDuration(recordingSec)})`
                            : 'Record Chemistry Reply'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={chemistryLoading}
                        onClick={handleGetChemistryFollowUp}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3 text-[#A96B63]" />
                        <span>{chemistryLoading ? 'Listening…' : 'Next Sarvam 105B follow-up'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Connection Chronicle Drawer — Exact replica of Phone 8 */}
                {showChronicle && (
                  <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-5 space-y-4">
                    <div className="text-center space-y-1">
                      <ChronicleSprig className="mx-auto" />
                      <h3 className="font-serif text-2xl font-medium">Connection Chronicle</h3>
                      <p className="text-[11px] text-[var(--text-muted)]">Private history · Never public</p>
                    </div>
                    <ol className="relative mx-auto max-w-sm space-y-3.5 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-[1.5px] before:bg-[var(--border-strong)]/55">
                      {activeMatch.milestones.map((ms, idx) => (
                        <li key={ms.id} className="relative flex items-start gap-4 pl-0">
                          <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#A96B63]/40 bg-[#F4DFD5] text-[#A96B63] dark:bg-[#49362F]">
                            {idx === 0 ? (
                              <Heart className="h-3.5 w-3.5 fill-current" />
                            ) : ms.title.toLowerCase().includes('reveal') ? (
                              <Unlock className="h-3.5 w-3.5" />
                            ) : ms.title.toLowerCase().includes('ended') ? (
                              <X className="h-3.5 w-3.5" />
                            ) : (
                              <MessageCircle className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div className="pt-0.5">
                            <p className="text-sm font-medium">{ms.title}</p>
                            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {formatDate(ms.createdAt)}
                              {ms.note ? ` · ${ms.note}` : ''}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                    <p className="text-center font-serif text-xs italic text-[var(--text-muted)]">
                      Some stories stay with us forever. <OutlineHeart className="h-3 w-3 text-[#A96B63]" />
                    </p>
                    {!activeMatch.match.closedAt && (
                      <div className="flex flex-wrap justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleChronicleUpdate('continue')}
                          className="rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs hover:bg-[var(--bg-well)] cursor-pointer"
                        >
                          Chose to continue
                        </button>
                        <button
                          type="button"
                          onClick={() => handleChronicleUpdate('date')}
                          className="inline-flex items-center gap-1 rounded-full bg-[#6C7058] px-3.5 py-1.5 text-xs text-[#FCF4EC] cursor-pointer"
                        >
                          <Calendar className="h-3 w-3" />
                          <span>Chose to date</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleChronicleUpdate('ended')}
                          className="rounded-full border border-[#A96B63]/50 px-3.5 py-1.5 text-xs text-[#A96B63] hover:bg-[#A96B63]/10 cursor-pointer"
                        >
                          End connection (no penalty)
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Mutually Revealed Photos Banner */}
                {activeMatch.match.meetingInterest.photosRevealed && (
                  <div className="grid gap-4 border-b border-[var(--border-subtle)] bg-[#8B8E76]/14 px-6 py-4 sm:grid-cols-2">
                    <div className="flex items-center gap-3">
                      <div className="h-24 w-20 shrink-0 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                        {activeMatch.partnerPhotoUrl ? (
                          <img
                            src={activeMatch.partnerPhotoUrl}
                            alt={`${activeMatch.partner.displayName} revealed photo`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-[10px] text-[var(--text-muted)]">No photo</div>
                        )}
                      </div>
                      <div className="text-xs">
                        <p className="font-serif text-base font-medium">{activeMatch.partner.displayName}</p>
                        <p className="text-[var(--text-secondary)]">Mutually revealed photograph</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="h-24 w-20 shrink-0 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                        {activeMatch.myPhotoUrl ? (
                          <img
                            src={activeMatch.myPhotoUrl}
                            alt="Your revealed photo"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-[10px] text-[var(--text-muted)]">No photo</div>
                        )}
                      </div>
                      <div className="text-xs">
                        <p className="font-serif text-base font-medium">You</p>
                        <p className="text-[var(--text-secondary)]">Shared after mutual consent</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Question Exchange Gate */}
                {activeMatch.exchangeStatus !== 'unlocked' ? (
                  <div className="flex-1 space-y-5 overflow-y-auto bg-[var(--bg-canvas)]/40 p-5 sm:p-6">
                    <div className="stationery-inset rounded-2xl p-4 text-sm">
                      <p className="flex items-center gap-2 font-serif text-lg font-medium">
                        <Lock className="h-4 w-4 text-[#A96B63]" />
                        <span>{EXCHANGE_STATUS_LABELS[activeMatch.exchangeStatus]}</span>
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Messaging is enforced server-side and unlocks only after both people ask one question and submit both answers.
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-4 text-xs">
                      {[
                        { label: 'Your question', done: Boolean(activeMatch.myQuestion) },
                        { label: 'Their question', done: Boolean(activeMatch.theirQuestion) },
                        { label: 'Your answer', done: Boolean(activeMatch.myAnswer) },
                        { label: 'Their answer', done: Boolean(activeMatch.theirAnswer) },
                      ].map((stepItem) => (
                        <div
                          key={stepItem.label}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                            stepItem.done
                              ? 'border-[#6C7058]/50 bg-[#8B8E76]/16 text-[var(--text-primary)]'
                              : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          <Check className={`h-3.5 w-3.5 ${stepItem.done ? 'opacity-100' : 'opacity-25'}`} />
                          <span>{stepItem.label}</span>
                        </div>
                      ))}
                    </div>

                    {!activeMatch.myQuestion ? (
                      <form onSubmit={handleSubmitQuestion} className="paper-card space-y-3 rounded-3xl p-5">
                        <p className="font-serif text-lg font-medium">
                          1. Choose a question for {activeMatch.partner.displayName}
                        </p>
                        <select
                          value={
                            CURATED_PROMPTS.includes(questionDraft) ||
                            CURATED_QUESTIONS.some((q) => q.text === questionDraft)
                              ? questionDraft
                              : '__custom'
                          }
                          onChange={(e) => {
                            if (e.target.value !== '__custom') setQuestionDraft(e.target.value);
                          }}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-xs"
                        >
                          <optgroup label="Curated by category">
                            {CURATED_QUESTIONS.map((q) => (
                              <option key={q.id} value={q.text}>
                                {q.category} — {q.text}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Stationery prompts">
                            {CURATED_PROMPTS.map((p) => (
                              <option key={p} value={p}>{p}</option>
                            ))}
                          </optgroup>
                          <option value="__custom">Custom question</option>
                        </select>
                        <input
                          value={questionDraft}
                          onChange={(e) => setQuestionDraft(e.target.value)}
                          placeholder="Write your own thoughtful question…"
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={submittingExchange}
                            className="rounded-full bg-[#684637] px-5 py-2 text-xs font-medium text-[#FBF1E6] cursor-pointer"
                          >
                            Send question
                          </button>
                          <button
                            type="button"
                            disabled={suggestingQuestion}
                            onClick={handleSuggestQuestion}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-well)] disabled:opacity-50 cursor-pointer"
                          >
                            <Sparkles className="h-3 w-3 text-[#A96B63]" />
                            <span>{suggestingQuestion ? 'Thinking…' : 'Suggest with Sarvam'}</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="stationery-inset rounded-2xl p-4 text-sm">
                        <p className="text-xs text-[var(--text-muted)]">You asked {activeMatch.partner.displayName}:</p>
                        <p className="mt-1 font-serif italic">“{activeMatch.myQuestion}”</p>
                      </div>
                    )}

                    {/* Exact Phone 6 Question Card with wide Chocolate Answer button */}
                    {activeMatch.theirQuestion && !activeMatch.myAnswer && (
                      <form onSubmit={handleSubmitAnswer} className="stationery-inset space-y-3 rounded-3xl p-5">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-[#4E372D] dark:text-[#F3E3D4]">
                          <Heart className="h-3.5 w-3.5 fill-[#A96B63] text-[#A96B63]" />
                          <span>Our new question from {activeMatch.partner.displayName}:</span>
                        </p>
                        <p className="font-serif text-lg font-medium">“{activeMatch.theirQuestion}”</p>
                        <textarea
                          rows={3}
                          value={answerText}
                          onChange={(e) => setAnswerText(e.target.value)}
                          placeholder="Write your answer…"
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm"
                        />
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={processingAnswerVoice}
                              onClick={toggleAnswerVoiceRecording}
                              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                                answerRecording
                                  ? 'bg-[#A96B63] text-[#FCF4EC]'
                                  : 'border border-[var(--border-strong)] hover:bg-[var(--bg-surface-muted)]'
                              }`}
                            >
                              <Mic className="h-3.5 w-3.5" />
                              <span>
                                {processingAnswerVoice
                                  ? 'Saving voice…'
                                  : answerRecording
                                    ? 'Stop & attach voice'
                                    : 'Record voice answer'}
                              </span>
                            </button>
                            {answerVoiceId && !answerRecording && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAnswerVoiceId('');
                                  setAnswerVoiceLabel('');
                                }}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[#A96B63] cursor-pointer"
                              >
                                Remove voice
                              </button>
                            )}
                          </div>
                          {answerRecording && (
                            <p className="text-[11px] text-[#A96B63]">
                              Recording… speak your answer, then tap “Stop & attach voice”.
                            </p>
                          )}
                          {answerVoiceId && !answerRecording && (
                            <p className="text-[11px] text-[#5A5F47] dark:text-[#D5D9C3]">
                              Voice attached: “{answerVoiceLabel}” — it will be sent with your answer.
                            </p>
                          )}
                          <select
                            value={answerVoiceId}
                            onChange={(e) => setAnswerVoiceId(e.target.value)}
                            className="w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                          >
                            <option value="">Optional: attach a saved voice clip instead</option>
                            {myRecordings.map((r) => (
                              <option key={r.id} value={r.id}>{r.promptText}</option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="submit"
                          disabled={submittingExchange}
                          className="w-full rounded-full bg-[#684637] px-5 py-2.5 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] cursor-pointer"
                        >
                          Answer
                        </button>
                      </form>
                    )}
                  </div>
                ) : (
                  /* Unlocked Messaging Stream — Exact Phone 6 aesthetic */
                  <>
                    <div className="flex-1 space-y-3.5 overflow-y-auto bg-[var(--bg-canvas)]/45 p-5">
                      <div className="stationery-inset rounded-3xl p-4 text-xs text-[var(--text-secondary)]">
                        <p className="flex items-center gap-1.5 font-serif text-sm font-medium text-[var(--text-primary)]">
                          <Heart className="h-3.5 w-3.5 fill-[#A96B63] text-[#A96B63]" />
                          <span>Unlocked through shared questions</span>
                        </p>
                        <p className="mt-1.5">
                          <span className="font-medium text-[var(--text-primary)]">{activeMatch.partner.displayName}:</span>{' '}
                          “{activeMatch.theirAnswer?.text || 'Voice answer'}”
                        </p>
                        <p className="mt-1">
                          <span className="font-medium text-[var(--text-primary)]">You:</span>{' '}
                          “{activeMatch.myAnswer?.text || 'Voice answer'}”
                        </p>
                      </div>

                      {loadingThread && (
                        <p className="text-center text-xs text-[var(--text-muted)]">Loading letters…</p>
                      )}

                      {!loadingThread && messages.length === 0 && (
                        <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
                          <MessageCircle className="mx-auto mb-2 h-6 w-6 text-[var(--text-muted)]" />
                          <p>Conversation unlocked. Send the opening letter or a voice note.</p>
                        </div>
                      )}

                      {messages.map((msg) => {
                        const mine = msg.senderId === currentSenderId;
                        const meta = localVoiceMeta[msg.id];
                        const transcript = meta?.transcript || msg.transcript;
                        const detectedLang = meta?.detectedLanguage || msg.detectedLanguage;
                        const preTranslated = meta?.translatedText || msg.translatedText;
                        const translated = translations[msg.id] || preTranslated;
                        const safety = meta?.safety || msg.safety;
                        const isChem = Boolean(meta?.isChemistryRound || msg.isChemistryRound);
                        const chemPrompt = meta?.chemistryPrompt || msg.chemistryPrompt;
                        const showTranscript = Boolean(expandedTranscripts[msg.id]);

                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                          >
                            {isChem && chemPrompt && (
                              <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-[#A96B63]/14 px-2.5 py-0.5 text-[10px] font-medium text-[#91554D] dark:text-[#F0C7C0]">
                                <Timer className="h-2.5 w-2.5" />
                                Chemistry Round: “{chemPrompt}”
                              </span>
                            )}
                            <div
                              style={{
                                backgroundColor: mine ? 'var(--bubble-outgoing)' : 'var(--bubble-incoming)',
                                color: mine ? 'var(--bubble-outgoing-text)' : 'var(--text-primary)',
                              }}
                              className={`max-w-[90%] sm:max-w-[78%] space-y-2 rounded-[1.25rem] px-4 py-2.5 text-sm shadow-xs ${
                                mine ? 'rounded-br-sm' : 'rounded-bl-sm'
                              }`}
                            >
                              {msg.kind === 'voice' && msg.voiceAudioUrl && (
                                <div className="space-y-2">
                                  <AudioPlayer
                                    src={msg.voiceAudioUrl}
                                    sampleSpeechText={transcript || msg.text}
                                    peaks={msg.waveformPeaks}
                                    durationSec={msg.voiceDurationSec}
                                    playbackRate={bulbulPace}
                                    tone={mine ? 'ivory' : 'sage'}
                                    compact
                                  />
                                  <div className="flex flex-wrap items-center gap-2 text-[10px]">
                                    <VoiceSafetyBadge safety={safety} />
                                    {detectedLang && (
                                      <span className="rounded-full bg-current/10 px-2 py-0.5 font-mono opacity-85">
                                        {detectedLang}
                                      </span>
                                    )}
                                    {(transcript || msg.text) && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedTranscripts((prev) => ({
                                            ...prev,
                                            [msg.id]: !prev[msg.id],
                                          }))
                                        }
                                        className="inline-flex items-center gap-0.5 font-medium underline underline-offset-2 opacity-85 hover:opacity-100 cursor-pointer"
                                      >
                                        {showTranscript ? (
                                          <ChevronUp className="h-3 w-3" />
                                        ) : (
                                          <ChevronDown className="h-3 w-3" />
                                        )}
                                        <span>{showTranscript ? 'Hide transcript' : 'Transcript'}</span>
                                      </button>
                                    )}
                                  </div>
                                  {showTranscript && (transcript || msg.text) && (
                                    <p className="border-t border-current/15 pt-1.5 font-serif text-xs italic leading-relaxed opacity-90">
                                      “{transcript || msg.text}”
                                    </p>
                                  )}
                                </div>
                              )}
                              {msg.kind !== 'voice' && msg.text && <p className="leading-relaxed">{msg.text}</p>}
                              {translated && (
                                <div className="border-t border-current/15 pt-1.5 text-xs italic opacity-90">
                                  <span className="mr-1 font-sans text-[10px] font-medium uppercase tracking-wide not-italic opacity-75">
                                    Translated ({meta?.translatedLanguage || msg.translatedLanguage || user.languages[0] || 'English'}):
                                  </span>
                                  {translated}
                                </div>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2.5 px-1">
                              <p className="font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                                {formatTime(msg.createdAt)}
                              </p>
                              {!mine && (transcript || msg.text) && (
                                <>
                                  <button
                                    type="button"
                                    disabled={translatingId === msg.id}
                                    onClick={() => handleTranslateMessage(msg)}
                                    title="Translate with Sarvam Mayura"
                                    className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                  >
                                    <Languages className="h-3 w-3" />
                                    <span>{translatingId === msg.id ? 'Translating…' : 'Translate'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSpeakMessage(msg, true)}
                                    title="Translate & speak via Sarvam Bulbul TTS"
                                    className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#A96B63] hover:text-[#91554D] cursor-pointer"
                                  >
                                    <Volume2 className="h-3 w-3" />
                                    <span>{speakingId === msg.id ? 'Stop' : 'Listen in my language'}</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      <div ref={messagesEndRef} />
                    </div>

                    {/* Voice-First Composer: Microphone primary, text secondary */}
                    {!activeMatch.match.closedAt ? (
                      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2.5">
                        {showVoicePicker && (
                          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--bg-well)] p-2.5 text-xs">
                            <select
                              value={selectedVoiceNoteId}
                              onChange={(e) => setSelectedVoiceNoteId(e.target.value)}
                              className="flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                            >
                              <option value="">Attach from Voice Studio…</option>
                              {myRecordings.map((r) => (
                                <option key={r.id} value={r.id}>{r.promptText}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!selectedVoiceNoteId || sending}
                              onClick={handleSendVoiceNote}
                              className="rounded-full bg-[#A96B63] px-4 py-1.5 text-xs font-medium text-[#FCF4EC] disabled:opacity-45 cursor-pointer"
                            >
                              Send clip
                            </button>
                          </div>
                        )}

                        {isRecordingLetter ? (
                          <div className="flex items-center justify-between gap-3 rounded-full border border-[#A96B63]/45 bg-[#A96B63]/10 px-4 py-2">
                            <div className="flex items-center gap-2.5">
                              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#A96B63]" />
                              <span className="font-mono text-sm font-medium tabular-nums text-[var(--text-primary)]">
                                {formatDuration(recordingSec)} / 1:00
                              </span>
                              <span className="hidden text-xs text-[var(--text-secondary)] sm:inline">
                                Recording voice letter…
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={cancelVoiceLetterRecording}
                                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => startVoiceLetterRecording(voiceRecordTarget)}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#A96B63] px-4 py-1.5 text-xs font-medium text-[#FCF4EC] cursor-pointer"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>Send voice letter</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={processingVoiceLetter}
                              onClick={() => startVoiceLetterRecording('thread')}
                              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#684637] px-5 py-2.5 text-sm font-medium text-[#FBF1E6] shadow-xs hover:bg-[#5A3B2E] disabled:opacity-60 cursor-pointer"
                            >
                              <Mic className="h-4 w-4" />
                              <span>
                                {processingVoiceLetter
                                  ? 'Transcribing & translating with Sarvam…'
                                  : `Tap to record voice letter (up to ${MAX_AUDIO_SECONDS}s)`}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowTextComposer((v) => !v)}
                              title="Write a text letter instead"
                              aria-label="Toggle text composer"
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer ${
                                showTextComposer
                                  ? 'border-[#A96B63] bg-[#A96B63]/14 text-[#A96B63]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-well)] text-[var(--text-secondary)]'
                              }`}
                            >
                              <Keyboard className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowVoicePicker((v) => !v)}
                              title="Attach a saved Voice Studio clip"
                              aria-label="Attach saved voice clip"
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-well)] text-[var(--text-secondary)] cursor-pointer"
                            >
                              <Flower2 className="h-4 w-4 text-[#A96B63]" />
                            </button>
                          </div>
                        )}

                        {showTextComposer && !isRecordingLetter && (
                          <form onSubmit={handleSendText} className="flex items-center gap-2">
                            <input
                              value={composerText}
                              onChange={(e) => setComposerText(e.target.value)}
                              placeholder="Or type a short note…"
                              className="min-w-0 flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-well)] px-4 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={sending || !composerText.trim()}
                              aria-label="Send text message"
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#A96B63] text-[#FCF4EC] shadow-xs disabled:opacity-45 cursor-pointer"
                            >
                              <Send className="h-4 w-4" />
                            </button>
                          </form>
                        )}
                      </div>
                    ) : (
                      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 text-center text-xs text-[var(--text-muted)]">
                        This connection is closed. Ending a connection never penalizes either person.
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* Mutual Photo Reveal Modal — Exact replica of Phone 7 */}
      {showRevealModal && activeMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1F1B]/72 p-4 backdrop-blur-xs"
          onClick={() => setShowRevealModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="paper-card w-full max-w-sm rounded-[2rem] p-7 text-center space-y-5"
          >
            <WaxSealEnvelope size={168} className="mx-auto" />
            <div className="space-y-2">
              <h2 className="font-serif text-3xl font-medium">
                {activeMatch.match.meetingInterest.photosRevealed
                  ? 'Photos Revealed'
                  : 'Reveal Your Photos?'}
              </h2>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                {activeMatch.match.meetingInterest.photosRevealed
                  ? 'Both of you independently consented, so both private photographs are now visible in your conversation.'
                  : activeMatch.myMeetConsent
                    ? `You expressed interest privately. ${activeMatch.partner.displayName} has not consented yet, so neither photo is accessible. You can withdraw anytime before mutual reveal.`
                    : activeMatch.theirMeetConsent
                      ? `${activeMatch.partner.displayName} has also expressed interest in meeting! Confirming now will mutually unlock both photographs for each other.`
                      : `One person’s consent never reveals photographs. Confirming records your private interest; photos unlock only if ${activeMatch.partner.displayName} independently agrees too.`}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 pt-1">
              {!activeMatch.match.meetingInterest.photosRevealed && !activeMatch.myMeetConsent && (
                <button
                  type="button"
                  onClick={() => handleMeetInterest(true)}
                  className="w-full rounded-full bg-[#A96B63] px-6 py-3 text-sm font-medium text-[#FCF4EC] shadow-xs hover:bg-[#91554D] cursor-pointer"
                >
                  Yes, reveal <OutlineHeart className="ml-1 h-4 w-4 -translate-y-0.5" />
                </button>
              )}
              {!activeMatch.match.meetingInterest.photosRevealed && activeMatch.myMeetConsent && (
                <button
                  type="button"
                  onClick={() => handleMeetInterest(false)}
                  className="w-full rounded-full border border-[#A96B63] px-6 py-3 text-sm font-medium text-[#A96B63] cursor-pointer"
                >
                  Withdraw interest
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowRevealModal(false)}
                className="w-full rounded-full border border-[var(--border-strong)] bg-transparent px-6 py-2.5 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-well)] cursor-pointer"
              >
                Maybe later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal from Thread */}
      {showReportModal && activeMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1F1B]/72 p-4 backdrop-blur-xs"
          onClick={() => setShowReportModal(false)}
        >
          <form
            onSubmit={handleSubmitReport}
            onClick={(e) => e.stopPropagation()}
            className="paper-card max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-[2rem] p-6 space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-serif text-2xl font-medium">
                  <ShieldAlert className="h-5 w-5 text-[#A96B63]" />
                  <span>Report {activeMatch.partner.displayName}</span>
                </h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Private report for moderation review. Ending a match or rejecting someone is never grounds for a red card.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Category</span>
              <select
                value={reportCategory}
                onChange={(e) => setReportCategory(e.target.value as ReportCategory)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-sm"
              >
                <option value="harassment">Harassment</option>
                <option value="threats">Threats</option>
                <option value="impersonation">Impersonation</option>
                <option value="deceptive_behaviour">Deceptive behaviour</option>
                <option value="unwanted_contact">Unwanted contact</option>
                <option value="repeated_misuse">Repeated platform misuse</option>
                <option value="other">Other inappropriate behaviour</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">What happened?</span>
              <textarea
                rows={3}
                required
                value={reportDesc}
                onChange={(e) => setReportDesc(e.target.value)}
                placeholder="Describe the behaviour and context clearly…"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-sm"
              />
            </label>

            {messages.length > 0 && (
              <div className="space-y-1 text-xs">
                <span className="text-[var(--text-secondary)]">Reference specific messages (optional)</span>
                <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2">
                  {messages.map((msg) => (
                    <label key={msg.id} className="flex items-start gap-2 p-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedMessageIds.includes(msg.id)}
                        onChange={(e) =>
                          setSelectedMessageIds((prev) =>
                            e.target.checked ? [...prev, msg.id] : prev.filter((id) => id !== msg.id)
                          )
                        }
                        className="mt-0.5 accent-[#A96B63]"
                      />
                      <span className="truncate">{msg.text || 'Voice note'}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Additional evidence note (optional)</span>
              <input
                value={reportEvidenceNote}
                onChange={(e) => setReportEvidenceNote(e.target.value)}
                placeholder="Any extra context for reviewers"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="rounded-full border border-[var(--border-subtle)] px-4 py-2 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#A96B63] px-5 py-2 text-xs font-medium text-[#FCF4EC] cursor-pointer"
              >
                Submit report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
