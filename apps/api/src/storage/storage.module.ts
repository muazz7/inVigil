import { Global, Module } from '@nestjs/common';
import { TestDataService } from './testdata.service';

@Global()
@Module({
  providers: [TestDataService],
  exports: [TestDataService],
})
export class StorageModule {}
