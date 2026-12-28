# Choi Milo Firestore Security Specification

## Collections & Access Matrix
- `/test/connection`: `get` allowed for signed-in users (connectivity probe); `list`/`write` denied.
- `/users/{userId}`: Strict owner-only PII (`email`, `phoneNumber`, verification status, `role: 'user'`). Delete denied.
- `/users/{userId}/blocks/{blockedUserId}`: Strict owner-only scalable blocklist subcollection.
- `/profiles/{userId}`: Public-safe discovery profile stripped of PII. Readable/listable by verified signed-in users where `moderationStatus == 'active'`. Owner writes strictly validate `moderationStatus == 'active'` and `isDemo == false` (immutable).
- `/profiles/{userId}/voiceClips/{clipId}`: Voice metadata only (no base64 audio). Verified users can read; owner can create/update/delete.
- `/profiles/{userId}/answers/{answerId}`: Profile Q&A cards. Verified users can read visible answers (or owner all); owner can create/update/delete.
- `/swipes/{swipeId}`: Deterministic ID `${fromUserId}__${toUserId}`. Owner can `get`/`list`/`create`/`update`/`delete`. Target (`toUserId`) can `get` only if `action == 'like'` (never leaks passes/saves) so transactions can atomically verify mutual likes.
- `/matches/{matchId}`: Deterministic sorted ID `${userAId}__${userBId}` (`userAId < userBId`). Read/list restricted to `request.auth.uid in participantIds`. Creation verified server-side via `getAfter()` on BOTH reciprocal `swipes` docs (`action == 'like'`). Updates strictly guard:
  - Participants can only edit their own question (`questionFromA`/`questionFromB`), answer (`answerByA`/`answerByB`), and photo-reveal consent (`userAConsent`/`userBConsent`).
  - `conversationUnlocked` can only flip `true` when BOTH answers are present.
  - `photosRevealed` can only flip `true` when BOTH consents are `true`.
- `/matches/{matchId}/messages/{messageId}`: Master Gate `get()` on parent match confirming caller is a participant, `questionExchange.conversationUnlocked == true`, and `closedAt == null`. Messages are immutable after creation.
- `/matches/{matchId}/milestones/{milestoneId}`: Participant-only read/create; immutable after creation.
- `/reports/{reportId}`: Private reports. Readable by `reporterId` or trusted admin (`/admins/{uid}`). Reporter can only create with `status == 'submitted'` or update to submit an appeal. Admin only for moderation decisions.
- `/presence/{userId}`: Single-doc `get` allowed for verified users; `list` denied to prevent user scraping. Owner-only write with `lastActiveAt == request.time`.
- `/admins/{userId}`: Read-own only; client writes denied.

## Top Attack Payloads Blocked
1. **Cross-user PII read**: Reading `/users/{otherUid}` -> Denied (`isOwner`).
2. **Pass/save snooping**: Reading `/swipes/{otherUid}__{myUid}` where `action == 'pass'` -> Denied (`action == 'like'` check).
3. **Spoofed match creation**: Creating `/matches/{a}__{b}` without mutual likes -> Denied (`getAfter` reciprocal swipe check).
4. **Bypassing Q&A gate**: Sending `/matches/{m}/messages/{msg}` while `conversationUnlocked == false` -> Denied (Master Gate `get()`).
5. **Unilateral photo reveal**: Setting `meetingInterest.photosRevealed = true` with only one consent -> Denied (requires `userAConsent == true && userBConsent == true`).
6. **Privilege escalation**: Creating `/users/{uid}` with `role: 'moderator'` or writing `/admins/{uid}` -> Denied.
7. **Unbounded data / DoS**: Huge bios, messages, arrays, or base64 audio inside Firestore docs -> Denied by `.size()` bounds.
