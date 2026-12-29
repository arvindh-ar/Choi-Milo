import { getAdminFirestore, hasFirebaseAdminDataCredentials } from './firebaseAdmin.ts';
import { isServerlessRuntime } from './globalStore.ts';
import { contentTypeForFileName, wrapFirebaseBackendError } from './demoSessions.ts';
import { DomainError } from './domain.ts';

const MEMBER_MEDIA_COLLECTION = 'memberMedia';

export type MemberMediaKind = 'audio' | 'photo' | 'evidence';

export function isSafeMediaFileName(fileName: string): boolean {
  return (
    Boolean(fileName) &&
    fileName === fileName.split('/').pop() &&
    fileName === fileName.split('\\').pop() &&
    !fileName.includes('..') &&
    !fileName.includes('\0')
  );
}

/**
 * Real-member uploaded media (photos, voice audio, moderation evidence) needs shared
 * storage on serverless, where the local filesystem is instance-local and ephemeral.
 * Media is stored in Firestore — one document per file under `memberMedia/`, base64
 * encoded, well within Firestore's 1 MiB document cap thanks to client-side
 * compression (see MAX_MEDIA_BYTES in shared/types.ts). Like the demo sandbox,
 * uploads are proxied through the API; clients never touch Firebase directly.
 * Local/non-serverless dev keeps using the data/ directories.
 */
export function isMemberMediaRemoteActive(): boolean {
  const mode = (process.env.MEMBER_MEDIA_BACKEND || '').trim().toLowerCase();
  if (mode === 'local' || mode === 'memory') return false;
  if (mode === 'firestore') return true;
  return isServerlessRuntime() && hasFirebaseAdminDataCredentials();
}

/** Back-compat alias for the previous name. */
export const isMemberMediaStorageActive = isMemberMediaRemoteActive;

export interface MemberMediaBackendDeps {
  getDb?: () => Promise<any>;
}

export function createMemberMediaBackend(deps?: MemberMediaBackendDeps) {
  const getDb = deps?.getDb ?? getAdminFirestore;

  const collectionRef = async () => (await getDb()).collection(MEMBER_MEDIA_COLLECTION);
  const docId = (kind: MemberMediaKind, fileName: string) => {
    if (!isSafeMediaFileName(fileName)) {
      throw new DomainError('Invalid media file name.', 400);
    }
    return `${kind}__${fileName}`;
  };

  return {
    async put(
      kind: MemberMediaKind,
      fileName: string,
      buffer: Buffer,
      contentType: string
    ): Promise<void> {
      try {
        const ref = (await collectionRef()).doc(docId(kind, fileName));
        await ref.set({
          kind,
          fileName,
          data: buffer.toString('base64'),
          contentType,
          createdAt: new Date(),
        });
      } catch (err) {
        throw wrapFirebaseBackendError('upload member media', err);
      }
    },

    async get(
      kind: MemberMediaKind,
      fileName: string
    ): Promise<{ buffer: Buffer; contentType: string } | null> {
      if (!isSafeMediaFileName(fileName)) return null;
      try {
        const ref = (await collectionRef()).doc(docId(kind, fileName));
        const snap = await ref.get();
        if (!snap.exists) return null;
        const data = snap.data() as { data?: unknown; contentType?: unknown } | undefined;
        if (typeof data?.data !== 'string') return null;
        return {
          buffer: Buffer.from(data.data, 'base64'),
          contentType:
            (typeof data.contentType === 'string' && data.contentType) ||
            contentTypeForFileName(fileName),
        };
      } catch (err) {
        throw wrapFirebaseBackendError('read member media', err);
      }
    },

    async delete(kind: MemberMediaKind, fileName: string): Promise<void> {
      if (!isSafeMediaFileName(fileName)) return;
      try {
        const ref = (await collectionRef()).doc(docId(kind, fileName));
        await ref.delete();
      } catch (err) {
        throw wrapFirebaseBackendError('delete member media', err);
      }
    },
  };
}

const defaultBackend = createMemberMediaBackend();

export async function putMemberMedia(
  kind: MemberMediaKind,
  fileName: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  await defaultBackend.put(kind, fileName, buffer, contentType);
}

export async function getMemberMedia(
  kind: MemberMediaKind,
  fileName: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  return defaultBackend.get(kind, fileName);
}

export async function deleteMemberMedia(kind: MemberMediaKind, fileName: string): Promise<void> {
  await defaultBackend.delete(kind, fileName);
}
