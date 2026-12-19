import { ForbiddenException } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { canManage } from '../rbac';

export const canApproveInvoices = (roles: Role[]) => roles.includes('FINANCE_OFFICER');
export const canAccessPayables = (roles: Role[]) => canManage(roles) || canApproveInvoices(roles);
export const financeRoles: Role[] = ['FINANCE_OFFICER'];
export function assertPayables(roles: Role[]) {
  if (!canAccessPayables(roles)) throw new ForbiddenException('You cannot access accounts payable.');
}
export function assertFinance(roles: Role[]) {
  if (!canApproveInvoices(roles)) throw new ForbiddenException('Only finance officers can authorize this action.');
}
