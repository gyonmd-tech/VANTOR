import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  approvalListQuerySchema,
  approvalRuleInputSchema,
  decideApprovalSchema,
  P,
  testApprovalSchema,
  type ApprovalListQuery,
  type ApprovalRuleInputDto,
  type DecideApprovalDto,
  type TestApprovalDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../../platform/auth/actor.js';
import { ApprovalsService } from '../application/approvals.service.js';

const id = { schema: z.uuid('ID tidak valid') };

@Controller()
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  // Inbox: any signed-in user (what they see is scoped to their roles/branches).
  @Get('approvals')
  list(@CurrentActor() a: Actor, @Query({ schema: approvalListQuerySchema }) q: ApprovalListQuery) {
    return this.approvals.list(a, q);
  }

  @Get('approvals/count')
  async count(@CurrentActor() a: Actor) {
    return { pending: await this.approvals.countMine(a) };
  }

  @Get('approvals/:id')
  get(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.approvals.get(a, rid);
  }

  @Post('approvals/:id/decide')
  @HttpCode(200)
  @RequirePermission(P.approval.decide)
  decide(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Body({ schema: decideApprovalSchema }) dto: DecideApprovalDto) {
    return this.approvals.decide(a, rid, dto);
  }

  @Post('approvals/:id/cancel')
  @HttpCode(204)
  async cancel(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    await this.approvals.cancelOwn(a, rid);
  }

  @Get('approval-rules')
  @RequirePermission(P.approvalRule.manage)
  listRules(@CurrentActor() a: Actor) {
    return this.approvals.listRules(a);
  }

  @Post('approval-rules')
  @RequirePermission(P.approvalRule.manage)
  createRule(@CurrentActor() a: Actor, @Body({ schema: approvalRuleInputSchema }) dto: ApprovalRuleInputDto) {
    return this.approvals.createRule(a, dto);
  }

  @Patch('approval-rules/:id')
  @RequirePermission(P.approvalRule.manage)
  updateRule(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Body({ schema: approvalRuleInputSchema }) dto: ApprovalRuleInputDto) {
    return this.approvals.updateRule(a, rid, dto);
  }

  @Delete('approval-rules/:id')
  @HttpCode(204)
  @RequirePermission(P.approvalRule.manage)
  async deleteRule(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    await this.approvals.deleteRule(a, rid);
  }

  @Post('approval-rules/test')
  @RequirePermission(P.approvalRule.manage)
  test(@CurrentActor() a: Actor, @Body({ schema: testApprovalSchema }) dto: TestApprovalDto) {
    return this.approvals.submitTest(a, dto);
  }
}
