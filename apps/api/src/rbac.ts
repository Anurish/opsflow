import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';

export const canManage = (roles: Role[]) => roles.includes('OWNER') || roles.includes('ADMIN');

export async function membership(tx: Prisma.TransactionClient, organizationId: string, userId: string, write = false) {
  const member = await tx.membership.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  if (!member) throw new NotFoundException('Organization not found.');
  if (write && !canManage(member.roles)) throw new ForbiddenException('You do not have permission to manage this organization.');
  return member;
}

export function assertRoleChange(actor: Role[], previous: Role[], next: Role[]) {
  if (previous.includes('OWNER') || next.includes('OWNER')) {
    throw new ForbiddenException('The organization owner is protected.');
  }
  if (!actor.includes('OWNER') && (previous.includes('ADMIN') || next.includes('ADMIN'))) {
    throw new ForbiddenException('Only the owner can manage administrators.');
  }
}
