import { Global, Module } from '@nestjs/common';
import { UsersController } from './http/users.controller.js';
import { UsersService } from './application/users.service.js';
import { UsersFacade } from './public/users.facade.js';
import { ProfileController } from './http/profile.controller.js';
import { ProfileService } from './application/profile.service.js';

@Global()
@Module({
  controllers: [ProfileController, UsersController],
  providers: [UsersService, UsersFacade, ProfileService],
  exports: [UsersFacade],
})
export class UsersModule {}
