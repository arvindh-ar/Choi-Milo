import React from 'react';
import { X } from 'lucide-react';
import type { MatchSummaryView } from '../../shared/types.ts';
import {
  MatchEnvelopesArt,
  NightFloralFooter,
  OutlineHeart,
  VintageAvatar,
} from './Illustrations.tsx';

interface MatchModalProps {
  match: MatchSummaryView;
  onStartExchange: () => void;
  onClose: () => void;
}

export function MatchModal({ match, onStartExchange, onClose }: MatchModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="It is a match"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#231915]/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="night-card relative max-h-[92dvh] w-full max-w-[390px] overflow-hidden rounded-[2rem] text-center"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close match celebration"
          className="absolute top-4 right-4 z-20 flex h-9 w-9 items-center justify-center rounded-full text-[#DAC4B2] hover:bg-white/10 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="relative z-10 px-6 pt-8 pb-4 space-y-4">
          <div className="relative mx-auto">
            <MatchEnvelopesArt className="w-52" />
          </div>

          <div className="space-y-1.5">
            <h2 className="font-serif text-4xl font-medium text-[#F5E5D6]">It’s a Match!</h2>
            <p className="font-serif text-sm italic text-[#DAC4B2]">
              Two voices, one connection with {match.partner.displayName}.
            </p>
          </div>

          <div className="flex items-center justify-center pt-1">
            <VintageAvatar avatarId={match.partner.avatarId} size={62} label={match.partner.displayName} />
          </div>

          <p className="mx-auto max-w-xs text-xs leading-relaxed text-[#C9B3A0]">
            Each of you chooses one question and answers the other’s to unlock open chat. Photos stay sealed until mutual consent.
          </p>

          <div className="flex flex-col items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onStartExchange}
              className="w-full max-w-[240px] rounded-full bg-[#F3E2D2] px-6 py-3 text-sm font-medium text-[#3E2B24] shadow-md transition-transform hover:scale-[1.01] cursor-pointer"
            >
              Start Chatting <OutlineHeart className="ml-1 h-4 w-4 -translate-y-0.5 text-[#A96B63]" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs text-[#C9B3A0] hover:text-[#F5E5D6] cursor-pointer"
            >
              Keep exploring
            </button>
          </div>
        </div>

        {/* Exact night rooftop & blossoms footer from Phone 5 */}
        <div className="relative -mt-2 h-28 w-full overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-10 bg-gradient-to-b from-[#342520] to-transparent" />
          <NightFloralFooter variant="match" className="h-full" />
        </div>
      </div>
    </div>
  );
}
