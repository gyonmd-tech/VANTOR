import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  createRoleSchema,
  createUserSchema,
  P,
  resetPasswordSchema,
  updateRoleSchema,
  updateUserSchema,
  userListQuerySchema,
  type CreateRoleDto,
  type CreateUserDto,
  type UpdateRoleDto,
  type UpdateUserDto,
  type UserListQuery,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../../platform/auth/actor.js';
import { UsersService } from '../application/users.service.js';

const id = { schema: z.uuid('ID tidak valid') };

@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('users')
  @RequirePermission(P.user.view)
  list(@CurrentActor() a: Actor, @Query({ schema: userListQuerySchema }) q: UserListQuery) {
    return this.users.list(a, q);
  }

  @Get('users/:id')
  @RequirePermission(P.user.view)
  get(@CurrentActor() a: Actor, @Param('id', id) uid: string) {
    return this.users.get(a, uid);
  }

  @Post('users')
  @RequirePermission(P.user.manage)
  create(@CurrentActor() a: Actor, @Body({ schema: createUserSchema }) dto: CreateUserDto) {
    return this.users.create(a, dto);
  }

  @Patch('users/:id')
  @RequirePermission(P.user.manage)
  update(@CurrentActor() a: Actor, @Param('id', id) uid: string, @Body({ schema: updateUserSchema }) dto: UpdateUserDto) {
    return this.users.update(a, uid, dto);
  }

  @Post('users/:id/reset-password')
  @HttpCode(204)
  @RequirePermission(P.user.manage)
  async resetPassword(@CurrentActor() a: Actor, @Param('id', id) uid: string, @Body({ schema: resetPasswordSchema }) dto: { password: string }) {
    await this.users.resetPassword(a, uid, dto.password);
  }

  @Get('roles')
  @RequirePermission(P.user.view)
  listRoles() {
    return this.users.listRoles();
  }

  @Get('permissions')
  @RequirePermission(P.role.manage)
  listPermissions() {
    return this.users.listPermissions();
  }

  @Post('roles')
  @RequirePermission(P.role.manage)
  createRole(@CurrentActor() a: Actor, @Body({ schema: createRoleSchema }) dto: CreateRoleDto) {
    return this.users.createRole(a, dto);
  }

  @Patch('roles/:id')
  @RequirePermission(P.role.manage)
  updateRole(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Body({ schema: updateRoleSchema }) dto: UpdateRoleDto) {
    return this.users.updateRole(a, rid, dto);
  }

  @Delete('roles/:id')
  @HttpCode(204)
  @RequirePermission(P.role.manage)
  async deleteRole(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    await this.users.deleteRole(a, rid);
  }
}
