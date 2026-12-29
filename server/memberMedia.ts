import { getAdminStorageBucket, hasFirebaseAdminDataCredentials } from './firebaseAdmin.ts';
import { isServerlessRuntime } from './globalStore.ts';
import { contentTypeForFileName, wrapFirebaseBackendError } from './demoSessions.ts';
import { DomainError } from './domain.ts';

const MEMBER_MEDIA_PREFIX = 'member-media';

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
 * Like the demo sandbox, uploads are proxied through the API; clients never touch
 * Cloud Storage directly. Local/non-serverless dev keeps using the data/ directories.
 */
export function isMemberMediaStorageActive(): boolean {
  const mode = (process.env.MEMBER_MEDIA_BACKEND || '').trim().toLowerCase();
  if (mode === 'local' || mode === 'memory') return false;
  if (mode === 'storage') return true;
  return isServerlessRuntime() && hasFirebaseAdminDataCredentials();
}

export interface MemberMediaBackendDeps {
  getBucket?: () => Promise<any>;
}

export function createMemberMediaBackend(deps?: MemberMediaBackendDeps) {
  const getBucket = deps?.getBucket ?? getAdminStorageBucket;

  const objectPath = (kind: MemberMediaKind, fileName: string) => {
    if (!isSafeMediaFileName(fileName)) {
      throw new DomainError('Invalid media file name.', 400);
    }
    return `${MEMBER_MEDIA_PREFIX}/${kind}/${fileName}`;
  };

  return {
    async put(
      kind: MemberMediaKind,
      fileName: string,
      buffer: Buffer,
      contentType: string
    ): Promise<void> {
      try {
        const bucket = await getBucket();
        await bucket.file(objectPath(kind, fileName)).save(buffer, {
          resumable: false,
          contentType,
          metadata: {
            cacheControl: 'private, no-store, max-age=0',
          },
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
        const bucket = await getBucket();
        const file = bucket.file(objectPath(kind, fileName));
        const [exists] = await file.exists();
        if (!exists) return null;
        const [buffer] = await file.download();
        return { buffer: buffer as Buffer, contentType: contentTypeForFileName(fileName) };
      } catch (err) {
        throw wrapFirebaseBackendError('read member media', err);
      }
    },

    async delete(kind: MemberMediaKind, fileName: string): Promise<void> {
      if (!isSafeMediaFileName(fileName)) return;
      try {
        const bucket = await getBucket();
        await bucket.file(objectPath(kind, fileName)).delete({ ignoreNotFound: true });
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
