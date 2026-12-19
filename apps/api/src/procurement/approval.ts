import { ConflictException } from '@nestjs/common';
import { Prisma, type ApprovalScope, type Role } from '@prisma/client';
import { key } from './records';

type Actor = { userId: string; roles: Role[]; departmentId: string | null };
type Stage = { role: Role; scope: ApprovalScope };
type Subject = { requesterId: string; departmentId: string };
type Tx = Prisma.TransactionClient;

export function eligible(actor: Actor, stage: Stage, subject: Subject) {
  return actor.userId !== subject.requesterId && actor.roles.includes(stage.role)
    && (stage.scope === 'ORGANIZATION' || actor.departmentId === subject.departmentId);
}

export function stageAudience(organizationId: string, subject: Subject, stage: Stage): Prisma.MembershipWhereInput {
  return {
    organizationId, userId: { not: subject.requesterId }, roles: { has: stage.role },
    departmentId: stage.scope === 'DEPARTMENT' ? subject.departmentId : undefined,
    user: { verifiedAt: { not: null } }
  };
}

export function openStages(actor: Actor): Prisma.ApprovalStageWhereInput {
  return { role: { in: actor.roles }, openedAt: { not: null }, decision: null,
    run: { resolvedAt: null },
    OR: [{ scope: 'ORGANIZATION' }, { scope: 'DEPARTMENT', run: { requisition: { departmentId: actor.departmentId ?? '' } } }]
  };
}

export async function planApproval(tx: Tx, organizationId: string, subject: Subject & { currency: string; total: Prisma.Decimal }) {
  const workflow = await tx.approvalWorkflow.findFirst({
    where: { organizationId, departmentId: subject.departmentId, currency: subject.currency },
    orderBy: { version: 'desc' },
    select: { id: true, version: true, rules: {
      where: { minimum: { lte: subject.total } }, orderBy: { position: 'asc' },
      select: { label: true, position: true, role: true, scope: true }
    } }
  });
  if (!workflow?.rules.length) throw new ConflictException('No approval workflow is configured for this department and currency.');
  for (const stage of workflow.rules) {
    const approver = await tx.membership.findFirst({ where: stageAudience(organizationId, subject, stage), select: { userId: true } });
    if (!approver) throw new ConflictException('No eligible approver is assigned to ' + stage.label + '.');
  }
  return workflow;
}

export async function openStage(tx: Tx, organizationId: string, stageId: string) {
  await tx.approvalStage.update({ where: key(organizationId, stageId), data: { openedAt: new Date() }, select: { id: true } });
}
