import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  Moon,
  Shield,
  ShieldCheck,
  Smartphone,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { api, type SelfUser } from '../lib/api.ts';
import {
  auth,
  createRecaptchaVerifier,
  formatFirebaseAuthError,
  linkWithPhoneNumber,
  sendEmailVerification,
  sendPasswordResetEmail,
  type ConfirmationResult,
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
  const [phoneInput, setPhoneInput] = useState(user.phoneNumber || '');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [aiConsent, setAiConsent] = useState(user.aiVoiceConsent);
  const confirmRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<ReturnType<typeof createRecaptchaVerifier> | null>(null);

  useEffect(() => {
    setAiConsent(user.aiVoiceConsent);
  }, [user.aiVoiceConsent]);

  useEffect(() => {
    return () => {
      try {
        recaptchaRef.current?.clear();
      } catch {
        // ignore cleanup error
      }
      recaptchaRef.current = null;
    };
  }, []);

  const fbUser = auth.currentUser;
  const emailDisplay = fbUser?.email || (user.email.endsWith('@phone.choimilo.local') ? '' : user.email);
  const isEmailVerified = Boolean(fbUser?.emailVerified || user.emailVerified);
  const phoneDisplay = fbUser?.phoneNumber || user.phoneNumber || '';
  const isPhoneVerified = Boolean(fbUser?.phoneNumber || user.phoneVerified);
  const linkedProviders = Array.from(
    new Set([
      ...(fbUser?.providerData.map((p) => p.providerId) || []),
      ...(user.authProviders || []),
    ])
  );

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
      onNotice('Please sign in with your Firebase account to send verification email.', 'error');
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

  const handleSendPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbUser) {
      onNotice('Sign in with a real Firebase account to link and verify a phone number.', 'error');
      return;
    }
    const cleanPhone = phoneInput.trim();
    if (!cleanPhone.startsWith('+') || cleanPhone.length < 8) {
      onNotice('Include your country code, for example +919876543210.', 'error');
      return;
    }
    setBusyAction('send-otp');
    try {
      try {
        recaptchaRef.current?.clear();
      } catch {
        // ignore
      }
      const verifier = createRecaptchaVerifier('settings-recaptcha');
      recaptchaRef.current = verifier;
      const confirmation = await linkWithPhoneNumber(fbUser, cleanPhone, verifier);
      confirmRef.current = confirmation;
      setOtpSent(true);
      onNotice(`OTP code sent to ${cleanPhone}.`, 'info');
    } catch (err) {
      onNotice(formatFirebaseAuthError(err), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmRef.current || !auth.currentUser) return;
    setBusyAction('verify-otp');
    try {
      await confirmRef.current.confirm(otpCode.trim());
      const idToken = await auth.currentUser.getIdToken(true);
      const res = await api.syncFirebaseVerification(idToken);
      onUserChange(res.user);
      setOtpSent(false);
      setOtpCode('');
      onNotice('Phone number verified via OTP and linked to your account.', 'success');
    } catch (err) {
      onNotice(formatFirebaseAuthError(err), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleAiConsent = async (checked: boolean) => {
    setAiConsent(checked);
    try {
      const res = await api.updateProfile({ aiVoiceConsent: checked });
      onUserChange(res.user);
      onNotice(checked ? 'AI voice processing enabled.' : 'AI voice processing disabled.', 'info');
    } catch (err) {
      setAiConsent(!checked);
      onNotice(err instanceof Error ? err.message : 'Could not update preference.', 'error');
    }
  };

  const providerLabel = (id: string) => {
    switch (id) {
      case 'google.com':
        return 'Google';
      case 'password':
        return 'Email & Password';
      case 'phone':
        return 'Phone OTP';
      default:
        return id;
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div id="settings-recaptcha" />

      <div>
        <h1 className="font-serif text-3xl font-medium sm:text-4xl">Settings</h1>
        <p className="mt-1 text-xs sm:text-sm text-[var(--text-secondary)]">
          Manage your Choi Milo profile, Firebase login methods, OTP verification, and session.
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
        <div>
          <h2 className="flex items-center gap-2 font-serif text-2xl font-medium">
            <ShieldCheck className="h-5 w-5 text-[#6C7058]" />
            <span>Login &amp; Security</span>
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {user.isDemo
              ? 'You are currently exploring in Demo Mode. Sign out to log in with your Firebase account.'
              : 'Your sign-in credentials, OTP verification, and password resets are handled by Firebase Authentication.'}
          </p>
        </div>

        {/* Email Row */}
        <div className="stationery-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
          <div className="flex items-center gap-3 min-w-0">
            <Mail className="h-4 w-4 shrink-0 text-[#A96B63]" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-primary)]">Email address</p>
              <p className="truncate text-xs text-[var(--text-secondary)]">
                {emailDisplay || 'Not linked (signed in with phone OTP)'}
              </p>
            </div>
          </div>
          {emailDisplay && !user.isDemo && (
            isEmailVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#8B8E76]/20 px-3 py-1 text-[11px] font-medium text-[#5A5F47] dark:text-[#D5D9C3]">
                <CheckCircle2 className="h-3 w-3" />
                Verified
              </span>
            ) : (
              <button
                type="button"
                disabled={busyAction === 'verify-email'}
                onClick={handleSendEmailVerification}
                className="rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-[11px] font-medium hover:bg-[var(--bg-surface)] cursor-pointer"
              >
                {busyAction === 'verify-email' ? 'Sending…' : 'Send verification email'}
              </button>
            )
          )}
        </div>

        {/* Phone OTP Row */}
        <div className="stationery-inset space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Smartphone className="h-4 w-4 shrink-0 text-[#A96B63]" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--text-primary)]">Phone number (OTP)</p>
                <p className="truncate font-mono text-xs text-[var(--text-secondary)]">
                  {phoneDisplay || 'No phone number verified yet'}
                </p>
              </div>
            </div>
            {isPhoneVerified && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#8B8E76]/20 px-3 py-1 text-[11px] font-medium text-[#5A5F47] dark:text-[#D5D9C3]">
                <CheckCircle2 className="h-3 w-3" />
                OTP Verified
              </span>
            )}
          </div>

          {!user.isDemo && !isPhoneVerified && fbUser && (
            !otpSent ? (
              <form onSubmit={handleSendPhoneOtp} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+919876543210"
                  className="flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'send-otp'}
                  className="rounded-full bg-[#684637] px-4 py-2 text-xs font-medium text-[#FBF1E6] disabled:opacity-50 cursor-pointer"
                >
                  {busyAction === 'send-otp' ? 'Sending OTP…' : 'Verify via OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyPhoneOtp} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  className="flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-mono tracking-[0.25em]"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'verify-otp' || otpCode.length < 6}
                  className="rounded-full bg-[#A96B63] px-4 py-2 text-xs font-medium text-[#FCF4EC] disabled:opacity-50 cursor-pointer"
                >
                  {busyAction === 'verify-otp' ? 'Verifying…' : 'Confirm OTP'}
                </button>
              </form>
            )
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

        <label className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-3 cursor-pointer">
          <div>
            <p className="text-sm font-medium">Sarvam AI voice processing consent</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Allow optional Saaras v3 transcription, Prism safety check, and 105B tagging in Voice Studio.
            </p>
          </div>
          <input
            type="checkbox"
            checked={aiConsent}
            onChange={(e) => handleToggleAiConsent(e.target.checked)}
            className="mt-1 h-4 w-4 accent-[#A96B63]"
          />
        </label>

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
