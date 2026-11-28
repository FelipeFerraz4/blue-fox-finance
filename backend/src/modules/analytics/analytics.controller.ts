import { Controller, Get, Query } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto, ItemSearchQueryDto } from './dto/analytics-query.dto';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { FINANCE_ACCESS_ROLES } from '../auth/roles.constants';
import { BillScheduleHelper } from '../../common/helpers/bill-schedule.helper';

@Roles(...FINANCE_ACCESS_ROLES)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get()
  getOverview(
    @CurrentUser('sub') userId: string,
    @Query() query: AnalyticsQueryDto,
  ) {
    const year = query.year ?? Number(BillScheduleHelper.currentMonth().slice(0, 4));
    return this.analyticsService.getOverview(userId, year, query.basis ?? 'fatura');
  }

  @Get('items')
  getItemCatalog(@CurrentUser('sub') userId: string) {
    return this.analyticsService.getItemCatalog(userId);
  }

  @Get('item-search')
  analyzeItem(
    @CurrentUser('sub') userId: string,
    @Query() query: ItemSearchQueryDto,
  ) {
    return this.analyticsService.analyzeItem(userId, query.q ?? '', query.year);
  }

  @Get('stores')
  getStoreCatalog(@CurrentUser('sub') userId: string) {
    return this.analyticsService.getStoreCatalog(userId);
  }

  @Get('store-search')
  analyzeStore(
    @CurrentUser('sub') userId: string,
    @Query() query: ItemSearchQueryDto,
  ) {
    return this.analyticsService.analyzeStore(userId, query.q ?? '', query.year);
  }
}
