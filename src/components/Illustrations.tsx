import React, { useState } from 'react';
import type { AvatarId } from '../../shared/types.ts';

const AVATAR_ASSET_MAP: Record<AvatarId, string> = {
  silhouette: '/assets/choi-milo/avatar_silhouette.png',
  kitty: '/assets/choi-milo/avatar_kitty.png',
  bunny: '/assets/choi-milo/avatar_bunny.png',
  'black-cat': '/assets/choi-milo/avatar_black_cat.png',
  planet: '/assets/choi-milo/avatar_planet.png',
  bow: '/assets/choi-milo/avatar_bow.png',
};

/**
 * Hand-illustrated scalloped medallion avatars extracted directly from the
 * Choi Milo reference sheet, with a clean vector fallback if an asset fails.
 */
export function VintageAvatar({
  avatarId,
  size = 56,
  className = '',
  label,
}: {
  avatarId: AvatarId;
  size?: number;
  className?: string;
  label?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src={AVATAR_ASSET_MAP[avatarId]}
        alt={label || `${avatarId} avatar`}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`shrink-0 object-contain select-none ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={label || `${avatarId} avatar`}
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] font-serif text-sm font-medium text-[var(--text-primary)] ${className}`}
    >
      {(label || avatarId).slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Wax-sealed correspondence envelope illustration from the Choi Milo design sheet. */
export function WaxSealEnvelope({
  size = 152,
  className = '',
  framed = true,
}: {
  size?: number;
  className?: string;
  framed?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src="/assets/choi-milo/reveal_envelope.png"
        alt="Wax-sealed correspondence envelope with botanical leaves"
        width={size}
        height={Math.round(size * 0.8)}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`object-contain select-none ${
          framed ? 'rounded-2xl shadow-[0_8px_22px_-12px_rgba(78,55,45,0.28)]' : 'milo-blend-light'
        } ${className}`}
        style={{ width: size, height: 'auto' }}
      />
    );
  }

  return (
    <svg
      width={size}
      height={Math.round(size * 0.78)}
      viewBox="0 0 180 140"
      className={className}
      aria-hidden="true"
    >
      <rect x="26" y="38" width="128" height="82" rx="8" fill="#FBF1E6" stroke="#4E372D" strokeWidth="2.2" />
      <path d="M28 42 L90 88 L152 42" fill="#ECD8C5" stroke="#4E372D" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="90" cy="84" r="14" fill="#B3756C" stroke="#4E372D" strokeWidth="1.8" />
    </svg>
  );
}

/** Delicate pressed botanical divider matching the Choi Milo stationery motif. */
export function BotanicalDivider({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 180 24" className={`h-5 w-40 ${className}`} aria-hidden="true">
      <line x1="8" y1="12" x2="72" y2="12" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" />
      <line x1="108" y1="12" x2="172" y2="12" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" />
      <path d="M90 17 Q84 8 76 11 Q84 15 90 17 Z" fill="#8B8E76" stroke="currentColor" strokeOpacity="0.55" strokeWidth="0.9" />
      <path d="M90 17 Q96 8 104 11 Q96 15 90 17 Z" fill="#8B8E76" stroke="currentColor" strokeOpacity="0.55" strokeWidth="0.9" />
      <circle cx="90" cy="9.5" r="2.8" fill="#B3756C" />
    </svg>
  );
}

/** Tilted Red Card illustration from the Trust & Safety panel on the design sheet. */
export function RedCardIllustration({ size = 104, className = '' }: { size?: number; className?: string }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src="/assets/choi-milo/red_card_emblem.png"
        alt="Red Card emblem"
        width={size}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`object-contain rounded-xl select-none ${className}`}
        style={{ width: size, height: 'auto' }}
      />
    );
  }

  return (
    <svg width={size} height={Math.round(size * 1.15)} viewBox="0 0 90 112" aria-hidden="true" className={className}>
      <g transform="rotate(-8 45 56)">
        <rect x="14" y="10" width="62" height="90" rx="8" fill="#B3756C" stroke="#352823" strokeWidth="2.2" />
        <rect x="43" y="34" width="4" height="22" rx="2" fill="#F5E5D6" />
        <circle cx="45" cy="64" r="3" fill="#F5E5D6" />
      </g>
    </svg>
  );
}

/** Small hand-drawn botanical sprig used above Connection Chronicle and section headings. */
export function ChronicleSprig({ className = '' }: { className?: string }) {
  return (
    <img
      src="/assets/choi-milo/chronicle_sprig.png"
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      className={`h-7 w-auto object-contain milo-blend-light select-none ${className}`}
    />
  );
}

/** Delicate blush blossom corner flourish from the bottom of the discovery/voice screens. */
export function BotanicalCorner({
  variant = 'voice',
  className = '',
}: {
  variant?: 'left' | 'voice';
  className?: string;
}) {
  const src =
    variant === 'left'
      ? '/assets/choi-milo/botanical_left.png'
      : '/assets/choi-milo/botanical_voice.png';

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      className={`pointer-events-none select-none object-contain milo-blend-light opacity-90 dark:opacity-25 ${className}`}
    />
  );
}

/** Illustrated cute sticker decals from the Choi Milo design sheet. */
export function MiloSticker({
  kind,
  size = 54,
  className = '',
}: {
  kind: 'cat-book' | 'sleeping-cat' | 'rose-stamp';
  size?: number;
  className?: string;
}) {
  const map = {
    'cat-book': '/assets/choi-milo/sticker_cat_book.png',
    'sleeping-cat': '/assets/choi-milo/sticker_sleeping_cat.png',
    'rose-stamp': '/assets/choi-milo/sticker_rose_stamp.png',
  };
  return (
    <img
      src={map[kind]}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      style={{ width: size, height: 'auto' }}
      className={`pointer-events-none select-none object-contain ${className}`}
    />
  );
}

/** Twin heart-sealed envelopes under a golden celestial ring for "It's a Match!". */
export function MatchEnvelopesArt({ className = '' }: { className?: string }) {
  return (
    <img
      src="/assets/choi-milo/match_envelopes.png"
      alt="Two heart-sealed correspondence envelopes beneath golden stars"
      referrerPolicy="no-referrer"
      className={`mx-auto w-48 max-w-full rounded-2xl object-contain select-none ${className}`}
    />
  );
}

/** Cozy rooftop & blossom footer strip for dark night screens (Match & Red Card). */
export function NightFloralFooter({
  variant = 'match',
  className = '',
}: {
  variant?: 'match' | 'red-card';
  className?: string;
}) {
  const src =
    variant === 'match'
      ? '/assets/choi-milo/match_night_floral.png'
      : '/assets/choi-milo/red_card_footer.png';
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      className={`pointer-events-none block w-full object-cover object-bottom select-none ${className}`}
    />
  );
}

/** Lantern-lit dreamy kitty header artwork for The Gallery discovery card. */
export function DiscoveryKittyArt({ className = '' }: { className?: string }) {
  return (
    <img
      src="/assets/choi-milo/discovery_kitty.png"
      alt="Illustrated white kitten wearing a dusty rose bow beneath warm lanterns"
      referrerPolicy="no-referrer"
      className={`h-full w-full object-cover object-center select-none ${className}`}
    />
  );
}

/** Small delicate rose-outlined heart used inline beside literary headings. */
export function OutlineHeart({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={`inline-block shrink-0 ${className}`} aria-hidden="true">
      <path d="M12 20s-7-4.4-8.8-8.6C2 8.2 4.1 5 7.4 5c1.9 0 3.4 1 4.6 2.6C13.2 6 14.7 5 16.6 5 19.9 5 22 8.2 20.8 11.4 19 15.6 12 20 12 20Z" />
    </svg>
  );
}
