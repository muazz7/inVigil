import { Global, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { loadEnv } from '../config/env';

export const REDIS = Symbol('REDIS');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      useFactory: (): Redis => {
        const env = loadEnv();
        return new Redis(env.REDIS_URL, {
          maxRetriesPerRequest: 3,
          // A slow Redis must not become a slow login page.
          enableOfflineQueue: false,
          lazyConnect: false,
        });
      },
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    // ioredis closes on process exit; nothing to drain here yet. The queue
    // consumers added in P1-06 will need a real drain.
  }
}
