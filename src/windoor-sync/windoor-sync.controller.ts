import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { UserDocument } from '../users/schemas/user.schema';
import { PendingSlotResponseDto } from './dto/pending-slot-response.dto';
import { SyncHistoryDto } from './dto/sync-history.dto';
import { SyncHistoryEstimateDto } from './dto/sync-history-estimate.dto';
import { SyncHistoryStatusDto } from './dto/sync-history-status.dto';
import { SyncResultDto } from './dto/sync-result.dto';
import { SyncSettingsResponseDto } from './dto/sync-settings-response.dto';
import { SyncWindoorDto } from './dto/sync-windoor.dto';
import { UpdateSyncSettingsDto } from './dto/update-sync-settings.dto';
import { WindoorSyncService } from './windoor-sync.service';

export const HISTORY_THROTTLE_TTL_MS = 24 * 60 * 60 * 1000;

@ApiTags('Windoor sync')
@ApiCookieAuth('access_token')
@Controller('sync')
@UseGuards(JwtAuthGuard)
export class WindoorSyncController {
  constructor(private readonly service: WindoorSyncService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Schedule sync settings of the user' })
  @ApiResponse({ status: 200, type: SyncSettingsResponseDto })
  getSettings(@Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.getSettings(user._id.toString());
  }

  @Put('settings')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Set the names you appear under on the tunnel schedule',
  })
  @ApiResponse({ status: 200, type: SyncSettingsResponseDto })
  @ApiResponse({
    status: 403,
    description: 'Sync is not enabled for this user',
  })
  updateSettings(@Body() dto: UpdateSyncSettingsDto, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.updateSettings(user._id.toString(), dto);
  }

  @Post('windoor')
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  @ApiOperation({
    summary: 'Sync flights from the tunnel schedule (max 31 days per call)',
  })
  @ApiResponse({ status: 200, type: SyncResultDto })
  sync(@Body() dto: SyncWindoorDto, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.sync(user._id.toString(), dto);
  }

  @Post('windoor/history')
  @UseGuards(ThrottlerGuard)
  // Each scan reads about six months: a few a day per user is plenty
  @Throttle({ 'windoor-sync': { limit: 4, ttl: HISTORY_THROTTLE_TTL_MS } })
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Scan the next period of the history (about six months) in the background; read the progress with GET',
  })
  @ApiResponse({ status: 202, type: SyncHistoryStatusDto })
  @ApiResponse({ status: 409, description: 'A scan is already running' })
  @ApiResponse({
    status: 429,
    description:
      'At most four history scans per user every 24 hours, and 15 minutes between them',
  })
  startHistory(@Body() dto: SyncHistoryDto, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.startHistory(user._id.toString(), dto.from, dto.to);
  }

  @Get('windoor/history/estimate')
  @ApiOperation({
    summary:
      'What the next history scan would read and roughly how long it takes',
  })
  @ApiResponse({ status: 200, type: SyncHistoryEstimateDto })
  estimateHistory(@Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.estimateHistory(user._id.toString());
  }

  @Delete('windoor/history')
  @ApiOperation({
    summary: 'Stop the history scan; it ends after the day it is reading',
  })
  @ApiResponse({ status: 200, type: SyncHistoryStatusDto })
  cancelHistory(@Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.cancelHistory(user._id.toString());
  }

  @Get('windoor/history')
  @ApiOperation({ summary: 'Progress of the history scan' })
  @ApiResponse({ status: 200, type: SyncHistoryStatusDto })
  getHistory(@Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.getHistory(user._id.toString());
  }

  @Get('pending')
  @ApiOperation({
    summary: 'Shared sessions detected, waiting for confirmation',
  })
  @ApiResponse({ status: 200, type: [PendingSlotResponseDto] })
  findPending(@Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.findPending(user._id.toString());
  }

  @Post('pending/:id/confirm')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm a detected session and create its entry' })
  confirm(@Param('id') id: string, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.confirm(id, user._id.toString());
  }

  @Post('pending/:id/dismiss')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Dismiss a detected session; it will not come back',
  })
  dismiss(@Param('id') id: string, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.dismiss(id, user._id.toString());
  }
}
