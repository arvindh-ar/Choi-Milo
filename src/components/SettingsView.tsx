import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sun,
  User as UserIcon,
  Volume2,
  AlertTriangle,
} from 'lucide-react';
import type { SarvamDiagnostics } from '../../shared/types.ts';
import { BULBUL_VOICES } from '../../shared/types.ts';
import { api, type SelfUser } from '../lib/api.ts';
import {
  auth,
  formatFirebaseAuthError,
  sendEmailVerification,
  sendPasswordResetEmail,
} from '../lib/firebase.ts';
import { VintageAvatar } from './Illustrations.tsx';

interface SettingsViewProps {
  user: SelfUser;
  darkMode: boolean;
  onToggleTheme: () => void;
  onUserChange: (u: SelfUser) => void;
  onGoProfile: () => void;
  onGoSafety: () => void;
  onLogout: () => void;
  onNotice: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function SettingsView({
  user,
  darkMode,
  onToggleTheme,
  onUserChange,
  onGoProfile,
  onGoSafety,
  onLogout,
  onNotice,
}: SettingsViewProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<SarvamDiagnostics | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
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

  const loadDiagnostics = async () => {
    setDiagLoading(true);
    setDiagError(null);
    try {
      const res = await api.getSarvamDiagnostics();
      setDiagnostics(res);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Could not fetch Sarvam diagnostics.');
    } finally {
      setDiagLoading(false);
    }
  };

  useEffect(() => {
    loadDiagnostics();
  }, []);

  const handleVoicePrefChange = (voiceId: string) => {
    setBulbulVoice(voiceId);
    try {
      localStorage.setItem('choi_milo_bulbul_voice', voiceId);
    } catch {
      // ignore storage errors
    }
    onNotice('Preferred Bulbul voice updated across Discovery and Letters.', 'success');
  };

  const handlePacePrefChange = (pace: number) => {
    setBulbulPace(pace);
    try {
      localStorage.setItem('choi_milo_bulbul_pace', String(pace));
    } catch {
      // ignore storage errors
    }
  };

  const fbUser = auth.currentUser;
  const emailDisplay = fbUser?.email || (user.email.endsWith('@phone.choimilo.local') ? '' : user.email);
  const isEmailVerified = Boolean(fbUser?.emailVerified || user.emailVerified);
  const linkedProviders = Array.from(
    new Set([
      ...(fbUser?.providerData.map((p) => p.providerId) || []),
      ...(user.authProviders || []),
    ])
  ).filter((p) => p !== 'phone');

  const handleSendPasswordReset = async () => {
    if (!emailDisplay) {
      onNotice('Add or link an email address to use password reset.', 'error');
      return;
    }
    setBusyAction('reset');
    try {
      await sendPasswordResetEmail(auth, emailDisplay, {
        url: window.location.origin,
      });
      onNotice(`Password reset email sent to ${emailDisplay}.`, 'success');
    } catch (err) {
      onNotice(formatFirebaseAuthError(err), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendEmailVerification = async () => {
    if (!fbUser) {
      onNotice('Sign in with Google or Gmail OTP to verify your email address.', 'info');
      return;
    }
    setBusyAction('verify-email');
    try {
      await sendEmailVerification(fbUser);
      onNotice(`Verification link sent to ${emailDisplay}.`, 'success');
    } catch (err) {
      onNotice(formatFirebaseAuthError(err), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const providerLabel = (id: string) => {
    switch (id) {
      case 'google.com':
        return 'Google';
      case 'email-otp':
        return 'Gmail / Email OTP';
      case 'password':
        return 'Email & Password';
      default:
        return id;
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-medium sm:text-4xl">Settings</h1>
        <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
          Manage your Choi Milo profile, Gmail/email sign-in, voice style, and Sarvam AI diagnostics.
        </p>
      </div>

      {/* 1. Profile Summary */}
      <section className="paper-card rounded-[2rem] p-5 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <VintageAvatar avatarId={user.avatarId} size={60} label={user.displayName} />
            <div className="min-w-0">
              <h2 className="truncate font-serif text-2xl font-medium">{user.displayName}</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {user.age} · {user.locationCity} · {user.isDemo ? 'Demo account' : 'Member account'}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                Profile {user.profileCompletion}% complete
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoProfile}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-4 py-2 text-xs font-medium hover:bg-[var(--bg-well)] cursor-pointer"
          >
            <UserIcon className="h-3.5 w-3.5" />
            <span>Edit profile &amp; Q&amp;A</span>
          </button>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
          <div
            className="h-full rounded-full bg-[#6C7058] transition-all"
            style={{ width: `${user.profileCompletion}%` }}
          />
        </div>
      </section>

      {/* 2. Login & Security (Firebase Auth) */}
      <section className="paper-card rounded-[2rem] p-5 sm:p-7 space-y-5">
        {/* Login & Security description */}
        <div>
          <h2 className="flex items-center gap-2 font-serif text-2xl font-medium">
            <ShieldCheck className="h-5 w-5 text-[#6C7058]" />
            <span>Login &amp; Security</span>
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {user.isDemo
              ? 'You are currently exploring in Demo Mode. Sign out to sign in with Google, Gmail OTP, or Email & Password.'
              : 'Your account uses email-first sign-in (Google, Gmail OTP, or Email & Password). No phone number is required.'}
          </p>
        </div>

        {/* Email Row */}
        <div className="stationery-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
          <div className="flex items-center gap-3 min-w-0">
            <Mail className="h-4 w-4 shrink-0 text-[#A96B63]" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-primary)]">Email address</p>
              <p className="truncate text-xs text-[var(--text-secondary)]">
                {emailDisplay || 'Not linked'}
              </p>
            </div>
          </div>
          {emailDisplay && !user.isDemo && (
            isEmailVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#8B8E76]/20 px-3 py-1 text-[11px] font-medium text-[#5A5F47] dark:text-[#D5D9C3]">
                <CheckCircle2 className="h-3 w-3" />
                Verified
              </span>
            ) : fbUser ? (
              <button
                type="button"
                disabled={busyAction === 'verify-email'}
                onClick={handleSendEmailVerification}
                className="rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-[11px] font-medium hover:bg-[var(--bg-surface)] cursor-pointer"
              >
                {busyAction === 'verify-email' ? 'Sending…' : 'Send verification email'}
              </button>
            ) : null
          )}
        </div>

        {/* Password Reset Row */}
        {!user.isDemo && emailDisplay && (
          <div className="stationery-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
            <div className="flex items-center gap-3">
              <KeyRound className="h-4 w-4 shrink-0 text-[#A96B63]" />
              <div>
                <p className="text-xs font-medium text-[var(--text-primary)]">Password &amp; reset</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Send a secure reset link to update your password.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busyAction === 'reset'}
              onClick={handleSendPasswordReset}
              className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-medium hover:bg-[var(--bg-surface)] disabled:opacity-50 cursor-pointer"
            >
              {busyAction === 'reset' ? 'Sending…' : 'Send reset email'}
            </button>
          </div>
        )}

        {/* Linked Sign-In Methods */}
        {linkedProviders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-[var(--text-muted)]">Linked sign-in methods:</span>
            {linkedProviders.map((id) => (
              <span
                key={id}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {providerLabel(id)}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 3. Preferences & Safety */}
      <section className="paper-card rounded-[2rem] p-5 sm:p-7 space-y-4">
        <h2 className="font-serif text-xl font-medium">Preferences &amp; Privacy</h2>

        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <p className="text-sm font-medium">Reading room appearance</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Switch between warm parchment Ivory and evening Charcoal mode.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-4 py-2 text-xs font-medium cursor-pointer"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{darkMode ? 'Ivory mode' : 'Charcoal mode'}</span>
          </button>
        </div>

        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <p className="text-sm font-medium">Sarvam AI voice &amp; safety processing</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Required on Choi Milo for Saaras v3 voice transcription, Prism safety checks, 105B tagging, translation, and TTS playback.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-[#8B8E76]/20 px-3 py-1 text-[11px] font-medium text-[#5A5F47] dark:text-[#D5D9C3]">
            Required
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            <p className="text-sm font-medium">Safety &amp; Red Card policy</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Review reports, appeals, and community guidelines.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoSafety}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-4 py-2 text-xs font-medium cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5 text-[#A96B63]" />
            <span>Open Safety</span>
          </button>
        </div>
      </section>

      {/* 3b. Voice Playback Preferences & Sarvam AI Diagnostics */}
      <section className="paper-card rounded-[2rem] p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-serif text-2xl font-medium">
              <Activity className="h-5 w-5 text-[#A96B63]" />
              <span>Sarvam AI Diagnostics &amp; Voice Style</span>
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Live server status for every voice-first capability (API key stays strictly server-side).
            </p>
          </div>
          <button
            type="button"
            disabled={diagLoading}
            onClick={loadDiagnostics}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-well)] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${diagLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Preferred Bulbul TTS Voice & Speed */}
        <div className="stationery-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-xs">
          <div className="flex items-center gap-2.5">
            <Volume2 className="h-4 w-4 text-[#A96B63]" />
            <div>
              <p className="font-medium text-[var(--text-primary)]">Default Bulbul voice &amp; playback speed</p>
              <p className="text-[var(--text-secondary)]">
                Used in Hands-Free Discovery, voice letter playback, and Read This Thread Aloud.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulbulVoice}
              onChange={(e) => handleVoicePrefChange(e.target.value)}
              aria-label="Default Bulbul voice"
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
            >
              {BULBUL_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} — {v.tone}
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
              {[0.85, 1, 1.25].map((speed) => (
                <button
                  key={speed}
                  type="button"
                  onClick={() => handlePacePrefChange(speed)}
                  className={`rounded-full px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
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
        </div>

        {diagError && (
          <p className="rounded-2xl border border-[#A96B63]/40 bg-[#A96B63]/10 p-3 text-xs text-[var(--text-primary)]">
            {diagError}
          </p>
        )}

        {diagnostics && (
          <div className="space-y-3">
            {!diagnostics.configured && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-[#A96B63]/45 bg-[#A96B63]/10 p-3.5 text-xs">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A96B63]" />
                <p className="leading-relaxed text-[var(--text-primary)]">
                  {diagnostics.note || 'SARVAM_API_KEY is not configured on the server yet. Demo sample voices and transcripts remain playable while live Sarvam AI actions show clear fallback notices.'}
                </p>
              </div>
            )}
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {diagnostics.capabilities.map((cap) => (
                <div
                  key={cap.id}
                  className="stationery-inset rounded-2xl p-3.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text-primary)]">{cap.label}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        cap.configured
                          ? 'bg-[#8B8E76]/20 text-[#5A5F47] dark:text-[#D5D9C3]'
                          : 'bg-[#A96B63]/16 text-[#91554D] dark:text-[#F0C7C0]'
                      }`}
                    >
                      {cap.configured ? 'Active' : 'Needs key'}
                    </span>
                  </div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {cap.model} · timeout {cap.timeoutSec}s
                  </p>
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {cap.purpose}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 4. Session / Logout */}
      <section className="paper-card flex flex-wrap items-center justify-between gap-4 rounded-[2rem] border border-[#A96B63]/35 p-5 sm:p-7">
        <div>
          <h2 className="font-serif text-xl font-medium">Log out</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Signs you out of both Firebase Authentication and this Choi Milo session.
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 rounded-full bg-[#A96B63] px-6 py-2.5 text-sm font-medium text-[#FCF4EC] hover:bg-[#91554D] cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>Log out</span>
        </button>
      </section>
    </div>
  );
}
