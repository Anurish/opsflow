import { Body, CanActivate, Controller, createParamDecorator, Delete, ExecutionContext, Get, HttpCode, Injectable,
  Module, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthModule, AuthService } from '../auth';
import { allocationInput, budgetInput, catalogueInput, catalogueList, decisionInput, draftInput, editInput, listInput,
  parse, requestList, revisionInput, supplierInput, supplierList, workflowInput } from './input';
import { ProcurementNotifications } from './notifications';
import { ProcurementRecords } from './records';
import { Requisitions } from './requisitions';

const uuid = new ParseUUIDPipe();
type AuthenticatedRequest = Request & { procurementActor: string };

@Injectable()
class ProcurementSession implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    request.procurementActor = (await this.auth.identify(request)).userId;
    return true;
  }
}
const Actor = createParamDecorator((_: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<AuthenticatedRequest>().procurementActor);

@ApiTags('Procurement records')
@ApiCookieAuth()
@UseGuards(ProcurementSession)
@Controller('organizations/:org/procurement')
class RecordsController {
  constructor(private readonly records: ProcurementRecords) {}

  @Get('context')
  context(@Param('org', uuid) org: string, @Actor() actor: string) {
    return this.records.context(org, actor);
  }
  @Get('suppliers')
  suppliers(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.records.suppliers(org, actor, parse(supplierList, query));
  }
  @Get('suppliers/:id')
  supplier(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) {
    return this.records.supplier(org, actor, id);
  }
  @Post('suppliers')
  createSupplier(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.records.saveSupplier(org, actor, parse(supplierInput, body));
  }
  @Patch('suppliers/:id')
  editSupplier(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.records.saveSupplier(org, actor, parse(supplierInput, body), id);
  }
  @Delete('suppliers/:id')
  archiveSupplier(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) {
    return this.records.archiveSupplier(org, actor, id);
  }
  @Get('catalogue')
  catalogue(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.records.catalogue(org, actor, parse(catalogueList, query));
  }
  @Post('catalogue')
  addItem(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.records.saveCatalogue(org, actor, parse(catalogueInput, body));
  }
  @Patch('catalogue/:id')
  editItem(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.records.saveCatalogue(org, actor, parse(catalogueInput, body), id);
  }
  @Get('budgets')
  budgets(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.records.budgets(org, actor, parse(listInput, query));
  }
  @Post('budgets')
  createBudget(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.records.createBudget(org, actor, parse(budgetInput, body));
  }
  @Patch('budgets/:id')
  allocate(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.records.allocate(org, actor, id, parse(allocationInput, body));
  }
  @Get('workflows')
  workflows(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.records.workflows(org, actor, parse(listInput, query));
  }
  @Post('workflows')
  publish(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.records.publish(org, actor, parse(workflowInput, body));
  }
  @Get('audit')
  history(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.records.history(org, actor, parse(listInput, query));
  }
}

@ApiTags('Purchase requisitions')
@ApiCookieAuth()
@UseGuards(ProcurementSession)
@Controller('organizations/:org/procurement')
class RequisitionsController {
  constructor(private readonly requests: Requisitions, private readonly notifications: ProcurementNotifications) {}

  @Get('requisitions')
  list(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.requests.list(org, actor, parse(requestList, query));
  }
  @Get('approvals')
  inbox(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.requests.list(org, actor, parse(requestList, query), true);
  }
  @Get('requisitions/:id')
  detail(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) {
    return this.requests.get(org, actor, id);
  }
  @Post('requisitions')
  draft(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.requests.save(org, actor, parse(draftInput, body));
  }
  @Patch('requisitions/:id')
  edit(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    const { revision, ...draft } = parse(editInput, body);
    return this.requests.save(org, actor, draft, { id, revision });
  }
  @Post('requisitions/:id/submit') @HttpCode(200)
  submit(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.requests.submit(org, actor, id, parse(revisionInput, body).revision);
  }
  @Post('requisitions/:id/cancel') @HttpCode(200)
  cancel(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.requests.cancel(org, actor, id, parse(revisionInput, body).revision);
  }
  @Post('requisitions/:id/decision') @HttpCode(200)
  decide(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.requests.decide(org, actor, id, parse(decisionInput, body));
  }
  @Get('notifications')
  listNotifications(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.notifications.list(org, actor, parse(listInput, query));
  }
  @Post('notifications/:id/read') @HttpCode(200)
  readNotification(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) {
    return this.notifications.read(org, actor, id);
  }
}

@Module({ imports: [AuthModule], controllers: [RecordsController, RequisitionsController],
  providers: [ProcurementSession, ProcurementRecords, Requisitions, ProcurementNotifications] })
export class ProcurementModule {}
