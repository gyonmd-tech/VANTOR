import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { appearanceInputSchema, imageUploadSchema, notifyInputSchema, pinSetSchema, profileInputSchema, workspacePrefSchema } from '@vantor/contracts';
import { CurrentActor, type Actor } from '../../../../platform/auth/actor.js';
import { ProfileService } from '../application/profile.service.js';

const id = { schema: z.uuid('ID tidak valid') };
type Out<T extends z.ZodType> = z.output<T>;

/** Own profile (any signed-in user) and colleague cards & pictures (same company). */
@Controller()
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get('me/profile')
  me(@CurrentActor() a: Actor) {
    return this.profiles.me(a);
  }

  @Get('me/activity')
  activity(@CurrentActor() a: Actor) {
    return this.profiles.activity(a);
  }

  @Put('me/profile')
  update(@CurrentActor() a: Actor, @Body({ schema: profileInputSchema }) dto: Out<typeof profileInputSchema>) {
    return this.profiles.update(a, dto);
  }

  @Put('me/appearance')
  appearance(@CurrentActor() a: Actor, @Body({ schema: appearanceInputSchema }) dto: Out<typeof appearanceInputSchema>) {
    return this.profiles.appearance(a, dto);
  }

  @Put('me/notifications')
  notify(@CurrentActor() a: Actor, @Body({ schema: notifyInputSchema }) dto: Out<typeof notifyInputSchema>) {
    return this.profiles.notify(a, dto);
  }

  @Get('me/workspace')
  workspace(@CurrentActor() a: Actor) {
    return this.profiles.workspace(a);
  }

  @Put('me/workspace')
  setWorkspace(@CurrentActor() a: Actor, @Body({ schema: workspacePrefSchema }) dto: Out<typeof workspacePrefSchema>) {
    return this.profiles.setWorkspace(a, dto);
  }

  @Put('me/pin')
  pin(@CurrentActor() a: Actor, @Body({ schema: pinSetSchema }) dto: Out<typeof pinSetSchema>) {
    return this.profiles.setPin(a, dto);
  }

  @Post('me/photo')
  @HttpCode(200)
  photo(@CurrentActor() a: Actor, @Body({ schema: imageUploadSchema }) dto: Out<typeof imageUploadSchema>) {
    return this.profiles.setImage(a, 'photo', dto.dataUrl);
  }

  @Delete('me/photo')
  removePhoto(@CurrentActor() a: Actor) {
    return this.profiles.setImage(a, 'photo', null);
  }

  @Post('me/banner')
  @HttpCode(200)
  banner(@CurrentActor() a: Actor, @Body({ schema: imageUploadSchema }) dto: Out<typeof imageUploadSchema>) {
    return this.profiles.setImage(a, 'banner', dto.dataUrl);
  }

  @Delete('me/banner')
  removeBanner(@CurrentActor() a: Actor) {
    return this.profiles.setImage(a, 'banner', null);
  }

  @Delete('me/sessions/:sid')
  @HttpCode(204)
  async revoke(@CurrentActor() a: Actor, @Param('sid', { schema: z.string().regex(/^[0-9a-f]{16}$/) }) sid: string) {
    await this.profiles.revokeSession(a, sid);
  }

  @Get('users/cards')
  cards(@CurrentActor() a: Actor, @Query({ schema: z.object({ ids: z.string().max(8000) }) }) q: { ids: string }) {
    return this.profiles.cards(a, q.ids.split(',').filter((x) => /^[0-9a-f-]{36}$/.test(x)));
  }

  @Get('users/:id/photo')
  async userPhoto(@CurrentActor() a: Actor, @Param('id', id) uid: string, @Res() res: Response) {
    this.send(res, await this.profiles.image(a, uid, 'photo'));
  }

  @Get('users/:id/banner')
  async userBanner(@CurrentActor() a: Actor, @Param('id', id) uid: string, @Res() res: Response) {
    this.send(res, await this.profiles.image(a, uid, 'banner'));
  }

  /** Versioned URLs (?v=) → cache for a year; private, sniffing off. */
  private send(res: Response, img: { bytes: Buffer; type: string } | null) {
    if (!img) throw new NotFoundException();
    res.setHeader('Content-Type', img.type);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(img.bytes);
  }
}
