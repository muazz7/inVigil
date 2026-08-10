import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { SubmissionsService } from './submissions.service';

@Module({
  controllers: [SessionsController],
  providers: [SessionsService, SubmissionsService],
  exports: [SessionsService, SubmissionsService],
})
export class SessionsModule {}
