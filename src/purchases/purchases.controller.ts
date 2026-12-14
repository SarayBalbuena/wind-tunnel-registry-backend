import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { UserDocument } from '../users/schemas/user.schema';
import { CreatePurchaseDto } from './dto/create-purchase.dto';
import { PurchaseResponseDto } from './dto/purchase-response.dto';
import { UpdatePurchaseDto } from './dto/update-purchase.dto';
import { PurchasesService } from './purchases.service';

@ApiTags('Purchases')
@ApiCookieAuth('access_token')
@Controller('purchases')
@UseGuards(JwtAuthGuard)
export class PurchasesController {
  constructor(private readonly service: PurchasesService) {}

  @Post()
  @ApiOperation({ summary: 'Register a purchase (pack, bundle or sessions)' })
  @ApiResponse({ status: 201, type: PurchaseResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Inconsistent quantities or prices',
  })
  create(@Body() dto: CreatePurchaseDto, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.create(user._id.toString(), dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List purchases with how much of each has been used',
  })
  @ApiResponse({ status: 200, type: [PurchaseResponseDto] })
  list(@Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.findAll(user._id.toString());
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a purchase' })
  @ApiResponse({ status: 200, type: PurchaseResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Inconsistent quantities or prices',
  })
  @ApiResponse({ status: 404, description: 'Purchase not found' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePurchaseDto,
    @Req() req: Request,
  ) {
    const user = req.user as UserDocument;
    return this.service.update(id, user._id.toString(), dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a purchase' })
  @ApiResponse({ status: 200, description: 'Purchase deleted successfully' })
  @ApiResponse({ status: 404, description: 'Purchase not found' })
  remove(@Param('id') id: string, @Req() req: Request) {
    const user = req.user as UserDocument;
    return this.service.remove(id, user._id.toString());
  }
}
