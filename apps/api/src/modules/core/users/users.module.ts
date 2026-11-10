import { Global, Module } from '@nestjs/common';
import { UsersController } from './http/users.controller.js';
import { UsersService } from './application/users.service.js';
import { UsersFacade } from './public/users.facade.js';

@Global()
@Module({
  controllers: [UsersController],
  providers: [UsersService, UsersFacade],
  exports: [UsersFacade],
})
export class UsersModule {}
