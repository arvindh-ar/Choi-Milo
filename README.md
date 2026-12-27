# Choi Milo

*Hear the person. Know the soul. Reveal the face.*

Choi Milo is an audio-first, pen-pal-inspired dating prototype designed around the vintage correspondence club aesthetic (Warm Ivory `#EEE8DA`, Dark Chocolate `#49362D`, Muted Mocha `#806B58`, Sage Moss `#89917B`, Muted Rose `#A66F70`, and Deep Charcoal `#30312E`).

## Note on workspace audit
This workspace started from a fresh React 19 + Vite + Express starter template (without a pre-cloned copy of `https://github.com/arvindh-ar/Choi-Milo` or prior `README.md` / `PLAN.md`). The supplied visual reference image (`public/assets/aistudio/image_749c1be4.png`) was used directly as the design system specification to build the complete full-stack prototype.

## Implemented features
- **Light & dark correspondence themes**: Warm Ivory reading room (light) and Deep Charcoal (dark) with subtle SVG paper grain, `Fraunces` editorial serif, `DM Sans` body copy, and `IBM Plex Mono` tabular numerals.
- **Custom 2D SVG illustrations**: Six scalloped medallion avatars (`kitty`, `bunny`, `black-cat`, `planet`, `bow`, `silhouette`), wax-sealed envelopes, botanical dividers, and Red Card illustration—zero external image URLs.
- **Onboarding & accounts**: Welcome screen, real email/password signup & login (`scrypt` salted password hashing + signed `HttpOnly` session cookies), 18+ age gate, explicit preferences, private photo upload, AI voice-processing consent, and clearly labelled **Demo Mode**.
- **Two unified discovery experiences**:
  - **The Letters**: Explainable weighted compatibility recommendations with hard eligibility filters (18+, mutual age/gender preferences, blocks, suspensions) and transparent subscore breakdowns.
  - **The Gallery**: Touch/mouse drag-gesture swipe deck with always-accessible Pass, Save, Full Card, and Like controls.
  - Both share the exact same server-side like/matching engine and prevent duplicate matches while tracking `originSources`.
- **Voice Studio**: Real `MediaRecorder` microphone recording, live Web Audio `AnalyserNode` waveform visualization, pause/resume/stop, 10–60s guide, preview playback, genuine acoustic measurement (duration, RMS energy, silence ratio, waveform peaks), editable/toggleable descriptive tags, and modular server-side **Sarvam AI** speech analysis (returns a clear configuration error when `SARVAM_API_KEY` is missing—never fabricates results).
- **Profile Q&A**: Curated prompts, custom questions, written and/or voice answers, and per-answer discovery visibility toggles.
- **Mutual match & Question Exchange**: Illustrated match celebration modal and server-enforced messaging lock requiring both users to ask one question and submit both answers before chat unlocks.
- **Letters Messaging**: Text messages, voice notes with waveform scrubbing, timestamps, block, and report controls.
- **Mutual Photo Reveal (`"I'd like to meet you."`)**: Server-enforced privacy gate—neither photo URL is exposed in discovery or pre-consent responses; independent withdrawal allowed before mutual reveal.
- **Connection Chronicle**: Private milestone timeline (`Introduced`, `Matched`, `Questions exchanged`, `Conversation unlocked`, `Photos revealed`, `Chose to continue`, `Chose to date`, `Connection ended`) with non-punitive ending controls.
- **Trust, Reporting & Red Card Policy**: Private report submission with message references and screenshot attachments, status lifecycle (`submitted` → `under_review` → `action_taken` / `rejected` / `appealed`), appeal workflow, and moderator review queue clarifying that pattern signals are never proof of misconduct.

## Environment variables
Defined in `.env.example`:
- `SARVAM_API_KEY` *(optional)*: Server-side key for Sarvam AI speech-to-text & language detection. Never exposed to the browser.
- `SESSION_SECRET` *(optional)*: Secret for signing session cookies; falls back to a random in-memory secret per server boot when unset.

## Commands
```bash
npm run dev     # Start full-stack Express + Vite server on port 3000
npm run build   # Build frontend production bundle into dist/
npm run start   # Run Express server
npm run lint    # TypeScript type check (tsc --noEmit)
npm test        # Run automated domain rule tests (node:test)
```

## Demo mode instructions
1. On the welcome screen, click **Enter Demo Mode**.
2. Choose **Aanya** (`demo-aanya`). Seeded demo data includes:
   - **Rohan** has already liked Aanya via *The Letters*—liking Rohan creates an immediate mutual match.
   - An unlocked sample match with **Meera** demonstrates messaging, voice playback, Connection Chronicle, and single-sided photo reveal waiting on Aanya's consent.
3. Use the **Demo Persona Switcher** in the sidebar (or mobile header) to switch between Aanya, Rohan, Meera, Kabir, Tara, Dev, and **Club Steward (Mod Demo)**.
4. Demo audio clips are deterministic harmonic WAV placeholders clearly labelled *Demo audio sample* so every player works offline.

## Known prototype limitations
- Persistence uses an atomic server-side JSON store (`data/store.json`) and local filesystem directories (`data/audio/`, `data/photos/`, `data/evidence/`), ideal for local hackathon prototypes rather than multi-instance production hosting.
- Real-time message updates refresh on navigation/action rather than via WebSockets.
- Sarvam AI live transcription requires setting `SARVAM_API_KEY` in the server environment.
