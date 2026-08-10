import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@invigil/db';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
    // P0-04: guarantee the current and next month's partitions exist before
    // the first event of an exam has to land somewhere.
    await this.$executeRawUnsafe(`SELECT ensure_session_events_partition(now())`);
    await this.$executeRawUnsafe(
      `SELECT ensure_session_events_partition(now() + INTERVAL '1 month')`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
