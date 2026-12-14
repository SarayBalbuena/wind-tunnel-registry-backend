import { Controller, Get, Query, UseGuards, Req } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { Request } from 'express';
import { UserDocument } from '../users/schemas/user.schema';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { TotalFlightTimeDto } from './dto/total-flight-time.dto';
import { PaymentStatusDto } from '../payments/dto/payment-status.dto';
import { PaymentsService } from '../payments/payments.service';
import { TotalFlightTimeByTypeDto } from './dto/total-flight-time-by-type.dto';

@ApiTags('Reports')
@ApiCookieAuth('access_token')
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly paymentsService: PaymentsService,
  ) {}

  @Get('total')
  @ApiOperation({ summary: 'Get total flight time' })
  @ApiResponse({ status: 200, type: TotalFlightTimeDto })
  @ApiQuery({
    name: 'date',
    required: false,
    type: String,
    description: 'Filter by date in YYYY-MM-DD format',
    example: '2026-03-15',
  })
  getTotal(@Query('date') date: string | undefined, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.reportsService.totalFlightTime(user._id.toString(), date);
  }

  @Get('total-by-type')
  @ApiOperation({ summary: 'Get total flight time grouped by type' })
  @ApiResponse({ status: 200, type: TotalFlightTimeByTypeDto })
  @ApiQuery({
    name: 'date',
    required: false,
    type: String,
    description: 'Filter by date in YYYY-MM-DD format',
    example: '2026-03-15',
  })
  getReportByType(
    @Query('date') date: string | undefined,
    @Req() req: Request,
  ) {
    const user = req.user as UserDocument;
    return this.reportsService.totalFlightTimeByType(user._id.toString(), date);
  }

  @Get('payments')
  @ApiOperation({
    summary: 'Get how much of the flown time is covered by purchases',
    description:
      'Per flight type: flown, covered, uncovered, pack balance, amount paid and estimated amount owed (null when a price is unknown).',
  })
  @ApiResponse({ status: 200, type: PaymentStatusDto })
  getPayments(@Req() req: Request) {
    const user = req.user as UserDocument;
    return this.paymentsService.getPaymentStatus(user._id.toString());
  }
}
