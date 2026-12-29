import React, { useState } from 'react';
import { Check, Eye, EyeOff, Lock, Plus, Shield, Sparkles, Trash2, Upload } from 'lucide-react';
import type {
  AvatarId,
  Gender,
  ProfileAnswer,
  ProfileQuestion,
  RelationshipIntention,
  VoiceRecording,
} from '../../shared/types.ts';
import {
  COMMUNICATION_PREFS,
  INTEREST_OPTIONS,
  LANGUAGE_OPTIONS,
} from '../../shared/types.ts';
import { api, type SelfUser } from '../lib/api.ts';
import {
  isFirestoreActive,
  removeProfileAnswerMetadata,
  syncProfileAnswerMetadata,
  syncPublicProfile,
} from '../lib/firestoreService.ts';
import { compressImageToDataUrl, MEDIA_LIMIT_HINT } from '../lib/mediaCompress.ts';
import { VintageAvatar } from './Illustrations.tsx';

const AVATAR_OPTIONS: AvatarId[] = ['kitty', 'bunny', 'black-cat', 'planet', 'bow', 'silhouette'];

interface ProfileViewProps {
  user: SelfUser;
  answers: ProfileAnswer[];
  questions: ProfileQuestion[];
  recordings: VoiceRecording[];
  onUserChange: (u: SelfUser) => void;
  onAnswersChange: (a: ProfileAnswer[]) => void;
  onQuestionsChange: (q: ProfileQuestion[]) => void;
  onOpenSafety: () => void;
  onNotice: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function ProfileView({
  user,
  answers,
  questions,
  recordings,
  onUserChange,
  onAnswersChange,
  onQuestionsChange,
  onOpenSafety,
  onNotice,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [locationCity, setLocationCity] = useState(user.locationCity);
  const [bio, setBio] = useState(user.bio);
  const [avatarId, setAvatarId] = useState<AvatarId>(user.avatarId);
  const [languages, setLanguages] = useState<string[]>(user.languages);
  const [interests, setInterests] = useState<string[]>(user.interests);
  const [intentions, setIntentions] = useState<RelationshipIntention[]>(user.intentions);
  const [genderPrefs, setGenderPrefs] = useState<Gender[]>(user.preferences.genderPreferences);
  const [minAge, setMinAge] = useState(user.preferences.minAge);
  const [maxAge, setMaxAge] = useState(user.preferences.maxAge);
  const [showLocation, setShowLocation] = useState(user.preferences.showLocationInDiscovery);
  const [commPrefs, setCommPrefs] = useState<string[]>(user.preferences.communicationPreferences);
  const [questionsToAsk, setQuestionsToAsk] = useState<string[]>(user.questionsToAsk);
  const [newAskQ, setNewAskQ] = useState('');
  const [saving, setSaving] = useState(false);

  // Q&A manager state
  const [selectedQuestionId, setSelectedQuestionId] = useState(questions[0]?.id || '');
  const [customQuestionText, setCustomQuestionText] = useState('');
  const [writtenAnswer, setWrittenAnswer] = useState('');
  const [attachedVoiceId, setAttachedVoiceId] = useState('');
  const [ansVisible, setAnsVisible] = useState(true);
  const [polishingBio, setPolishingBio] = useState(false);

  const handlePolishBio = async () => {
    if (bio.trim().length < 12) {
      onNotice('Write at least a sentence before polishing with Sarvam AI.', 'info');
      return;
    }
    setPolishingBio(true);
    try {
      const res = await api.polishBio({ bio, interests, languages });
      setBio(res.bio);
      onNotice('Bio gently refined with Sarvam 105B. Click Save profile to apply.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Sarvam AI bio polish unavailable.', 'error');
    } finally {
      setPolishingBio(false);
    }
  };

  const toggle = <T extends string>(arr: T[], val: T, setter: (v: T[]) => void) => {
    setter(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      const res = await api.updateProfile({
        displayName,
        locationCity,
        bio,
        avatarId,
        languages,
        interests,
        intentions,
        aiVoiceConsent: true,
        questionsToAsk,
        preferences: {
          ...user.preferences,
          genderPreferences: genderPrefs,
          minAge,
          maxAge,
          showLocationInDiscovery: showLocation,
          communicationPreferences: commPrefs,
        },
      });
      onUserChange(res.user);
      if (isFirestoreActive(res.user)) {
        syncPublicProfile(res.user, recordings, answers).catch(() => undefined);
      }
      onNotice('Profile updated.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to save profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      const res = await api.uploadPrivatePhoto(dataUrl, file.name);
      onUserChange(res.user);
      if (isFirestoreActive(res.user)) {
        syncPublicProfile(res.user, recordings, answers).catch(() => undefined);
      }
      onNotice('Private photo saved. It stays locked until mutual reveal.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Photo upload failed.', 'error');
    }
  };

  const handleAddCustomQuestion = async () => {
    const clean = customQuestionText.trim();
    if (clean.length < 6) return;
    try {
      const res = await api.createQuestion(clean);
      onQuestionsChange([...questions, res.question]);
      setSelectedQuestionId(res.question.id);
      setCustomQuestionText('');
      onNotice('Custom question added.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not add question.', 'error');
    }
  };

  const handleSaveAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    const qObj = questions.find((q) => q.id === selectedQuestionId);
    if (!qObj) return;
    try {
      const res = await api.saveAnswer({
        questionId: qObj.id,
        questionText: qObj.text,
        writtenAnswer,
        voiceRecordingId: attachedVoiceId || undefined,
        visibleInDiscovery: ansVisible,
      });
      const nextAnswers = [res.answer, ...answers.filter((a) => a.id !== res.answer.id)];
      onAnswersChange(nextAnswers);
      if (isFirestoreActive(user)) {
        syncProfileAnswerMetadata(res.answer).catch(() => undefined);
        syncPublicProfile(user, recordings, nextAnswers).catch(() => undefined);
      }
      setWrittenAnswer('');
      setAttachedVoiceId('');
      onNotice('Answer saved to your correspondence card.', 'success');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not save answer.', 'error');
    }
  };

  const handleToggleAnswerVis = async (ans: ProfileAnswer) => {
    try {
      const res = await api.saveAnswer({
        id: ans.id,
        questionId: ans.questionId,
        questionText: ans.questionText,
        writtenAnswer: ans.writtenAnswer,
        voiceRecordingId: ans.voiceRecordingId,
        visibleInDiscovery: !ans.visibleInDiscovery,
      });
      const nextAnswers = answers.map((a) => (a.id === ans.id ? res.answer : a));
      onAnswersChange(nextAnswers);
      if (isFirestoreActive(user)) {
        syncProfileAnswerMetadata(res.answer).catch(() => undefined);
        syncPublicProfile(user, recordings, nextAnswers).catch(() => undefined);
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not update visibility.', 'error');
    }
  };

  const handleDeleteAnswer = async (id: string) => {
    try {
      await api.deleteAnswer(id);
      const nextAnswers = answers.filter((a) => a.id !== id);
      onAnswersChange(nextAnswers);
      if (isFirestoreActive(user)) {
        removeProfileAnswerMetadata(id).catch(() => undefined);
        syncPublicProfile(user, recordings, nextAnswers).catch(() => undefined);
      }
      onNotice('Answer deleted.', 'info');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Could not delete answer.', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-5xl xl:max-w-6xl space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <VintageAvatar avatarId={avatarId} size={64} label={displayName} />
          <div className="min-w-0">
            <h1 className="truncate font-serif text-2xl font-medium sm:text-3xl">{user.displayName}</h1>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {user.age} · {user.isDemo ? 'Demo account' : user.email} · Profile {user.profileCompletion}% complete
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSafety}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[var(--border-strong)] px-4 py-2 text-xs font-medium whitespace-nowrap hover:bg-[var(--bg-surface-muted)] cursor-pointer"
        >
          <Shield className="h-3.5 w-3.5 text-[#A96B63]" />
          <span>Safety & Red Card policy</span>
        </button>
      </div>

      {/* Private Photo Vault & Avatar */}
      <section className="paper-card rounded-3xl p-4 sm:p-6 lg:p-8 space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="font-serif text-xl font-medium">Discovery avatar</h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Shown in Letters and The Gallery while your photo remains sealed.
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {AVATAR_OPTIONS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAvatarId(a)}
                  className={`rounded-2xl border p-2 cursor-pointer ${
                    avatarId === a
                      ? 'border-[#A96B63] bg-[#A96B63]/14'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                  }`}
                >
                  <VintageAvatar avatarId={a} size={46} label={a} />
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-start gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4">
            <div className="h-24 w-20 shrink-0 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] flex items-center justify-center">
              {user.privatePhotoUrl ? (
                <img
                  src={`${user.privatePhotoUrl}?t=${encodeURIComponent(user.profileCompletion)}`}
                  alt="Your private profile preview"
                  className="h-full w-full object-cover"
                />
              ) : (
                <Lock className="h-5 w-5 text-[var(--text-muted)]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Lock className="h-3.5 w-3.5 text-[#A96B63]" />
                Private photograph
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                Only visible to you and a match after both people independently choose “I’d like to meet you.”
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{MEDIA_LIMIT_HINT.photo}</p>
              <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-surface-muted)]">
                <Upload className="h-3.5 w-3.5" />
                <span>{user.hasPrivatePhoto ? 'Replace photo' : 'Upload photo'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handlePhotoUpload} />
              </label>
            </div>
          </div>
        </div>

        <div className="grid gap-4 border-t border-[var(--border-subtle)] pt-6 sm:grid-cols-2">
          <label className="block space-y-1 text-sm">
            <span className="text-xs text-[var(--text-secondary)]">Display name</span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-xs text-[var(--text-secondary)]">City</span>
            <input
              value={locationCity}
              onChange={(e) => setLocationCity(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </label>
          <div className="space-y-1.5 text-sm sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--text-secondary)]">Written biography</span>
              <button
                type="button"
                disabled={polishingBio}
                onClick={handlePolishBio}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-well)] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3 w-3 text-[#A96B63]" />
                <span>{polishingBio ? 'Polishing…' : 'Polish with Sarvam'}</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Spoken languages</p>
            <div className="flex flex-wrap gap-2">
              {LANGUAGE_OPTIONS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => toggle(languages, l, setLanguages)}
                  className={`rounded-full border px-3 py-1 text-xs cursor-pointer ${
                    languages.includes(l)
                      ? 'border-[#4E372D] bg-[#4E372D] text-[#FBF1E6]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 text-[var(--text-secondary)]'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Interests</p>
            <div className="flex flex-wrap gap-2">
              {INTEREST_OPTIONS.map((i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => toggle(interests, i, setInterests)}
                  className={`rounded-full border px-3 py-1 text-xs cursor-pointer ${
                    interests.includes(i)
                      ? 'border-[#6C7058] bg-[#6C7058] text-[#FCF4EC]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 text-[var(--text-secondary)]'
                  }`}
                >
                  {i}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Relationship intentions &amp; preferences</p>
            <div className="flex flex-wrap gap-2">
              {(['long-term', 'thoughtful-dating', 'pen-pal-to-more', 'friendship-first'] as RelationshipIntention[]).map((it) => (
                <button
                  key={it}
                  type="button"
                  onClick={() => toggle(intentions, it, setIntentions)}
                  className={`rounded-full border px-3 py-1 text-xs capitalize cursor-pointer ${
                    intentions.includes(it)
                      ? 'border-[#A96B63] bg-[#A96B63] text-[#FCF4EC]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 text-[var(--text-secondary)]'
                  }`}
                >
                  {it.replace(/-/g, ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Min age preference</span>
              <input
                type="number"
                min={18}
                max={90}
                value={minAge}
                onChange={(e) => setMinAge(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Max age preference</span>
              <input
                type="number"
                min={18}
                max={99}
                value={maxAge}
                onChange={(e) => setMaxAge(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <div>
              <p className="mb-1 text-xs text-[var(--text-secondary)]">Open to meeting</p>
              <div className="flex flex-wrap gap-1.5">
                {(['woman', 'man', 'non-binary', 'other'] as Gender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => toggle(genderPrefs, g, setGenderPrefs)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] capitalize cursor-pointer ${
                      genderPrefs.includes(g)
                        ? 'border-[#4E372D] bg-[#4E372D] text-[#FBF1E6]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 text-[var(--text-secondary)]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Communication style</p>
            <div className="flex flex-wrap gap-2">
              {COMMUNICATION_PREFS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggle(commPrefs, c, setCommPrefs)}
                  className={`rounded-full border px-3 py-1 text-xs cursor-pointer ${
                    commPrefs.includes(c)
                      ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Questions I want to ask a potential match</p>
            <div className="space-y-2">
              {questionsToAsk.map((q, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                  <span>{q}</span>
                  <button
                    type="button"
                    onClick={() => setQuestionsToAsk(questionsToAsk.filter((_, i) => i !== idx))}
                    className="text-[var(--text-muted)] hover:text-[#A96B63] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  value={newAskQ}
                  onChange={(e) => setNewAskQ(e.target.value)}
                  placeholder="Add a question for your Gallery card…"
                  className="flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (newAskQ.trim().length >= 5) {
                      setQuestionsToAsk([...questionsToAsk, newAskQ.trim()]);
                      setNewAskQ('');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] px-4 py-2 text-xs cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-2 text-xs text-[var(--text-secondary)]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={showLocation} onChange={(e) => setShowLocation(e.target.checked)} className="accent-[#A96B63]" />
              <span>Display my city name on discovery cards</span>
            </label>
            <p className="text-xs text-[var(--text-muted)]">
              Sarvam AI voice transcription, Prism safety checks, and communication tagging are required across Choi Milo.
            </p>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveProfile}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--text-primary)] px-6 py-2.5 text-sm font-medium text-[var(--bg-canvas)] disabled:opacity-50 cursor-pointer"
          >
            <Check className="h-4 w-4" />
            <span>{saving ? 'Saving…' : 'Save profile'}</span>
          </button>
        </div>
      </section>

      {/* Profile Questions & Answers Manager */}
      <section className="paper-card rounded-3xl p-6 sm:p-8 space-y-5">
        <div>
          <h2 className="font-serif text-2xl font-medium">Profile questions & answers</h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Choose which answers appear in discovery, pair written notes with voice clips, or create your own prompt.
          </p>
        </div>

        <form onSubmit={handleSaveAnswer} className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Choose prompt</span>
              <select
                value={selectedQuestionId}
                onChange={(e) => setSelectedQuestionId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
              >
                {questions.map((q) => (
                  <option key={q.id} value={q.id}>{q.text}</option>
                ))}
              </select>
            </label>
            <div className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Or add your own question</span>
              <div className="flex gap-2">
                <input
                  value={customQuestionText}
                  onChange={(e) => setCustomQuestionText(e.target.value)}
                  placeholder="Write a custom prompt…"
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddCustomQuestion}
                  className="rounded-xl border border-[var(--border-strong)] px-3 py-2 text-xs font-medium cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>
          </div>

          <textarea
            rows={2}
            value={writtenAnswer}
            onChange={(e) => setWrittenAnswer(e.target.value)}
            placeholder="Write your answer…"
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={attachedVoiceId}
                onChange={(e) => setAttachedVoiceId(e.target.value)}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
              >
                <option value="">No voice clip attached</option>
                {recordings.map((r) => (
                  <option key={r.id} value={r.id}>{r.promptText}</option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input type="checkbox" checked={ansVisible} onChange={(e) => setAnsVisible(e.target.checked)} className="accent-[#A96B63]" />
                <span>Visible in discovery</span>
              </label>
            </div>
            <button
              type="submit"
              className="rounded-full bg-[#A96B63] px-5 py-2 text-xs font-medium text-[#FCF4EC] cursor-pointer"
            >
              Save answer
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {answers.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No answers added yet.</p>
          ) : (
            answers.map((ans) => (
              <div key={ans.id} className="flex items-start justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-serif text-base font-medium">{ans.questionText}</p>
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">{ans.writtenAnswer}</p>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {ans.visibleInDiscovery ? 'Visible in discovery' : 'Hidden from discovery'}
                    {ans.voiceRecordingId ? ' · Voice clip attached' : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={ans.visibleInDiscovery ? 'Hide answer' : 'Show answer'}
                    onClick={() => handleToggleAnswerVis(ans)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                  >
                    {ans.visibleInDiscovery ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete answer"
                    onClick={() => handleDeleteAnswer(ans.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[#A96B63]/15 hover:text-[#A96B63] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
