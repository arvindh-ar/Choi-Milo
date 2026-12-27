import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Lock, Moon, Sun, Upload } from 'lucide-react';
import type {
  AvatarId,
  Gender,
  RelationshipIntention,
} from '../../shared/types.ts';
import {
  COMMUNICATION_PREFS,
  INTEREST_OPTIONS,
  LANGUAGE_OPTIONS,
} from '../../shared/types.ts';
import { api, type DemoPersonaSummary, type SelfUser } from '../lib/api.ts';
import { blobToDataUrl } from '../lib/audio.ts';
import { BotanicalCorner, BotanicalDivider, MiloSticker, VintageAvatar } from './Illustrations.tsx';

const AVATAR_IDS: { id: AvatarId; label: string }[] = [
  { id: 'kitty', label: 'Cream Kitty' },
  { id: 'bunny', label: 'Gentle Bunny' },
  { id: 'black-cat', label: 'Midnight Cat' },
  { id: 'planet', label: 'Ringed Planet' },
  { id: 'bow', label: 'Velvet Bow' },
  { id: 'silhouette', label: 'Silhouette' },
];

const INTENTION_LABELS: { id: RelationshipIntention; label: string }[] = [
  { id: 'long-term', label: 'Long-term relationship' },
  { id: 'thoughtful-dating', label: 'Thoughtful dating' },
  { id: 'pen-pal-to-more', label: 'Pen-pal to more' },
  { id: 'friendship-first', label: 'Friendship first' },
];

interface OnboardingViewProps {
  demoPersonas: DemoPersonaSummary[];
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (user: SelfUser) => void;
}

export function OnboardingView({
  demoPersonas,
  darkMode,
  onToggleTheme,
  onAuthenticated,
}: OnboardingViewProps) {
  const [mode, setMode] = useState<'welcome' | 'login' | 'signup' | 'demo'>('welcome');
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('2000-01-15');
  const [gender, setGender] = useState<Gender>('woman');
  const [locationCity, setLocationCity] = useState('');
  const [showLocation, setShowLocation] = useState(true);
  const [genderPrefs, setGenderPrefs] = useState<Gender[]>(['man', 'woman', 'non-binary']);
  const [minAge, setMinAge] = useState(20);
  const [maxAge, setMaxAge] = useState(35);
  const [maxDistanceKm, setMaxDistanceKm] = useState(500);
  const [languages, setLanguages] = useState<string[]>(['English']);
  const [intentions, setIntentions] = useState<RelationshipIntention[]>(['thoughtful-dating']);
  const [interests, setInterests] = useState<string[]>(['Bookstores', 'Rainy Cafés']);
  const [commPrefs, setCommPrefs] = useState<string[]>(['Warm & reflective']);
  const [bio, setBio] = useState('');
  const [avatarId, setAvatarId] = useState<AvatarId>('kitty');
  const [privatePhotoDataUrl, setPrivatePhotoDataUrl] = useState<string | null>(null);
  const [aiVoiceConsent, setAiVoiceConsent] = useState(false);

  const toggleItem = <T extends string>(list: T[], item: T, setter: (v: T[]) => void) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const handleDemoSelect = async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.loginDemo(userId);
      onAuthenticated(res.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not enter demo mode.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.login(loginEmail, loginPassword);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.signup({
        email,
        password,
        displayName,
        dateOfBirth,
        ageConfirmed18Plus: ageConfirmed,
        gender,
        locationCity: locationCity || 'Somewhere',
        languages,
        intentions,
        interests,
        bio,
        avatarId,
        aiVoiceConsent,
        preferences: {
          genderPreferences: genderPrefs,
          minAge,
          maxAge,
          maxDistanceKm,
          showLocationInDiscovery: showLocation,
          communicationPreferences: commPrefs,
        },
      });
      if (privatePhotoDataUrl) {
        await api.uploadPrivatePhoto(privatePhotoDataUrl, 'Private onboarding photograph');
      }
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setError('Private photo must be under 3 MB.');
      return;
    }
    try {
      const dataUrl = await blobToDataUrl(file);
      setPrivatePhotoDataUrl(dataUrl);
      setError(null);
    } catch {
      setError('Could not read the selected image.');
    }
  };

  const completionPct = Math.round((step / 4) * 100);

  return (
    <div className="safe-pt safe-pb min-h-[100dvh] px-3 py-4 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 pb-4 sm:pb-6">
        <span className="truncate font-serif text-xl sm:text-2xl font-medium italic tracking-tight text-[var(--text-primary)]">
          Choi Milo
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle light or dark mode"
          className="flex shrink-0 items-center gap-1.5 sm:gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
        >
          {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span>{darkMode ? 'Ivory mode' : 'Charcoal mode'}</span>
        </button>
      </div>

      <div className="mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] border border-[var(--border-strong)]/60 bg-[var(--bg-surface)] shadow-[var(--shadow-card)] lg:grid-cols-12 items-stretch">
        {/* Left Cozy Night-Library Panel — Exact replica of Phone 1 from the Choi Milo design sheet */}
        <div className="relative flex flex-col justify-between overflow-hidden bg-[#352722] text-[#F5E5D6] lg:col-span-5">
          {/* Top Arched Moon Window & Hanging Lantern */}
          <div className="relative w-full">
            <img
              src="/assets/choi-milo/hero_library_top.png"
              alt="Moonlit arched library window with a warm hanging lantern"
              referrerPolicy="no-referrer"
              className="block h-44 sm:h-52 lg:h-56 w-full object-cover object-top"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#352722] to-transparent" />
          </div>

          {/* Centered Brand Lockup */}
          <div className="relative z-10 px-6 py-4 text-center sm:px-10">
            <h1 className="font-serif text-5xl sm:text-[3.4rem] leading-none font-normal italic tracking-tight text-[#F5E5D6]">
              Choi Milo
            </h1>
            <p className="mt-3 text-sm tracking-wide text-[#DFC8B3]">
              Letters. Voices. Real Connections.
            </p>
            <p className="mx-auto mt-2.5 max-w-xs font-serif text-xs italic text-[#C5AC96]">
              Hear the person. Know the soul. Reveal the face.
            </p>
          </div>

          {/* Bottom Sleeping Cat on Books & Candle */}
          <div className="relative mt-auto w-full">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-[#352722] to-transparent" />
            <img
              src="/assets/choi-milo/hero_library_cat.png"
              alt="Sleeping white kitten curled on vintage books beside a glowing candle"
              referrerPolicy="no-referrer"
              className="block h-36 sm:h-40 w-full object-cover object-center"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#261B17] via-[#261B17]/80 to-transparent" />
            <div className="absolute inset-x-6 bottom-5 z-10 flex flex-col items-center gap-2 sm:inset-x-10">
              <button
                type="button"
                onClick={() => { setError(null); setMode('signup'); setStep(1); }}
                className="w-full max-w-[260px] rounded-full bg-[#F3E2D2] px-6 py-2.5 text-sm font-medium text-[#3E2B24] shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
              >
                Get Started
              </button>
              <button
                type="button"
                onClick={() => { setError(null); setMode('login'); }}
                className="text-xs font-medium text-[#EBD7C5] underline-offset-4 hover:underline cursor-pointer"
              >
                Log In
              </button>
            </div>
          </div>
        </div>

        {/* Right Interactive Entry / Stationery Panel */}
        <div className="relative flex flex-col justify-center overflow-hidden p-6 sm:p-10 lg:col-span-7 lg:p-12">
          {/* Subtle botanical corner decoration from sheet */}
          <BotanicalCorner
            variant="left"
            className="absolute bottom-0 left-0 h-24 w-auto opacity-65 sm:h-32"
          />

          <div className="relative z-10">
            {error && (
              <div
                role="alert"
                className="mb-5 rounded-2xl border border-[#A96B63]/45 bg-[#A96B63]/12 px-4 py-3 text-sm text-[var(--text-primary)]"
              >
                {error}
              </div>
            )}

            {mode === 'welcome' && (
              <div className="mx-auto w-full max-w-md space-y-6">
                <div className="flex flex-col items-center text-center sm:items-start sm:text-left">
                  <div className="mb-4 flex items-center gap-4">
                    <img
                      src="/assets/choi-milo/hero_corner_left.png"
                      alt="Moonlit arched window and wax-sealed envelope with lilies"
                      referrerPolicy="no-referrer"
                      className="h-24 w-auto rounded-2xl border border-[var(--border-subtle)] object-cover shadow-xs sm:h-28"
                    />
                    <div className="text-left">
                      <h2 className="font-serif text-3xl leading-tight font-medium text-[var(--text-primary)]">
                        Step into the reading room
                      </h2>
                      <p className="mt-1 font-serif text-xs italic text-[var(--text-muted)]">
                        Good things take time.
                      </p>
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                    Discover people through voice introductions, thoughtful answers, and letters. Photographs stay sealed until both of you independently agree.
                  </p>
                </div>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => { setError(null); setMode('signup'); setStep(1); }}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-[#4E372D] px-6 py-3.5 text-sm font-medium text-[#FBF1E6] shadow-xs transition-transform hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
                  >
                    <span>Get Started</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setError(null); setMode('login'); }}
                    className="flex w-full items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)]/45 px-6 py-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]/70 cursor-pointer"
                  >
                    Log In
                  </button>
                </div>

                <div className="flex justify-center">
                  <BotanicalDivider className="text-[var(--text-muted)]" />
                </div>

                <div className="relative rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-well)]/80 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-serif text-lg font-medium">Prototype Demo Mode</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                        Switch between seeded demo personas to test matching, question exchange, and mutual photo reveal end to end.
                      </p>
                    </div>
                    <MiloSticker kind="sleeping-cat" size={52} className="hidden shrink-0 sm:block" />
                  </div>
                  <button
                    type="button"
                    onClick={() => { setError(null); setMode('demo'); }}
                    className="mt-3.5 w-full rounded-full bg-[#A96B63] px-5 py-2.5 text-sm font-medium text-[#FCF4EC] shadow-xs hover:bg-[#91554D] transition-colors cursor-pointer"
                  >
                    Enter Demo Mode
                  </button>
                </div>
              </div>
            )}

            {mode === 'demo' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-serif text-2xl font-medium">Choose a demo persona</h2>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Demo data only — Aanya and Rohan can match immediately (Rohan has already liked Aanya via Letters).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMode('welcome')}
                    className="rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                  >
                    Back
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {demoPersonas.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleDemoSelect(p.id)}
                      className="flex items-center gap-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3.5 text-left transition-colors hover:border-[#A96B63] hover:bg-[var(--bg-surface-muted)]/60 disabled:opacity-50 cursor-pointer"
                    >
                      <VintageAvatar avatarId={p.avatarId} size={52} label={p.displayName} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-serif text-base font-medium">
                            {p.displayName}
                          </span>
                          {p.role === 'user' && (
                            <span className="text-xs text-[var(--text-muted)] tabular-nums">{p.age}</span>
                          )}
                        </div>
                        <p className="truncate text-xs text-[var(--text-secondary)]">{p.shortTag}</p>
                        <p className="mt-0.5 text-[11px] text-[#A96B63]">
                          {p.role === 'moderator' ? 'Demo moderator' : 'Demo account'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="mx-auto w-full max-w-md space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-serif text-2xl font-medium">Welcome back</h2>
                  <button
                    type="button"
                    onClick={() => setMode('welcome')}
                    className="text-xs font-medium text-[var(--text-secondary)] hover:underline cursor-pointer"
                  >
                    Back
                  </button>
                </div>
                <label className="block space-y-1.5 text-sm">
                  <span className="text-[var(--text-secondary)]">Email</span>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                    placeholder="you@example.com"
                  />
                </label>
                <label className="block space-y-1.5 text-sm">
                  <span className="text-[var(--text-secondary)]">Password</span>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-[#4E372D] px-6 py-3 text-sm font-medium text-[#FBF1E6] disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Signing in…' : 'Sign In'}
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-serif text-2xl font-medium">Create your correspondence card</h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                      Step {step} of 4 · {completionPct}% complete
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMode('welcome')}
                    className="text-xs text-[var(--text-secondary)] hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                {/* Stage progress line matching sheet */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                  <div
                    className="h-full rounded-full bg-[#A96B63] transition-all duration-300"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>

                {step === 1 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-1 text-sm sm:col-span-2">
                      <span className="text-[var(--text-secondary)]">Display name</span>
                      <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="How matches should greet you"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="text-[var(--text-secondary)]">Email</span>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="text-[var(--text-secondary)]">Password (8+ characters)</span>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="text-[var(--text-secondary)]">Date of birth</span>
                      <input
                        type="date"
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="text-[var(--text-secondary)]">Gender (explicit choice)</span>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value as Gender)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                      >
                        <option value="woman">Woman</option>
                        <option value="man">Man</option>
                        <option value="non-binary">Non-binary</option>
                        <option value="other">Other / prefer to describe</option>
                      </select>
                    </label>
                    <label className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 p-3 text-xs sm:col-span-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ageConfirmed}
                        onChange={(e) => setAgeConfirmed(e.target.checked)}
                        className="mt-0.5 accent-[#A96B63]"
                      />
                      <span>I confirm that I am 18 years of age or older. Choi Milo never infers gender, sexuality, or identity from audio.</span>
                    </label>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4 text-sm">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block space-y-1">
                        <span className="text-[var(--text-secondary)]">Location (city)</span>
                        <input
                          value={locationCity}
                          onChange={(e) => setLocationCity(e.target.value)}
                          placeholder="e.g. Bengaluru"
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[var(--text-secondary)]">Discovery distance (km)</span>
                        <input
                          type="number"
                          min={5}
                          max={5000}
                          value={maxDistanceKm}
                          onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm tabular-nums"
                        />
                      </label>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showLocation}
                        onChange={(e) => setShowLocation(e.target.checked)}
                        className="accent-[#A96B63]"
                      />
                      <span>Show my city name in discovery cards</span>
                    </label>

                    <div>
                      <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Who would you like to meet?</p>
                      <div className="flex flex-wrap gap-2">
                        {(['woman', 'man', 'non-binary', 'other'] as Gender[]).map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => toggleItem(genderPrefs, g, setGenderPrefs)}
                            className={`rounded-full border px-3.5 py-1.5 text-xs capitalize transition-colors cursor-pointer ${
                              genderPrefs.includes(g)
                                ? 'border-[#4E372D] bg-[#4E372D] text-[#FBF1E6]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                            }`}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs text-[var(--text-secondary)]">Min age</span>
                        <input
                          type="number"
                          min={18}
                          max={90}
                          value={minAge}
                          onChange={(e) => setMinAge(Number(e.target.value))}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-sm tabular-nums"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-[var(--text-secondary)]">Max age</span>
                        <input
                          type="number"
                          min={18}
                          max={99}
                          value={maxAge}
                          onChange={(e) => setMaxAge(Number(e.target.value))}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-sm tabular-nums"
                        />
                      </label>
                    </div>

                    <div>
                      <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Relationship intentions</p>
                      <div className="flex flex-wrap gap-2">
                        {INTENTION_LABELS.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleItem(intentions, item.id, setIntentions)}
                            className={`rounded-full border px-3.5 py-1.5 text-xs transition-colors cursor-pointer ${
                              intentions.includes(item.id)
                                ? 'border-[#A96B63] bg-[#A96B63] text-[#FCF4EC]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-4">
                    <div>
                      <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Spoken languages</p>
                      <div className="flex flex-wrap gap-2">
                        {LANGUAGE_OPTIONS.map((lang) => (
                          <button
                            key={lang}
                            type="button"
                            onClick={() => toggleItem(languages, lang, setLanguages)}
                            className={`rounded-full border px-3 py-1.5 text-xs cursor-pointer ${
                              languages.includes(lang)
                                ? 'border-[#4E372D] bg-[#4E372D] text-[#FBF1E6]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                            }`}
                          >
                            {lang}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Interests</p>
                      <div className="flex flex-wrap gap-2">
                        {INTEREST_OPTIONS.map((interest) => (
                          <button
                            key={interest}
                            type="button"
                            onClick={() => toggleItem(interests, interest, setInterests)}
                            className={`rounded-full border px-3 py-1.5 text-xs cursor-pointer ${
                              interests.includes(interest)
                                ? 'border-[#6C7058] bg-[#6C7058] text-[#FCF4EC]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                            }`}
                          >
                            {interest}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Communication style preferences</p>
                      <div className="flex flex-wrap gap-2">
                        {COMMUNICATION_PREFS.map((pref) => (
                          <button
                            key={pref}
                            type="button"
                            onClick={() => toggleItem(commPrefs, pref, setCommPrefs)}
                            className={`rounded-full border px-3 py-1.5 text-xs cursor-pointer ${
                              commPrefs.includes(pref)
                                ? 'border-[#A96B63] bg-[#A96B63] text-[#FCF4EC]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                            }`}
                          >
                            {pref}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="block space-y-1 text-sm">
                      <span className="text-xs text-[var(--text-secondary)]">Short written biography</span>
                      <textarea
                        rows={3}
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        placeholder="Write a few sentences like the opening of a letter…"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-4">
                    <div>
                      <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">Choose your discovery avatar</p>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {AVATAR_IDS.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setAvatarId(a.id)}
                            className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl border p-1.5 sm:p-2 cursor-pointer ${
                              avatarId === a.id
                                ? 'border-[#A96B63] bg-[#A96B63]/14'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70'
                            }`}
                          >
                            <VintageAvatar avatarId={a.id} size={44} label={a.label} />
                            <span className="max-w-full truncate text-[10px] text-[var(--text-secondary)] whitespace-nowrap">{a.label.split(' ')[1] || a.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/65 p-4">
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
                        <div>
                          <p className="flex items-center gap-1.5 text-sm font-medium">
                            <Lock className="h-3.5 w-3.5 text-[#A96B63]" />
                            Private profile photograph (optional)
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                            Stored privately on the server and never sent in discovery or pre-reveal responses. Only revealed after mutual consent.
                          </p>
                        </div>
                        <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--bg-surface-muted)]">
                          <Upload className="h-3.5 w-3.5" />
                          <span>{privatePhotoDataUrl ? 'Replace' : 'Upload'}</span>
                          <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handlePhotoFile} />
                        </label>
                      </div>
                      {privatePhotoDataUrl && (
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--accent-sage)]">
                          <Check className="h-3.5 w-3.5" />
                          Photo attached privately (locked until mutual reveal).
                        </p>
                      )}
                    </div>

                    <label className="flex items-start gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/65 p-4 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={aiVoiceConsent}
                        onChange={(e) => setAiVoiceConsent(e.target.checked)}
                        className="mt-0.5 accent-[#A96B63]"
                      />
                      <span className="leading-relaxed text-[var(--text-secondary)]">
                        I consent to optional server-side Sarvam AI processing (Saaras v3 transcription, optional Prism safety check, and 105B communication-style tagging) when I press Analyze on a recording in Voice Studio. I can withdraw consent and edit or delete tags anytime.
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={step === 1}
                    onClick={() => setStep((s) => Math.max(1, s - 1))}
                    className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] px-4 py-2.5 text-xs font-medium disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Previous</span>
                  </button>
                  {step < 4 ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (step === 1 && (!displayName.trim() || !email.includes('@') || password.length < 8 || !ageConfirmed)) {
                          setError('Please complete name, email, 8+ char password, and the 18+ confirmation.');
                          return;
                        }
                        setError(null);
                        setStep((s) => s + 1);
                      }}
                      className="flex items-center gap-1.5 rounded-full bg-[#4E372D] px-6 py-2.5 text-xs font-medium text-[#FBF1E6] cursor-pointer"
                    >
                      <span>Continue</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSignup}
                      className="flex items-center gap-1.5 rounded-full bg-[#A96B63] px-6 py-2.5 text-xs font-medium text-[#FCF4EC] disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{busy ? 'Creating…' : 'Complete setup'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
