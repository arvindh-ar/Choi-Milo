import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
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
import { compressImageToDataUrl, MEDIA_LIMIT_HINT } from '../lib/mediaCompress.ts';
import {
  auth,
  confirmPasswordReset,
  formatFirebaseAuthError,
  googleProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  syncUserAuthRecord,
  verifyPasswordResetCode,
} from '../lib/firebase.ts';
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

type AuthMode = 'login' | 'signup' | 'forgot' | 'reset' | 'demo';
type LoginMethod = 'password' | 'otp';

interface OnboardingViewProps {
  demoPersonas: DemoPersonaSummary[];
  demoPersonasError?: string | null;
  demoPersonasLoading?: boolean;
  onRetryPersonas?: () => void;
  darkMode: boolean;
  initialResetOobCode?: string | null;
  onClearResetCode?: () => void;
  onToggleTheme: () => void;
  onAuthenticated: (user: SelfUser) => void;
  onNotice?: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function OnboardingView({
  demoPersonas,
  demoPersonasError,
  demoPersonasLoading,
  onRetryPersonas,
  darkMode,
  initialResetOobCode,
  onClearResetCode,
  onToggleTheme,
  onAuthenticated,
  onNotice,
}: OnboardingViewProps) {
  const [mode, setMode] = useState<AuthMode>(initialResetOobCode ? 'reset' : 'login');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');
  const [step, setStep] = useState(1); // 1: account, 2: mandatory OTP, 3: profile basics, 4: avatar & consent
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showLegalModal, setShowLegalModal] = useState(false);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginOtpEmail, setLoginOtpEmail] = useState('');
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [loginOtpSent, setLoginOtpSent] = useState(false);

  // Forgot & Reset Password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetEmailLabel, setResetEmailLabel] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetComplete, setResetComplete] = useState(false);

  // Signup & Gmail/Email OTP state
  const [signupMethod, setSignupMethod] = useState<'email-otp' | 'password'>('email-otp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [signupOtpCode, setSignupOtpCode] = useState('');
  const [signupOtpSent, setSignupOtpSent] = useState(false);
  const [otpVerifiedUser, setOtpVerifiedUser] = useState<SelfUser | null>(null);

  // Profile fields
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
  const [aiVoiceConsent] = useState(true);

  useEffect(() => {
    if (initialResetOobCode) {
      setMode('reset');
      verifyPasswordResetCode(auth, initialResetOobCode)
        .then((resolvedEmail) => setResetEmailLabel(resolvedEmail))
        .catch((err) => setError(formatFirebaseAuthError(err)));
    }
  }, [initialResetOobCode]);

  const toggleItem = <T extends string>(list: T[], item: T, setter: (v: T[]) => void) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const clearFeedback = () => {
    setError(null);
    setInfoMsg(null);
  };

  /**
   * The private photo is optional and must never block signup: on failure the
   * account is still created and the user can add the photo later from Profile.
   */
  const uploadOnboardingPhotoSafely = async () => {
    if (!privatePhotoDataUrl) return;
    try {
      await api.uploadPrivatePhoto(privatePhotoDataUrl, 'Private onboarding photograph');
    } catch (err) {
      console.warn('[onboarding] private photo upload failed', err);
      onNotice?.(
        'Account ready — but the private photo could not be saved. You can add it later from Profile.',
        'error'
      );
    }
  };

  const completeFirebaseBackendLogin = async (
    fbMode: 'login' | 'signup',
    extraProfile?: Record<string, unknown>
  ) => {
    const current = auth.currentUser;
    if (!current) throw new Error('Google/Firebase session not available. Please try again.');
    const idToken = await current.getIdToken(true);
    const res = await api.loginFirebase({
      idToken,
      mode: fbMode,
      ...(extraProfile || {}),
    });
    if (privatePhotoDataUrl) {
      await uploadOnboardingPhotoSafely();
    }
    syncUserAuthRecord(current, extraProfile?.displayName as string | undefined).catch(() => undefined);
    onAuthenticated(res.user);
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    clearFeedback();
    try {
      await signInWithPopup(auth, googleProvider);
      await completeFirebaseBackendLogin('login');
    } catch (err) {
      console.error('[Google Sign-In]', err);
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    const cleanEmail = loginEmail.trim().toLowerCase();
    try {
      // Primary: server-side scrypt auth (works without extra Firebase Console toggles)
      const res = await api.login(cleanEmail, loginPassword);
      onAuthenticated(res.user);
    } catch (serverErr) {
      // Fallback: check Firebase Auth in case this account was previously created via Firebase
      try {
        await signInWithEmailAndPassword(auth, cleanEmail, loginPassword);
        await completeFirebaseBackendLogin('login');
      } catch {
        setError(
          serverErr instanceof Error ? serverErr.message : 'Invalid email or password.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const cleaned = loginOtpEmail.trim().toLowerCase();
      if (!cleaned.includes('@')) {
        throw new Error('Please enter a valid Gmail or email address.');
      }
      await api.sendEmailOtp(cleaned);
      setLoginOtpSent(true);
      setInfoMsg(`A 6-digit verification code was sent to ${cleaned}. Check your inbox (and spam folder).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send email OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const res = await api.verifyEmailOtp({
        email: loginOtpEmail.trim().toLowerCase(),
        code: loginOtpCode.trim(),
        mode: 'login',
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired OTP code.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const cleanEmail = forgotEmail.trim();
      if (!cleanEmail.includes('@')) {
        throw new Error('Please enter the email address connected to your account.');
      }
      await sendPasswordResetEmail(auth, cleanEmail, {
        url: window.location.origin,
      });
      setInfoMsg(
        `Password reset instructions were sent to ${cleanEmail}. Check your inbox (and spam folder) to choose a new password.`
      );
    } catch (err) {
      const fbMsg = formatFirebaseAuthError(err);
      setError(
        `${fbMsg} If you signed up with server-side Email & Password or Gmail OTP, sign in using the Gmail OTP tab instead.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!initialResetOobCode) return;
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    clearFeedback();
    try {
      await confirmPasswordReset(auth, initialResetOobCode, newPassword);
      setResetComplete(true);
      setInfoMsg('Your password has been updated. You can now sign in with your new password.');
      onClearResetCode?.();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  // Signup Step 1 -> Step 2 (Gmail/Email OTP) OR Step 3 (Email & Password)
  const handleProceedToOtp = async () => {
    clearFeedback();
    if (!displayName.trim() || displayName.trim().length < 2) {
      setError('Please enter your display name.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid Gmail or email address.');
      return;
    }
    if (!ageConfirmed) {
      setError('Please confirm you are 18 or older to join Choi Milo.');
      return;
    }
    const birthDate = new Date(dateOfBirth);
    if (!dateOfBirth || Number.isNaN(birthDate.getTime())) {
      setError('Please enter a valid date of birth.');
      return;
    }
    const today = new Date();
    let computedAge = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
      computedAge -= 1;
    }
    if (computedAge < 18) {
      setError('Choi Milo is strictly for adults 18 and older.');
      return;
    }

    if (signupMethod === 'password') {
      if (password.length < 8) {
        setError('Please choose a password with at least 8 characters.');
        return;
      }
      setStep(3);
      return;
    }

    setBusy(true);
    try {
      await api.sendEmailOtp(cleanEmail);
      setSignupOtpSent(true);
      setStep(2);
      setInfoMsg(`A 6-digit OTP verification code was sent to ${cleanEmail}. Check your inbox (and spam folder).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send Gmail/Email OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    try {
      const res = await api.verifyEmailOtp({
        email: email.trim().toLowerCase(),
        code: signupOtpCode.trim(),
        mode: 'signup',
        displayName: displayName.trim(),
        dateOfBirth,
        ageConfirmed18Plus: ageConfirmed,
      });
      if (!res.isNewUser) {
        onAuthenticated(res.user);
        return;
      }
      setOtpVerifiedUser(res.user);
      setInfoMsg('Email verified! Complete your reading-room profile below.');
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify OTP code.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteSignup = async () => {
    setBusy(true);
    clearFeedback();
    const profilePayload = {
      displayName: displayName.trim(),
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
    };
    try {
      if (signupMethod === 'email-otp' && otpVerifiedUser) {
        const res = await api.updateProfile(profilePayload);
        await uploadOnboardingPhotoSafely();
        onAuthenticated(res.user);
      } else {
        const res = await api.signup({
          email: email.trim().toLowerCase(),
          password,
          ...profilePayload,
        });
        await uploadOnboardingPhotoSafely();
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish creating account.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemoSelect = async (userId: string) => {
    setBusy(true);
    clearFeedback();
    try {
      const res = await api.loginDemo(userId);
      onAuthenticated(res.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not enter demo mode.');
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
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
        {/* Left Moonlit Library Panel with clear Value Hook */}
        <div className="relative flex flex-col justify-between overflow-hidden bg-[#352722] text-[#F5E5D6] lg:col-span-5">
          <div className="relative w-full">
            <img
              src="/assets/choi-milo/hero_library_top.png"
              alt="Moonlit arched library window with a warm hanging lantern"
              referrerPolicy="no-referrer"
              className="block h-44 sm:h-52 lg:h-56 w-full object-cover object-top"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#352722] to-transparent" />
          </div>

          <div className="relative z-10 px-6 py-4 text-center sm:px-9">
            <h1 className="font-serif text-5xl sm:text-[3.3rem] leading-none font-normal italic tracking-tight text-[#F5E5D6]">
              Choi Milo
            </h1>
            <p className="mt-3 font-serif text-lg sm:text-xl leading-snug text-[#F3E2D2]">
              Hear the person before you see the face.
            </p>
            <p className="mx-auto mt-2.5 max-w-xs text-xs leading-relaxed text-[#D8C1AB]">
              Voice-first correspondence dating where warmth, humor, and shared curiosity come before photos.
            </p>

            <div className="mx-auto mt-5 max-w-xs space-y-2 border-t border-[#F5E5D6]/15 pt-4 text-left text-xs text-[#E8D5C3]">
              <p className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#D9A79E]" />
                <span>Gmail OTP &amp; Google sign-in — no phone number needed</span>
              </p>
              <p className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#D9A79E]" />
                <span>Photos remain sealed until both people agree</span>
              </p>
            </div>
          </div>

          <div className="relative mt-auto w-full">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-[#352722] to-transparent" />
            <img
              src="/assets/choi-milo/hero_library_cat.png"
              alt="Sleeping white kitten curled on vintage books beside a glowing candle"
              referrerPolicy="no-referrer"
              className="block h-36 sm:h-40 w-full object-cover object-center"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#261B17] via-[#261B17]/80 to-transparent" />
            <div className="absolute inset-x-6 bottom-5 z-10 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => { clearFeedback(); setMode('signup'); setStep(1); }}
                className="rounded-full bg-[#F3E2D2] px-5 py-2 text-xs font-medium text-[#3E2B24] shadow-md transition-transform hover:scale-[1.01] cursor-pointer"
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => { clearFeedback(); setMode('login'); }}
                className="text-xs font-medium text-[#EBD7C5] underline-offset-4 hover:underline cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </div>
        </div>

        {/* Right Interactive Auth Panel */}
        <div className="relative flex flex-col justify-center overflow-hidden p-6 sm:p-10 lg:col-span-7 lg:p-12">
          <BotanicalCorner
            variant="left"
            className="absolute bottom-0 left-0 h-24 w-auto opacity-55 sm:h-32"
          />

          <div className="relative z-10 mx-auto w-full max-w-md">
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-2xl border border-[#A96B63]/45 bg-[#A96B63]/12 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
              >
                {error}
              </div>
            )}
            {infoMsg && (
              <div
                role="status"
                className="mb-4 flex items-start gap-2 rounded-2xl border border-[#6C7058]/45 bg-[#8B8E76]/14 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6C7058]" />
                <span>{infoMsg}</span>
              </div>
            )}

            {/* LOGIN VIEW (Password OR OTP + Google + Forgot Password) */}
            {mode === 'login' && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-serif text-3xl font-medium text-[var(--text-primary)]">
                    Welcome back
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Sign in to read your letters and hear new introductions.
                  </p>
                </div>

                {/* Frictionless Google Sign-In */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                  className="flex w-full items-center justify-center gap-2.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-5 py-3 text-sm font-medium text-[var(--text-primary)] shadow-xs transition-colors hover:bg-[var(--bg-well)] disabled:opacity-50 cursor-pointer"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                  </svg>
                  <span>Continue with Google</span>
                </button>

                <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                  <span className="h-px flex-1 bg-[var(--border-subtle)]" />
                  <span>or sign in with</span>
                  <span className="h-px flex-1 bg-[var(--border-subtle)]" />
                </div>

                {/* Switcher: Password vs OTP */}
                <div className="grid grid-cols-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-well)] p-1">
                  <button
                    type="button"
                    onClick={() => { clearFeedback(); setLoginMethod('password'); }}
                    className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-medium transition-colors cursor-pointer ${
                      loginMethod === 'password'
                        ? 'bg-[#4E372D] text-[#FBF1E6]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { clearFeedback(); setLoginMethod('otp'); }}
                    className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-medium transition-colors cursor-pointer ${
                      loginMethod === 'otp'
                        ? 'bg-[#4E372D] text-[#FBF1E6]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>Gmail OTP</span>
                  </button>
                </div>

                {loginMethod === 'password' ? (
                  <form onSubmit={handlePasswordLogin} className="space-y-3.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--text-secondary)]">Email address</span>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-[var(--text-secondary)]">Password</span>
                        <button
                          type="button"
                          onClick={() => {
                            clearFeedback();
                            setForgotEmail(loginEmail);
                            setMode('forgot');
                          }}
                          className="text-[11px] font-medium text-[#A96B63] underline-offset-4 hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showLoginPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2.5 pr-10 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPassword((s) => !s)}
                          aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 p-1 text-[var(--text-muted)] cursor-pointer"
                        >
                          {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </label>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-full bg-[#684637] px-6 py-3 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Signing in…' : 'Sign in'}
                    </button>
                  </form>
                ) : !loginOtpSent ? (
                  <form onSubmit={handleSendLoginOtp} className="space-y-3.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--text-secondary)]">Gmail or email address</span>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={loginOtpEmail}
                        onChange={(e) => setLoginOtpEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-full bg-[#684637] px-6 py-3 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Sending code…' : 'Send 6-digit Gmail OTP'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyLoginOtp} className="space-y-3.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--text-secondary)]">
                        Enter 6-digit OTP sent to <span className="font-mono">{loginOtpEmail}</span>
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={loginOtpCode}
                        onChange={(e) => setLoginOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.35em]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy || loginOtpCode.length < 6}
                      className="w-full rounded-full bg-[#684637] px-6 py-3 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Verifying…' : 'Verify & Sign in'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setLoginOtpSent(false); setLoginOtpCode(''); clearFeedback(); }}
                      className="w-full text-xs text-[var(--text-secondary)] hover:underline cursor-pointer"
                    >
                      Change email address or resend code
                    </button>
                  </form>
                )}

                <div className="space-y-2.5 pt-1 text-center">
                  <p className="text-xs text-[var(--text-secondary)]">
                    New to Choi Milo?{' '}
                    <button
                      type="button"
                      onClick={() => { clearFeedback(); setMode('signup'); setStep(1); }}
                      className="font-medium text-[#A96B63] underline-offset-4 hover:underline cursor-pointer"
                    >
                      Create an account
                    </button>
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      clearFeedback();
                      setMode('demo');
                      if (demoPersonas.length === 0) onRetryPersonas?.();
                    }}
                    className="text-[11px] text-[var(--text-muted)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                  >
                    Explore as a demo member
                  </button>
                </div>

                {/* Brief Trust & Legal Microcopy */}
                <p className="border-t border-[var(--border-subtle)] pt-4 text-center text-[11px] leading-relaxed text-[var(--text-muted)]">
                  18+ only · Protected by Firebase Authentication · By continuing, you agree to our{' '}
                  <button
                    type="button"
                    onClick={() => setShowLegalModal(true)}
                    className="underline underline-offset-2 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Terms, Privacy &amp; Safety Guidelines
                  </button>
                  .
                </p>
              </div>
            )}

            {/* FORGOT PASSWORD */}
            {mode === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <button
                  type="button"
                  onClick={() => { clearFeedback(); setMode('login'); }}
                  className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to sign in</span>
                </button>
                <div>
                  <h2 className="font-serif text-3xl font-medium">Reset your password</h2>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Enter your email address and we’ll send a secure Firebase reset link straight to your inbox.
                  </p>
                </div>
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Email address</span>
                  <div className="relative">
                    <Mail className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 py-2.5 pr-3.5 pl-10 text-sm"
                    />
                  </div>
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-full bg-[#684637] px-6 py-3 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Sending reset link…' : 'Send password reset email'}
                </button>
              </form>
            )}

            {/* IN-APP PASSWORD RESET (?mode=resetPassword&oobCode=...) */}
            {mode === 'reset' && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-serif text-3xl font-medium">Choose a new password</h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {resetEmailLabel
                      ? `Setting a new password for ${resetEmailLabel}.`
                      : 'Enter a strong new password for your Choi Milo account.'}
                  </p>
                </div>
                {!resetComplete ? (
                  <form onSubmit={handleConfirmReset} className="space-y-3.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--text-secondary)]">New password</span>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--text-secondary)]">Confirm new password</span>
                      <input
                        type="password"
                        required
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2.5 text-sm"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-full bg-[#684637] px-6 py-3 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Updating password…' : 'Update password'}
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => { clearFeedback(); setMode('login'); }}
                    className="w-full rounded-full bg-[#684637] px-6 py-3 text-sm font-medium text-[#FBF1E6] cursor-pointer"
                  >
                    Return to sign in
                  </button>
                )}
              </div>
            )}

            {/* DEMO MODE PICKER */}
            {mode === 'demo' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => { clearFeedback(); setMode('login'); }}
                  className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to sign in</span>
                </button>
                <div className="flex items-center gap-3">
                  <MiloSticker kind="cat-book" size={48} className="shrink-0" />
                  <div>
                    <h2 className="font-serif text-2xl font-medium">Choose a demo persona</h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Preview both sides of matching, question unlocks, photo reveal, and moderation.
                    </p>
                  </div>
                </div>
                {demoPersonas.length === 0 ? (
                  <div className="space-y-3 rounded-2xl border border-[#A96B63]/40 bg-[var(--bg-canvas)]/75 p-4 text-xs">
                    {demoPersonasLoading ? (
                      <p className="text-[var(--text-secondary)]">Loading demo personas…</p>
                    ) : (
                      <>
                        <p className="font-medium text-[var(--text-primary)]">
                          Demo personas could not be loaded.
                        </p>
                        <p className="leading-relaxed text-[var(--text-secondary)]">
                          {demoPersonasError ||
                            'The server did not return demo accounts yet. Make sure the app is running with its Express backend (Dockerfile / Container deploy), then retry.'}
                        </p>
                        {onRetryPersonas && (
                          <button
                            type="button"
                            onClick={onRetryPersonas}
                            className="rounded-full bg-[#A96B63] px-4 py-1.5 text-xs font-medium text-[#FCF4EC] hover:bg-[#91554D] cursor-pointer"
                          >
                            Retry loading personas
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {demoPersonas.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={busy}
                        onClick={() => handleDemoSelect(p.id)}
                        className="flex items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 p-3 text-left transition-colors hover:border-[#A96B63]/60 hover:bg-[var(--bg-well)] cursor-pointer"
                      >
                        <VintageAvatar avatarId={p.avatarId} size={42} label={p.displayName} />
                        <div className="min-w-0">
                          <p className="truncate font-serif text-sm font-medium">
                            {p.displayName}{' '}
                            {p.role !== 'moderator' && (
                              <span className="font-sans text-xs text-[var(--text-muted)]">{p.age}</span>
                            )}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-secondary)]">{p.shortTag}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SIGNUP WITH MANDATORY OTP VERIFICATION */}
            {mode === 'signup' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => { clearFeedback(); setMode('login'); }}
                    className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to sign in</span>
                  </button>
                  <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                    Step {step} of 4 · {completionPct}%
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
                  <div
                    className="h-full rounded-full bg-[#A96B63] transition-all duration-300"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>

                {step === 1 && (
                  <div className="space-y-3.5">
                    <div>
                      <h2 className="font-serif text-2xl font-medium">Create your account</h2>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Sign up with Gmail OTP verification or Email &amp; Password — no phone number needed.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-well)] p-1">
                      <button
                        type="button"
                        onClick={() => { clearFeedback(); setSignupMethod('email-otp'); }}
                        className={`rounded-full py-1.5 text-xs font-medium cursor-pointer ${
                          signupMethod === 'email-otp' ? 'bg-[#4E372D] text-[#FBF1E6]' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        Gmail / Email OTP
                      </button>
                      <button
                        type="button"
                        onClick={() => { clearFeedback(); setSignupMethod('password'); }}
                        className={`rounded-full py-1.5 text-xs font-medium cursor-pointer ${
                          signupMethod === 'password' ? 'bg-[#4E372D] text-[#FBF1E6]' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        Email &amp; Password
                      </button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block space-y-1">
                        <span className="text-xs text-[var(--text-secondary)]">Display name</span>
                        <input
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Your first name"
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2 text-sm"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-[var(--text-secondary)]">Date of birth</span>
                        <input
                          type="date"
                          value={dateOfBirth}
                          onChange={(e) => setDateOfBirth(e.target.value)}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2 text-sm"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--text-secondary)]">Gmail or email address</span>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2 text-sm"
                      />
                    </label>

                    {signupMethod === 'password' && (
                      <label className="block space-y-1">
                        <span className="text-xs text-[var(--text-secondary)]">Password (min 8 characters)</span>
                        <div className="relative">
                          <input
                            type={showSignupPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Choose a password"
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2 pr-9 text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowSignupPassword((s) => !s)}
                            aria-label="Toggle password visibility"
                            className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--text-muted)] cursor-pointer"
                          >
                            {showSignupPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </label>
                    )}

                    <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ageConfirmed}
                        onChange={(e) => setAgeConfirmed(e.target.checked)}
                        className="mt-0.5 accent-[#A96B63]"
                      />
                      <span>
                        I confirm I am <strong>18 years or older</strong> and agree to Choi Milo’s Terms &amp; Safety Guidelines.
                      </span>
                    </label>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleProceedToOtp}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#684637] px-6 py-2.5 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
                    >
                      <span>
                        {signupMethod === 'email-otp'
                          ? busy
                            ? 'Sending Gmail OTP…'
                            : 'Send Gmail OTP & Continue'
                          : 'Continue to Profile'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {step === 2 && (
                  <form onSubmit={handleVerifySignupOtp} className="space-y-4">
                    <div>
                      <h2 className="font-serif text-2xl font-medium">Verify your Gmail (OTP)</h2>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Enter the 6-digit verification code sent to{' '}
                        <span className="font-mono text-[var(--text-primary)]">{email}</span>.
                      </p>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={signupOtpCode}
                      onChange={(e) => setSignupOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-4 py-3 text-center font-mono text-2xl tracking-[0.4em]"
                    />
                    <button
                      type="submit"
                      disabled={busy || signupOtpCode.length < 6}
                      className="w-full rounded-full bg-[#684637] px-6 py-3 text-sm font-medium text-[#FBF1E6] hover:bg-[#5A3B2E] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Verifying OTP…' : 'Verify OTP Code'}
                    </button>
                    {signupOtpSent && (
                      <button
                        type="button"
                        onClick={() => { clearFeedback(); setStep(1); }}
                        className="w-full text-xs text-[var(--text-secondary)] hover:underline cursor-pointer"
                      >
                        Edit email address or resend code
                      </button>
                    )}
                  </form>
                )}

                {step === 3 && (
                  <div className="space-y-4">
                    <h2 className="font-serif text-2xl font-medium">Identity &amp; preferences</h2>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block space-y-1 text-xs">
                        <span className="text-[var(--text-secondary)]">Gender</span>
                        <select
                          value={gender}
                          onChange={(e) => setGender(e.target.value as Gender)}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3 py-2 text-sm"
                        >
                          <option value="woman">Woman</option>
                          <option value="man">Man</option>
                          <option value="non-binary">Non-binary</option>
                          <option value="other">Other</option>
                        </select>
                      </label>
                      <label className="block space-y-1 text-xs">
                        <span className="text-[var(--text-secondary)]">City</span>
                        <input
                          value={locationCity}
                          onChange={(e) => setLocationCity(e.target.value)}
                          placeholder="Bengaluru, Seoul, London…"
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3 py-2 text-sm"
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
                      <span>Show my city name on discovery cards</span>
                    </label>
                    <div>
                      <p className="mb-1.5 text-xs text-[var(--text-secondary)]">Languages</p>
                      <div className="flex flex-wrap gap-1.5">
                        {LANGUAGE_OPTIONS.slice(0, 10).map((lang) => (
                          <button
                            key={lang}
                            type="button"
                            onClick={() => toggleItem(languages, lang, setLanguages)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] cursor-pointer ${
                              languages.includes(lang)
                                ? 'border-[#4E372D] bg-[#4E372D] text-[#FBF1E6]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {lang}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="mb-1.5 text-xs text-[var(--text-secondary)]">Intentions</p>
                      <div className="flex flex-wrap gap-1.5">
                        {INTENTION_LABELS.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => toggleItem(intentions, it.id, setIntentions)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] cursor-pointer ${
                              intentions.includes(it.id)
                                ? 'border-[#6C7058] bg-[#6C7058] text-[#FCF4EC]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {it.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <label className="space-y-1">
                        <span className="text-[var(--text-secondary)]">Min age</span>
                        <input
                          type="number"
                          min={18}
                          max={90}
                          value={minAge}
                          onChange={(e) => setMinAge(Number(e.target.value))}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-2.5 py-1.5 text-sm"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[var(--text-secondary)]">Max age</span>
                        <input
                          type="number"
                          min={18}
                          max={99}
                          value={maxAge}
                          onChange={(e) => setMaxAge(Number(e.target.value))}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-2.5 py-1.5 text-sm"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[var(--text-secondary)]">Distance km</span>
                        <input
                          type="number"
                          min={10}
                          max={5000}
                          value={maxDistanceKm}
                          onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-2.5 py-1.5 text-sm"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(['woman', 'man', 'non-binary', 'other'] as Gender[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => toggleItem(genderPrefs, g, setGenderPrefs)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] capitalize cursor-pointer ${
                            genderPrefs.includes(g)
                              ? 'border-[#4E372D] bg-[#4E372D] text-[#FBF1E6]'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {INTEREST_OPTIONS.slice(0, 8).map((interest) => (
                        <button
                          key={interest}
                          type="button"
                          onClick={() => toggleItem(interests, interest, setInterests)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] cursor-pointer ${
                            interests.includes(interest)
                              ? 'border-[#A96B63] bg-[#A96B63] text-[#FCF4EC]'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {interest}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {COMMUNICATION_PREFS.slice(0, 4).map((pref) => (
                        <button
                          key={pref}
                          type="button"
                          onClick={() => toggleItem(commPrefs, pref, setCommPrefs)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] cursor-pointer ${
                            commPrefs.includes(pref)
                              ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {pref}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#684637] px-6 py-2.5 text-sm font-medium text-[#FBF1E6] cursor-pointer"
                    >
                      <span>Continue to Avatar &amp; Vault</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-4">
                    <h2 className="font-serif text-2xl font-medium">Avatar, bio &amp; private vault</h2>
                    <div className="grid grid-cols-3 gap-2">
                      {AVATAR_IDS.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setAvatarId(a.id)}
                          className={`flex flex-col items-center gap-1 rounded-2xl border p-2 cursor-pointer ${
                            avatarId === a.id
                              ? 'border-[#A96B63] bg-[#A96B63]/14'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60'
                          }`}
                        >
                          <VintageAvatar avatarId={a.id} size={40} label={a.label} />
                          <span className="text-[10px]">{a.label}</span>
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={2}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="A short line about what makes you feel at home…"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-3.5 py-2 text-sm"
                    />
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/55 p-3">
                      <span className="flex flex-col items-start gap-0.5 text-xs text-[var(--text-secondary)]">
                        <span className="flex items-center gap-1.5">
                          <Lock className="h-3.5 w-3.5 text-[#A96B63]" />
                          {privatePhotoDataUrl ? 'Private photo sealed' : 'Optional private photo (sealed)'}
                        </span>
                        <span className="text-[10px]">{MEDIA_LIMIT_HINT.photo}</span>
                      </span>
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-strong)] px-3 py-1 text-[11px] font-medium">
                        <Upload className="h-3 w-3" />
                        <span>{privatePhotoDataUrl ? 'Change' : 'Upload'}</span>
                        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handlePhotoFile} />
                      </label>
                    </div>
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      By entering Choi Milo, you agree to server-side <span className="font-medium text-[var(--text-primary)]">Sarvam AI</span> processing (required Saaras v3 voice transcription, Prism safety moderation, 105B tagging, translation, and TTS playback) to keep conversations authentic and safe.
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCompleteSignup}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#A96B63] px-6 py-3 text-sm font-medium text-[#FCF4EC] hover:bg-[#91554D] disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="h-4 w-4" />
                      <span>{busy ? 'Creating profile…' : 'Enter Choi Milo'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Brief Trust / Legal Modal */}
      {showLegalModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1F1B]/72 p-4 backdrop-blur-xs"
          onClick={() => setShowLegalModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="paper-card max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-[2rem] p-6 space-y-4"
          >
            <div className="flex items-start justify-between">
              <h2 className="font-serif text-2xl font-medium">Terms, Privacy &amp; Safety</h2>
              <button
                type="button"
                onClick={() => setShowLegalModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <BotanicalDivider className="mx-auto text-[var(--text-muted)]" />
            <div className="space-y-3 text-xs leading-relaxed text-[var(--text-secondary)]">
              <p>
                <strong className="text-[var(--text-primary)]">Adults 18+ only:</strong> Every member confirms their age and completes identity verification before joining.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Private photo vault:</strong> Uploaded photographs are never served in discovery or pre-reveal API responses. Both people must independently consent before photos unlock.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Authentication security:</strong> Sign-in, OTP verification, and password resets are powered by Firebase Authentication. Passwords are never stored by Choi Milo.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Respectful space:</strong> Ending a match or passing never penalizes your account. Harassment, threats, impersonation, or deceptive behaviour are reviewed by moderation under our Red Card policy.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowLegalModal(false)}
              className="w-full rounded-full bg-[#4E372D] py-2.5 text-xs font-medium text-[#FBF1E6] cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
