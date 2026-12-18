import { PrismaClient, Role } from '@prisma/client';
import { hashPassword } from '../src/crypto';

import { PrismaPg } from '@prisma/adapter-pg';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const north = 'c604e21d-c0cb-47d0-a7e5-dfd5fd6dd552';
const field = '9879ac91-80b1-4cd0-b37c-dfc8e463c484';

async function seed() {
  const demoPassword = process.env.DEMO_PASSWORD;
  if (!demoPassword || demoPassword.length < 12) throw new Error('Set DEMO_PASSWORD to a local demo password of at least 12 characters.');
  const password = await hashPassword(demoPassword);
  const people: { name: string; local: string; roles: Role[]; department: string }[] = [
    { name: 'Maya Chen', local: 'owner', roles: ['OWNER'], department: 'Operations' },
    { name: 'Daniel Okafor', local: 'admin', roles: ['ADMIN'], department: 'Operations' },
    { name: 'Noor Patel', local: 'employee', roles: ['EMPLOYEE'], department: 'Finance' },
    { name: 'Elena Ruiz', local: 'elena', roles: ['DEPARTMENT_MANAGER', 'PROCUREMENT_OFFICER'], department: 'Procurement' },
    { name: 'Owen Brooks', local: 'owen', roles: ['WAREHOUSE_OFFICER'], department: 'Warehouse' },
    { name: 'Avery Morgan', local: 'avery', roles: ['FINANCE_OFFICER'], department: 'Finance' },
    { name: 'Rina Iyer', local: 'rina', roles: ['EMPLOYEE'], department: 'Procurement' },
    { name: 'Malik Johnson', local: 'malik', roles: ['EMPLOYEE'], department: 'Warehouse' },
    { name: 'Hana Sato', local: 'hana', roles: ['EMPLOYEE'], department: 'Finance' },
    { name: 'Inez Costa', local: 'inez', roles: ['WAREHOUSE_OFFICER'], department: 'Warehouse' },
    { name: 'Sam Reed', local: 'sam', roles: ['PROCUREMENT_OFFICER'], department: 'Procurement' },
    { name: 'Lea Martin', local: 'lea', roles: ['EMPLOYEE'], department: 'Operations' }
  ];
  await db.$transaction(async tx => {
    for (const [id, name] of [[north, 'Northline Supply'], [field, 'Fieldwork Studio']]) {
      await tx.organization.upsert({ where: { id }, update: {}, create: { id, name } });
    }
    for (const person of people) {
      const email = person.local + '@demo.opsflow.test';
      const user = await tx.user.upsert({
        where: { email }, update: {}, create: { email, name: person.name, password, verifiedAt: new Date() }
      });
      const department = await tx.department.upsert({
        where: { organizationId_name: { organizationId: north, name: person.department } },
        update: {}, create: { organizationId: north, name: person.department }
      });
      await tx.membership.upsert({
        where: { organizationId_userId: { organizationId: north, userId: user.id } }, update: {},
        create: { organizationId: north, userId: user.id, roles: person.roles, departmentId: department.id }
      });
      if (person.local === 'owner') {
        await tx.membership.upsert({
          where: { organizationId_userId: { organizationId: field, userId: user.id } }, update: {},
          create: { organizationId: field, userId: user.id, roles: ['OWNER'] }
        });
      }
    }
  });
}

seed().finally(() => db.$disconnect());
