// Where pictures and photos are kept: any S3 compatible store, or a folder of this computer.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { S3Client } from '@aws-sdk/client-s3';

export interface Files {
  put(key: string, bytes: Uint8Array, type: string): Promise<void>;
  /** null = no such file */
  get(key: string): Promise<Uint8Array | null>;
  /** a file that is not there is fine */
  delete(key: string): Promise<void>;
}

/** the path of a file below root; null when the name would lead out of it */
export function inside(root: string, name: string): string | null {
  const path = resolve(root, `.${sep}${name}`);
  return path.startsWith(resolve(root) + sep) ? path : null;
}

export function folderFiles(root: string): Files {
  const at = (key: string) => {
    const path = inside(root, key);
    if (!path) throw new Error('bad file key');
    return path;
  };
  return {
    async put(key, bytes) {
      await mkdir(dirname(at(key)), { recursive: true });
      await writeFile(at(key), bytes);
    },
    get: key =>
      readFile(at(key)).then(
        b => new Uint8Array(b),
        () => null,
      ),
    delete: key => rm(at(key), { force: true }),
  };
}

export interface S3Settings {
  /** empty = Amazon; others give an address, for example https://s3.example.com */
  endpoint?: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}
export async function s3Files(settings: S3Settings, bucket: string): Promise<Files> {
  const s3 = await import('@aws-sdk/client-s3');
  const client: S3Client = new s3.S3Client({
    region: settings.region,
    endpoint: settings.endpoint || undefined,
    credentials: settings,
    // not every compatible store knows the newer checksum headers
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    forcePathStyle: true,
    maxAttempts: 3,
  });
  return {
    async put(Key, Body, ContentType) {
      await client.send(new s3.PutObjectCommand({ Bucket: bucket, Key, Body, ContentType }));
    },
    async get(Key) {
      try {
        const r = await client.send(new s3.GetObjectCommand({ Bucket: bucket, Key }));
        return (await r.Body?.transformToByteArray()) ?? null;
      } catch (e) {
        if (e instanceof s3.NoSuchKey) return null;
        throw e;
      }
    },
    async delete(Key) {
      await client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key }));
    },
  };
}
