import { Body, Controller, Get, Headers, HttpCode, Module, Param, Patch, Post, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthModule } from '../auth';
import { listInput, parse } from '../procurement/input';
import { Actor, TenantSession, tenantUuid as uuid } from '../tenant-session';
import { actionInput, editInput, invoiceInput, invoiceList, paymentInput, paymentList, policyInput, retryInput, serviceInput } from './input';
import { Invoices } from './invoices';
import { Payments } from './payments';
import { LocalPaymentSimulator, PAYMENT_PROVIDER } from './provider';
import { ServiceAcceptances } from './services';
import { Attachments, maxInvoiceFile, type Upload } from './storage';
import { PaymentWorker } from './worker';

@ApiTags('Accounts payable')
@ApiCookieAuth()
@UseGuards(TenantSession)
@Controller('organizations/:org/payables')
class PayablesController {
  constructor(private readonly invoices: Invoices, private readonly files: Attachments) {}
  @Get('context') context(@Param('org', uuid) org: string, @Actor() actor: string) { return this.invoices.context(org, actor); }
  @Get('overview') overview(@Param('org', uuid) org: string, @Actor() actor: string) { return this.invoices.overview(org, actor); }
  @Get('orders') orders(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) { return this.invoices.orders(org, actor, parse(listInput, query)); }
  @Get('orders/:id') order(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) { return this.invoices.order(org, actor, id); }
  @Get('invoices') list(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) { return this.invoices.list(org, actor, parse(invoiceList, query)); }
  @Get('invoices/:id') get(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) { return this.invoices.get(org, actor, id); }
  @Post('invoices') create(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) { return this.invoices.save(org, actor, parse(invoiceInput, body)); }
  @Patch('invoices/:id') edit(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    const input = parse(editInput, body);
    return this.invoices.save(org, actor, input.invoice, { id, revision: input.revision });
  }
  @Post('invoices/:id/action') @HttpCode(200)
  action(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.invoices.action(org, actor, id, parse(actionInput, body));
  }
  @Get('policies') policies(@Param('org', uuid) org: string, @Actor() actor: string) { return this.invoices.policies(org, actor); }
  @Post('policies') @HttpCode(200)
  configure(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) { return this.invoices.configure(org, actor, parse(policyInput, body)); }
  @Post('invoices/:id/attachments') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxInvoiceFile, files: 1, fields: 0, parts: 2 } }))
  upload(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @UploadedFile() file?: Upload) {
    return this.files.upload(org, actor, id, file);
  }
  @Get('invoices/:id/attachments/:file')
  async download(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Param('file', uuid) file: string) {
    const download = await this.files.download(org, actor, id, file);
    return new StreamableFile(download.bytes, { type: 'application/pdf', disposition: 'attachment; filename="' + download.name + '"' });
  }
}

@ApiTags('Simulated supplier payments')
@ApiCookieAuth()
@UseGuards(TenantSession)
@Controller('organizations/:org/payables')
class PaymentsController {
  constructor(private readonly payments: Payments, private readonly services: ServiceAcceptances) {}
  @Get('payments') list(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.payments.list(org, actor, parse(paymentList, query));
  }
  @Post('invoices/:id/payments') authorize(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.payments.authorize(org, actor, id, parse(paymentInput, body));
  }
  @Post('payments/:id/retry') @HttpCode(200)
  retry(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.payments.retry(org, actor, id, parse(retryInput, body));
  }
  @Post('payments/:id/reconcile') @HttpCode(200)
  reconcile(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) {
    return this.payments.reconcile(org, actor, id);
  }
  @Post('orders/:id/service-acceptances')
  accept(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.services.record(org, actor, id, parse(serviceInput, body));
  }
}

@Controller('payables/webhooks')
class SimulatorController {
  constructor(private readonly worker: PaymentWorker) {}
  @Post('simulator') @HttpCode(200)
  result(@Req() request: Request & { simulatorRawBody?: Buffer }, @Headers('x-opsflow-timestamp') timestamp?: string,
    @Headers('x-opsflow-signature') signature?: string) {
    return this.worker.webhook(request.simulatorRawBody, timestamp, signature);
  }
}

@Module({ imports: [AuthModule], controllers: [PayablesController, PaymentsController, SimulatorController],
  providers: [TenantSession, Invoices, Attachments, Payments, PaymentWorker, ServiceAcceptances, { provide: PAYMENT_PROVIDER, useClass: LocalPaymentSimulator }] })
export class PayablesModule {}
