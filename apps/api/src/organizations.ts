import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { AuthModule, AuthService, visibleUser } from './auth';
import { digest, secret } from './crypto';
import { InvitationListInput, InviteInput, ListInput, MemberInput, MemberListInput, NameInput, page, TokenInput } from './dto';
import { Database, Infrastructure } from './infrastructure';
import { audit } from './procurement/records';
import { assertRoleChange, canManage, membership } from './rbac';

const uuid = new ParseUUIDPipe();
const invitationFields = { id: true, email: true, roles: true, createdAt: true, acceptedAt: true, expiresAt: true, revokedAt: true } satisfies Prisma.InvitationSelect;
const optionFields = { id: true, name: true } satisfies Prisma.DepartmentSelect;
const textMatch = (value: string) => ({ contains: value, mode: 'insensitive' as const });

@Injectable()
class OrganizationsService {
  constructor(private readonly db: Database, private readonly infra: Infrastructure) {}

  create(userId: string, sessionDigest: string, name: string) {
    return this.db.transaction(async tx => {
      const organization = await tx.organization.create({
        data: { name, members: { create: { userId, roles: ['OWNER'] } } }
      });
      await tx.session.update({ where: { digest: sessionDigest }, data: { activeOrganizationId: organization.id } });
      await audit(tx, organization.id, userId, 'organization', organization.id, 'organization_created');
      return organization;
    });
  }

  switch(organizationId: string, userId: string, sessionDigest: string) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, userId);
      await tx.session.update({ where: { digest: sessionDigest }, data: { activeOrganizationId: organizationId } });
      return { activeOrganizationId: organizationId };
    });
  }

  summary(organizationId: string, userId: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, userId);
      const [organization, members, departments, invitations, recent] = await Promise.all([
        tx.organization.findUniqueOrThrow({ where: { id: organizationId } }),
        tx.membership.count({ where: { organizationId } }),
        tx.department.count({ where: { organizationId } }),
        canManage(actor.roles) ? tx.invitation.count({ where: { organizationId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }) : Promise.resolve(null),
        tx.membership.findMany({
          where: { organizationId }, take: 5, orderBy: [{ joinedAt: 'desc' }, { userId: 'asc' }],
          select: { user: { select: visibleUser }, roles: true, joinedAt: true }
        })
      ]);
      return { organization, members, departments, invitations, recent, roles: actor.roles };
    });
  }

  update(organizationId: string, userId: string, name: string) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, userId, true);
      const saved = await tx.organization.update({ where: { id: organizationId }, data: { name } });
      await audit(tx, organizationId, userId, 'organization', organizationId, 'organization_updated');
      return saved;
    });
  }

  departments(organizationId: string, userId: string, filters: ListInput) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, userId);
      const where = { organizationId, name: filters.search ? textMatch(filters.search) : undefined };
      const [items, total] = await Promise.all([
        tx.department.findMany({ where, orderBy: [{ name: filters.order }, { id: 'asc' }], skip: filters.offset, take: filters.limit,
          select: { ...optionFields, _count: { select: { members: true } } } }),
        tx.department.count({ where })
      ]);
      return page(items, total, filters);
    });
  }

  saveDepartment(organizationId: string, userId: string, name: string, id?: string) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, userId, true);
      const department = id
        ? await tx.department.update({ where: { organizationId_id: { organizationId, id } }, data: { name } })
        : await tx.department.create({ data: { organizationId, name } });
      await audit(tx, organizationId, userId, 'department', department.id, id ? 'department_updated' : 'department_created', { departmentId: department.id });
      return department;
    });
  }

  removeDepartment(organizationId: string, userId: string, id: string) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, userId, true);
      const where = { organizationId_id: { organizationId, id } };
      if (!await tx.department.findUnique({ where })) throw new NotFoundException('Department not found.');
      if (await tx.membership.count({ where: { organizationId, departmentId: id } })) {
        throw new ConflictException('Move employees out of this department before deleting it.');
      }
      await tx.department.delete({ where });
      await audit(tx, organizationId, userId, 'department', id, 'department_deleted', { departmentId: id });
      return { ok: true };
    });
  }

  members(organizationId: string, userId: string, filters: MemberListInput) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, userId);
      const where: Prisma.MembershipWhereInput = {
        organizationId, roles: filters.role ? { has: filters.role } : undefined,
        user: filters.search ? { OR: [{ name: textMatch(filters.search) }, { email: textMatch(filters.search) }] } : undefined
      };
      const [items, total, options] = await Promise.all([
        tx.membership.findMany({ where, skip: filters.offset, take: filters.limit,
          orderBy: [{ user: { name: filters.order } }, { userId: 'asc' }],
          select: { user: { select: visibleUser }, roles: true, department: { select: optionFields }, joinedAt: true } }),
        tx.membership.count({ where }),
        canManage(actor.roles) ? tx.department.findMany({ where: { organizationId }, orderBy: { name: 'asc' }, select: optionFields }) : []
      ]);
      return { ...page(items, total, filters), options };
    });
  }

  changeMember(organizationId: string, userId: string, target: string, input?: MemberInput) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, userId, true);
      const current = await membership(tx, organizationId, target);
      if (!input || input.roles !== undefined) assertRoleChange(actor.roles, current.roles, input?.roles ?? []);
      if (input?.departmentId && !await tx.department.findUnique({
        where: { organizationId_id: { organizationId, id: input.departmentId } }
      })) throw new NotFoundException('Department not found.');
      const where = { organizationId_userId: { organizationId, userId: target } };
      const after = input ? await tx.membership.update({ where, data: { roles: input.roles, departmentId: input.departmentId },
        select: { roles: true, departmentId: true } }) : undefined;
      if (!input) await tx.membership.delete({ where });
      await audit(tx, organizationId, userId, 'membership', target, input ? 'membership_updated' : 'membership_removed', {}, undefined,
        { before: { roles: current.roles, departmentId: current.departmentId }, after });
      return { ok: true };
    });
  }

  invitations(organizationId: string, userId: string, filters: InvitationListInput) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, userId, true);
      const now = new Date();
      const statuses = {
        pending: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
        expired: { acceptedAt: null, revokedAt: null, expiresAt: { lte: now } },
        accepted: { acceptedAt: { not: null } },
        revoked: { revokedAt: { not: null } }
      };
      const where = { organizationId, email: filters.search ? textMatch(filters.search) : undefined,
        ...(filters.status ? statuses[filters.status] : {}) };
      const [items, total] = await Promise.all([
        tx.invitation.findMany({ where, select: invitationFields, skip: filters.offset, take: filters.limit,
          orderBy: [{ email: filters.order }, { id: 'asc' }] }),
        tx.invitation.count({ where })
      ]);
      return page(items, total, filters);
    });
  }

  async invite(organizationId: string, userId: string, input: InviteInput) {
    const token = secret();
    const invitation = await this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, userId, true);
      const previous = await tx.invitation.findUnique({ where: { organizationId_email: { organizationId, email: input.email } } });
      assertRoleChange(actor.roles, previous && !previous.acceptedAt && !previous.revokedAt ? previous.roles : [], input.roles);
      if (await tx.membership.findFirst({ where: { organizationId, user: { email: input.email } } })) {
        throw new ConflictException('This person is already a member.');
      }
      const details = { roles: input.roles, digest: digest(token), expiresAt: new Date(Date.now() + 7 * 86400000) };
      const saved = await tx.invitation.upsert({
        where: { organizationId_email: { organizationId, email: input.email } }, select: invitationFields,
        create: { ...details, organizationId, email: input.email },
        update: { ...details, createdAt: new Date(), acceptedAt: null, revokedAt: null }
      });
      await audit(tx, organizationId, userId, 'invitation', saved.id, 'invitation_sent', { roles: saved.roles });
      return saved;
    });
    await this.infra.sendLink(input.email, 'You have been invited to an OpsFlow workspace', '/invite', token);
    return invitation;
  }

  revoke(organizationId: string, userId: string, id: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, userId, true);
      const invitation = await tx.invitation.findFirst({ where: { organizationId, id } });
      if (!invitation) throw new NotFoundException('Invitation not found.');
      assertRoleChange(actor.roles, invitation.roles, []);
      if (invitation.acceptedAt || invitation.revokedAt) throw new ConflictException('Only outstanding invitations can be revoked.');
      await tx.invitation.update({ where: { id, organizationId }, data: { revokedAt: new Date() } });
      await audit(tx, organizationId, userId, 'invitation', id, 'invitation_revoked');
      return { ok: true };
    });
  }

  accept(user: { id: string; email: string }, sessionDigest: string, token: string) {
    return this.db.transaction(async tx => {
      const invitation = await tx.invitation.findUnique({ where: { digest: digest(token) } });
      if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= new Date()) {
        throw new BadRequestException('This invitation is no longer available.');
      }
      if (invitation.email !== user.email) throw new ForbiddenException('Sign in with the email address that was invited.');
      const { organizationId, roles, id } = invitation;
      if (roles.includes('OWNER')) throw new ForbiddenException('This invitation has an invalid role.');
      await tx.membership.upsert({
        where: { organizationId_userId: { organizationId, userId: user.id } }, update: {},
        create: { organizationId, userId: user.id, roles }
      });
      await tx.invitation.update({ where: { id, organizationId }, data: { acceptedAt: new Date() } });
      await audit(tx, organizationId, user.id, 'invitation', id, 'invitation_accepted', { roles });
      await tx.session.update({ where: { digest: sessionDigest }, data: { activeOrganizationId: organizationId } });
      return { activeOrganizationId: organizationId };
    });
  }
}

@ApiTags('Organizations')
@ApiCookieAuth()
@Controller('organizations')
class OrganizationsController {
  constructor(private readonly auth: AuthService, private readonly orgs: OrganizationsService) {}

  private async actor(req: Request) { return (await this.auth.identify(req)).userId; }

  @Post() async create(@Req() req: Request, @Body() body: NameInput) {
    const session = await this.auth.identify(req);
    return this.orgs.create(session.userId, session.digest, body.name);
  }
  @Post('accept-invitation') @HttpCode(200) async accept(@Req() req: Request, @Body() body: TokenInput) {
    const session = await this.auth.identify(req);
    return this.orgs.accept(session.user, session.digest, body.token);
  }
  @Post(':org/switch') @HttpCode(200) async switch(@Req() req: Request, @Param('org', uuid) org: string) {
    const session = await this.auth.identify(req);
    return this.orgs.switch(org, session.userId, session.digest);
  }
  @Get(':org') async summary(@Req() req: Request, @Param('org', uuid) org: string) {
    return this.orgs.summary(org, await this.actor(req));
  }
  @Patch(':org') async update(@Req() req: Request, @Param('org', uuid) org: string, @Body() body: NameInput) {
    return this.orgs.update(org, await this.actor(req), body.name);
  }
  @Get(':org/departments') async departments(@Req() req: Request, @Param('org', uuid) org: string, @Query() filters: ListInput) {
    return this.orgs.departments(org, await this.actor(req), filters);
  }
  @Post(':org/departments') async createDept(@Req() req: Request, @Param('org', uuid) org: string, @Body() body: NameInput) {
    return this.orgs.saveDepartment(org, await this.actor(req), body.name);
  }
  @Patch(':org/departments/:id') async changeDept(@Req() req: Request, @Param('org', uuid) org: string, @Param('id', uuid) id: string, @Body() body: NameInput) {
    return this.orgs.saveDepartment(org, await this.actor(req), body.name, id);
  }
  @Delete(':org/departments/:id') async deleteDept(@Req() req: Request, @Param('org', uuid) org: string, @Param('id', uuid) id: string) {
    return this.orgs.removeDepartment(org, await this.actor(req), id);
  }
  @Get(':org/members') async members(@Req() req: Request, @Param('org', uuid) org: string, @Query() filters: MemberListInput) {
    return this.orgs.members(org, await this.actor(req), filters);
  }
  @Patch(':org/members/:id') async changeMember(@Req() req: Request, @Param('org', uuid) org: string, @Param('id', uuid) id: string, @Body() body: MemberInput) {
    return this.orgs.changeMember(org, await this.actor(req), id, body);
  }
  @Delete(':org/members/:id') async deleteMember(@Req() req: Request, @Param('org', uuid) org: string, @Param('id', uuid) id: string) {
    return this.orgs.changeMember(org, await this.actor(req), id);
  }
  @Get(':org/invitations') async invitations(@Req() req: Request, @Param('org', uuid) org: string, @Query() filters: InvitationListInput) {
    return this.orgs.invitations(org, await this.actor(req), filters);
  }
  @Post(':org/invitations') async invite(@Req() req: Request, @Param('org', uuid) org: string, @Body() body: InviteInput) {
    return this.orgs.invite(org, await this.actor(req), body);
  }
  @Delete(':org/invitations/:id') async revoke(@Req() req: Request, @Param('org', uuid) org: string, @Param('id', uuid) id: string) {
    return this.orgs.revoke(org, await this.actor(req), id);
  }
}

@Module({ imports: [AuthModule], controllers: [OrganizationsController], providers: [OrganizationsService] })
export class OrganizationsModule {}
