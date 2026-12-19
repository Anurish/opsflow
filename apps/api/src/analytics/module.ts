import { Controller, Get, Module, Param, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AuthModule } from '../auth';
import { parse } from '../procurement/input';
import { Actor, TenantSession, tenantUuid as uuid } from '../tenant-session';
import { AuditHistory } from './audit';
import { reportCsv, reportPdf } from './exports';
import { auditInput, dashboardInput, exportInput, reportInput, reportNames } from './scope';
import { Analytics } from './service';

@ApiTags('Analytics')
@ApiCookieAuth()
@UseGuards(TenantSession)
@Controller('organizations/:org/analytics')
class AnalyticsController {
  constructor(private readonly analytics: Analytics, private readonly audit: AuditHistory) {}

  @Get('context') context(@Param('org', uuid) org: string, @Actor() actor: string) {
    return this.analytics.context(org, actor);
  }

  @Get('dashboard') dashboard(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.analytics.dashboard(org, actor, parse(dashboardInput, query));
  }

  @Get('audit') activity(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.audit.list(org, actor, parse(auditInput, query));
  }

  @Get('reports/:name') report(@Param('org', uuid) org: string, @Actor() actor: string, @Param('name') name: string, @Query() query: unknown) {
    const input = parse(reportInput, query);
    return this.analytics.report(org, actor, parse(z.enum(reportNames), name), input, input);
  }

  @Get('reports/:name/export/:format')
  async exportReport(@Param('org', uuid) org: string, @Actor() actor: string, @Param('name') name: string,
    @Param('format') requested: string, @Query() query: unknown) {
    const reportName = parse(z.enum(reportNames), name);
    const format = parse(z.enum(['csv','pdf']), requested);
    const input = parse(exportInput, query);
    const report = await this.analytics.report(org, actor, reportName, input);
    const buffer = format === 'csv' ? reportCsv(report) : await reportPdf(report, input);
    return new StreamableFile(buffer, { type: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf',
      disposition: 'attachment; filename="opsflow-' + reportName + '.' + format + '"' });
  }
}

@Module({ imports: [AuthModule], controllers: [AnalyticsController], providers: [TenantSession, Analytics, AuditHistory] })
export class AnalyticsModule {}
