import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { loadEnv } from '../config/env';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LocalAuthProvider } from './local.provider';

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: loadEnv().JWT_SECRET,
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, LocalAuthProvider],
  exports: [AuthService],
})
export class AuthModule {}
