// ============================================================
// FIELDMATE BETA 1 — Idempotent Data Seeder
// NODE_ENV=production  → Super Admin + tax catalogs only
// NODE_ENV=development → Full test dataset
// ============================================================

import { PrismaClient, Province, SystemRole } from '@prisma/client';
import bcrypt from 'bcrypt';
import crypto from 'crypto';

const prisma = new PrismaClient();
const SALT_ROUNDS = 12;
const IS_PROD = process.env.NODE_ENV === 'production';

// ============================================================
// CANADIAN TAX CATALOG (2026 CRA rates — immutable reference)
// ============================================================

const TAX_CATALOG = {
  federal: {
    year: 2026,
    basicPersonalAmount: 16_129,
    brackets: [
      { min: 0, max: 57_375, rate: 0.15 },
      { min: 57_375, max: 114_750, rate: 0.205 },
      { min: 114_750, max: 158_468, rate: 0.26 },
      { min: 158_468, max: 225_599, rate: 0.29 },
      { min: 225_599, max: Infinity, rate: 0.33 },
    ],
  },
  cpp: {
    year: 2026,
    employeeRate: 0.0595,
    maxPensionableEarnings: 71_300,
    basicExemption: 3_500,
    maxContribution: 4_034.1,
  },
  cpp2: {
    year: 2026,
    rate: 0.04,
    upperEarningsLimit: 81_200,
    maxContribution: 396.0,
  },
  ei: {
    year: 2026,
    employeeRate: 0.0166,
    employerMultiplier: 1.4,
    maxInsurableEarnings: 65_700,
    maxPremium: 1_090.62,
  },
};

// ============================================================
// SEED: Super Admin (always — both envs)
// ============================================================

async function seedSuperAdmin() {
  const email = process.env.SUPER_ADMIN_EMAIL || 'superadmin@fieldmate.ca';
  const password = process.env.SUPER_ADMIN_PASSWORD || 'FieldMate!2026Secure';

  const hashed = await bcrypt.hash(password, SALT_ROUNDS);

  await prisma.platformUser.upsert({
    where: { email },
    update: { name: 'Fieldmate Super Admin' },
    create: {
      email,
      password: hashed,
      name: 'Fieldmate Super Admin',
      role: 'SUPER_ADMIN',
      isActive: true,
    },
  });

  console.log(`  ✅ Super Admin: ${email}`);
}

// ============================================================
// SEED: Platform Config (always)
// ============================================================

async function seedPlatformConfig() {
  const existing = await prisma.platformConfig.findFirst();

  if (!existing) {
    await prisma.platformConfig.create({
      data: {
        showPricing: true,
        defaultTrialDays: 14,
        maintenanceMode: false,
      },
    });
    console.log('  ✅ Platform config initialized');
  } else {
    console.log('  ⏭️  Platform config already exists');
  }
}

// ============================================================
// SEED: Tax Catalog as AuditLog entries (immutable reference)
// ============================================================

async function seedTaxCatalog() {
  const catalogKey = `TAX_CATALOG_${TAX_CATALOG.federal.year}`;

  const existing = await prisma.auditLog.findFirst({
    where: { action: 'TAX_CATALOG_INIT', entityType: catalogKey },
  });

  if (!existing) {
    await prisma.auditLog.create({
      data: {
        employeeId: 'SYSTEM',
        action: 'TAX_CATALOG_INIT',
        entityType: catalogKey,
        entityId: crypto.randomUUID(),
        metadata: TAX_CATALOG,
      },
    });
    console.log(`  ✅ Tax catalog ${TAX_CATALOG.federal.year} seeded`);
  } else {
    console.log(`  ⏭️  Tax catalog ${TAX_CATALOG.federal.year} already exists`);
  }
}

// ============================================================
// SEED: Development test data
// ============================================================

async function seedDevData() {
  const ownerEmail = 'owner@mapleconstruction.ca';
  const ownerPassword = await bcrypt.hash('TestOwner!2026', SALT_ROUNDS);

  // --- Owner ---
  const owner = await prisma.owner.upsert({
    where: { email: ownerEmail },
    update: {},
    create: {
      companyName: 'Maple Construction Ltd.',
      email: ownerEmail,
      phone: '+1-416-555-0100',
      province: 'ON',
      maxAdmins: 2,
      maxSiteAdmins: 2,
      maxEmployees: 10,
      storageQuotaGb: 25,
      showEmployeeEarnings: true,
      subscriptionStatus: 'ACTIVE',
    },
  });

  console.log(`  ✅ Owner: ${owner.companyName} (${owner.id})`);

  // --- Owner user account ---
  await prisma.user.upsert({
    where: { email: ownerEmail },
    update: {},
    create: {
      ownerId: owner.id,
      employeeId: `OWN-${owner.id.slice(0, 8).toUpperCase()}`,
      email: ownerEmail,
      password: ownerPassword,
      firstName: 'James',
      lastName: 'Hartfield',
      role: 'OWNER',
      province: 'ON',
      isActive: true,
    },
  });

  // --- Admin ---
  const adminPassword = await bcrypt.hash('TestAdmin!2026', SALT_ROUNDS);
  await prisma.user.upsert({
    where: { email: 'admin@mapleconstruction.ca' },
    update: {},
    create: {
      ownerId: owner.id,
      employeeId: 'ADM-00000001',
      email: 'admin@mapleconstruction.ca',
      password: adminPassword,
      firstName: 'Sarah',
      lastName: 'Chen',
      role: 'ADMIN',
      province: 'ON',
      isActive: true,
    },
  });

  console.log('  ✅ Admin: Sarah Chen');

  // --- Site Admins ---
  const siteAdminPassword = await bcrypt.hash('TestSiteAdmin!2026', SALT_ROUNDS);

  for (let i = 1; i <= 2; i++) {
    const email = `siteadmin${i}@mapleconstruction.ca`;
    await prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        ownerId: owner.id,
        employeeId: `SA-0000000${i}`,
        email,
        password: siteAdminPassword,
        firstName: i === 1 ? 'Mike' : 'Patricia',
        lastName: i === 1 ? 'Rodriguez' : 'Nguyen',
        role: 'SITE_ADMIN',
        province: 'ON',
        isActive: true,
      },
    });
  }

  console.log('  ✅ Site Admins: 2 created');

  // --- 10 Employees ---
  const empPassword = await bcrypt.hash('TestEmployee!2026', SALT_ROUNDS);
  const employees = [
    { first: 'David', last: 'Thompson', rate: 35.0, province: 'ON' as Province },
    { first: 'Lisa', last: 'Park', rate: 42.0, province: 'ON' as Province },
    { first: 'Ahmed', last: 'Hassan', rate: 38.5, province: 'ON' as Province },
    { first: 'Maria', last: 'Garcia', rate: 40.0, province: 'BC' as Province },
    { first: 'Kevin', last: 'O\'Brien', rate: 36.0, province: 'ON' as Province },
    { first: 'Priya', last: 'Sharma', rate: 45.0, province: 'AB' as Province },
    { first: 'Jean-Pierre', last: 'Dubois', rate: 37.5, province: 'QC' as Province },
    { first: 'Tyler', last: 'Williams', rate: 33.0, province: 'ON' as Province },
    { first: 'Yuki', last: 'Tanaka', rate: 41.0, province: 'BC' as Province },
    { first: 'Robert', last: 'Blackwood', rate: 39.0, province: 'ON' as Province },
  ];

  for (let i = 0; i < employees.length; i++) {
    const emp = employees[i];
    const email = `${emp.first.toLowerCase().replace(/[^a-z]/g, '')}.${emp.last.toLowerCase().replace(/[^a-z]/g, '')}@mapleconstruction.ca`;
    const empId = `EMP-${String(i + 1).padStart(8, '0')}`;

    await prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        ownerId: owner.id,
        employeeId: empId,
        email,
        password: empPassword,
        firstName: emp.first,
        lastName: emp.last,
        role: 'EMPLOYEE',
        hourlyRate: emp.rate,
        overtimeMultiplier: 1.5,
        province: emp.province,
        hireDate: new Date('2026-01-15'),
        isActive: true,
      },
    });
  }

  console.log('  ✅ Employees: 10 created');

  // --- Test Projects ---
  const projects = [
    {
      name: 'Lakeview Office Retrofit',
      code: 'LOR-2026',
      geoLat: 43.6532,
      geoLng: -79.3832,
      geoRadiusMeters: 200,
      budgetTotal: 2_500_000,
      address: '100 Queen St W, Toronto, ON',
    },
    {
      name: 'Harbourfront Condo Tower',
      code: 'HCT-2026',
      geoLat: 43.6389,
      geoLng: -79.3814,
      geoRadiusMeters: 150,
      budgetTotal: 8_000_000,
      address: '235 Queens Quay W, Toronto, ON',
    },
    {
      name: 'Mississauga Transit Hub',
      code: 'MTH-2026',
      geoLat: 43.5890,
      geoLng: -79.6441,
      geoRadiusMeters: 300,
      budgetTotal: 12_000_000,
      address: '100 City Centre Dr, Mississauga, ON',
    },
  ];

  for (const proj of projects) {
    await prisma.project.upsert({
      where: { ownerId_code: { ownerId: owner.id, code: proj.code } },
      update: {},
      create: {
        ownerId: owner.id,
        name: proj.name,
        code: proj.code,
        address: proj.address,
        province: 'ON',
        geoLat: proj.geoLat,
        geoLng: proj.geoLng,
        geoRadiusMeters: proj.geoRadiusMeters,
        budgetTotal: proj.budgetTotal,
        startDate: new Date('2026-03-01'),
        isActive: true,
      },
    });
  }

  console.log('  ✅ Projects: 3 created with Geo Points');
}

// ============================================================
// MAIN
// ============================================================

async function main() {
  console.log(`\n🌱 Fieldmate Seed — Environment: ${process.env.NODE_ENV || 'development'}\n`);

  await seedSuperAdmin();
  await seedPlatformConfig();
  await seedTaxCatalog();

  if (!IS_PROD) {
    console.log('\n📦 Seeding development test data...\n');
    await seedDevData();
  }

  console.log('\n✅ Seed complete.\n');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
