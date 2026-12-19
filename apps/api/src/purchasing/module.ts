import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { AuthModule } from '../auth';
import { listInput, parse } from '../procurement/input';
import { Actor, TenantSession, tenantUuid as uuid } from '../tenant-session';
import { adjustmentInput, movementList, orderInput, orderList, receiptInput, stockList, thresholdInput, transferInput, transitionInput,
  warehouseInput, warehouseList } from './input';
import { PurchaseOrders } from './orders';
import { purchaseOrderPdf } from './pdf';
import { Inventory } from './stock';

@ApiTags('Purchase orders and receipts')
@ApiCookieAuth()
@UseGuards(TenantSession)
@Controller('organizations/:org/purchasing')
class OrdersController {
  constructor(private readonly orders: PurchaseOrders) {}

  @Get('context') context(@Param('org', uuid) org: string, @Actor() actor: string) {
    return this.orders.context(org, actor);
  }
  @Get('eligible') eligible(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.orders.eligible(org, actor, parse(listInput, query));
  }
  @Get('orders') list(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.orders.list(org, actor, parse(orderList, query));
  }
  @Post('orders') create(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.orders.create(org, actor, parse(orderInput, body));
  }
  @Get('orders/:id') get(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) {
    return this.orders.get(org, actor, id);
  }
  @Get('orders/:id/pdf') async pdf(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string) {
    const order = await this.orders.get(org, actor, id);
    const content = await purchaseOrderPdf(order);
    return new StreamableFile(content, { type: 'application/pdf', disposition: 'attachment; filename="' + order.number + '.pdf"' });
  }
  @Post('orders/:id/transition') @HttpCode(200)
  transition(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.orders.transition(org, actor, id, parse(transitionInput, body));
  }
  @Get('orders/:id/receipts') receipts(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Query() query: unknown) {
    return this.orders.receipts(org, actor, id, parse(listInput, query));
  }
  @Post('orders/:id/receipts') receive(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.orders.receive(org, actor, id, parse(receiptInput, body));
  }
}

@ApiTags('Warehouse inventory')
@ApiCookieAuth()
@UseGuards(TenantSession)
@Controller('organizations/:org/purchasing')
class InventoryController {
  constructor(private readonly inventory: Inventory) {}

  @Get('warehouses') warehouses(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.inventory.warehouses(org, actor, parse(warehouseList, query));
  }
  @Post('warehouses') create(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.inventory.saveWarehouse(org, actor, parse(warehouseInput, body));
  }
  @Patch('warehouses/:id') edit(@Param('org', uuid) org: string, @Actor() actor: string, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.inventory.saveWarehouse(org, actor, parse(warehouseInput, body), id);
  }
  @Get('inventory') stock(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.inventory.stock(org, actor, parse(stockList, query));
  }
  @Get('movements') movements(@Param('org', uuid) org: string, @Actor() actor: string, @Query() query: unknown) {
    return this.inventory.movements(org, actor, parse(movementList, query));
  }
  @Post('thresholds') @HttpCode(200) threshold(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.inventory.threshold(org, actor, parse(thresholdInput, body));
  }
  @Post('adjustments') adjustment(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.inventory.move(org, actor, parse(adjustmentInput, body));
  }
  @Post('transfers') transfer(@Param('org', uuid) org: string, @Actor() actor: string, @Body() body: unknown) {
    return this.inventory.move(org, actor, parse(transferInput, body));
  }
}

@Module({ imports: [AuthModule], controllers: [OrdersController, InventoryController], providers: [TenantSession, PurchaseOrders, Inventory] })
export class PurchasingModule {}
