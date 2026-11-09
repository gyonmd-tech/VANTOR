import { Module } from '@nestjs/common';
import { AuthController } from './http/auth.controller.js';
import { AuthService } from './application/auth.service.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService],
})
export class IdentityModule {}
