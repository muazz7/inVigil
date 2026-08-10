import { Module } from '@nestjs/common';
import { AuthoringController } from './authoring.controller';
import { ExamsService } from './exams.service';
import { ReferenceVerifier } from './reference-verifier.service';
import { TestCasesService } from './testcases.service';

@Module({
  controllers: [AuthoringController],
  providers: [ExamsService, TestCasesService, ReferenceVerifier],
  exports: [ExamsService, TestCasesService],
})
export class AuthoringModule {}
