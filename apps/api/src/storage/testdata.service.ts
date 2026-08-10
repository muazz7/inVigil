import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { loadEnv } from '../config/env';

/**
 * Test-case bodies live in MinIO, not Postgres: a single problem can carry
 * megabytes of input, and the judge streams them per execution.
 *
 * Contents are cached in memory per process because a test set is immutable
 * once its `testsetVersion` is fixed — the key changes when the data does.
 */
@Injectable()
export class TestDataService {
  private readonly env = loadEnv();
  private readonly client: S3Client;
  private readonly cache = new Map<string, string>();

  constructor() {
    this.client = new S3Client({
      endpoint: this.env.S3_ENDPOINT,
      region: this.env.S3_REGION,
      credentials: { accessKeyId: this.env.S3_KEY, secretAccessKey: this.env.S3_SECRET },
      // MinIO serves path-style URLs; virtual-host style needs DNS per bucket.
      forcePathStyle: true,
    });
  }

  async read(key: string): Promise<string> {
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;

    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.env.S3_BUCKET_TESTDATA, Key: key }),
    );
    const body = (await response.Body?.transformToString('utf-8')) ?? '';

    // Bound the cache so a big cohort's test data cannot grow without limit.
    if (this.cache.size > 500) this.cache.clear();
    this.cache.set(key, body);
    return body;
  }

  async write(key: string, content: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.env.S3_BUCKET_TESTDATA,
        Key: key,
        Body: content,
        ContentType: 'text/plain; charset=utf-8',
      }),
    );
    this.cache.set(key, content);
  }

  /** Called when a test set is replaced, so stale bodies cannot be served. */
  invalidate(prefix: string): void {
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) this.cache.delete(key);
    }
  }
}
