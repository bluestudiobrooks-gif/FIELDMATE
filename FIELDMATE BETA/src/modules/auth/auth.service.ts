// ============================================================
// FIELDMATE BETA 1 — Auth Service
// Login, registration, invitation tokens
// ============================================================

import { PrismaClient, SystemRole } from '@prisma/client';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { generateToken, JWTPayload } from '../../middleware/auth';

const prisma = new PrismaClient();
const SALT_ROUNDS = 12;

// ============================================================
// LOGIN
// ============================================================

interface LoginInput {
  email: string;
  password: string;
}

interface LoginResult {
  success: boolean;
  token?: string;
  user?: {
    id: string;
    email: string;
    name: string;
    role: SystemRole;
    ownerId?: string;
    employeeId?: string;
  };
  message: string;
}

/**
 * Authenticate a platform user (Super Admin) or tenant user.
 * Checks platform_users first, then tenant users.
 */
export async function login(input: LoginInput): Promise<LoginResult> {
  // 1. Check platform users (Super Admin)
  const platformUser = await prisma.platformUser.findUnique({
    where: { email: input.email },
  });

  if (platformUser) {
    const valid = await bcrypt.compare(input.password, platformUser.password);
    if (!valid) {
      return { success: false, message: 'Invalid credentials.' };
    }
    if (!platformUser.isActive) {
      return { success: false, message: 'Account is disabled.' };
    }

    const payload: JWTPayload = {
      id: platformUser.id,
      email: platformUser.email,
      role: platformUser.role,
    };

    return {
      success: true,
      token: generateToken(payload),
      user: {
        id: platformUser.id,
        email: platformUser.email,
        name: platformUser.name,
        role: platformUser.role,
      },
      message: 'Login successful.',
    };
  }

  // 2. Check tenant users (Owner, Admin, Site Admin, Employee)
  const tenantUser = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!tenantUser) {
    return { success: false, message: 'Invalid credentials.' };
  }

  const valid = await bcrypt.compare(input.password, tenantUser.password);
  if (!valid) {
    return { success: false, message: 'Invalid credentials.' };
  }
  if (!tenantUser.isActive) {
    return { success: false, message: 'Account is disabled.' };
  }

  // Verify the owner's subscription is active
  const owner = await prisma.owner.findUnique({
    where: { id: tenantUser.ownerId },
  });

  if (!owner || !owner.isActive) {
    return { success: false, message: 'Organization account is inactive.' };
  }

  if (owner.subscriptionStatus === 'CANCELED') {
    return { success: false, message: 'Organization subscription has been canceled.' };
  }

  const payload: JWTPayload = {
    id: tenantUser.id,
    email: tenantUser.email,
    role: tenantUser.role,
    ownerId: tenantUser.ownerId,
    employeeId: tenantUser.employeeId,
  };

  return {
    success: true,
    token: generateToken(payload),
    user: {
      id: tenantUser.id,
      email: tenantUser.email,
      name: `${tenantUser.firstName} ${tenantUser.lastName}`,
      role: tenantUser.role,
      ownerId: tenantUser.ownerId,
      employeeId: tenantUser.employeeId,
    },
    message: 'Login successful.',
  };
}

// ============================================================
// REGISTRATION — Owner self-registration
// ============================================================

interface RegisterOwnerInput {
  companyName: string;
  email: string;
  password: string;
  phone?: string;
  province?: string;
}

export async function registerOwner(input: RegisterOwnerInput) {
  const existing = await prisma.owner.findUnique({
    where: { email: input.email },
  });

  if (existing) {
    throw new Error('An account with this email already exists.');
  }

  const hashedPassword = await bcrypt.hash(input.password, SALT_ROUNDS);

  // Create owner + their first user (OWNER role) in a transaction
  const result = await prisma.$transaction(async (tx) => {
    const owner = await tx.owner.create({
      data: {
        companyName: input.companyName,
        email: input.email,
        phone: input.phone,
        province: (input.province as any) || 'ON',
      },
    });

    const employeeId = `OWN-${owner.id.slice(0, 8).toUpperCase()}`;

    const user = await tx.user.create({
      data: {
        ownerId: owner.id,
        employeeId,
        email: input.email,
        password: hashedPassword,
        firstName: input.companyName,
        lastName: '(Owner)',
        role: 'OWNER',
        province: (input.province as any) || 'ON',
      },
    });

    return { owner, user };
  });

  return result;
}

// ============================================================
// INVITATION TOKENS — Site Admin generates for employees
// ============================================================

interface InviteInput {
  ownerId: string;
  invitedBy: string;    // userId of the Site Admin
  email: string;
  firstName: string;
  lastName: string;
  role: 'ADMIN' | 'SITE_ADMIN' | 'EMPLOYEE';
  hourlyRate?: number;
  province?: string;
}

export async function createInvitation(input: InviteInput) {
  // Verify role limits
  const owner = await prisma.owner.findUniqueOrThrow({
    where: { id: input.ownerId },
  });

  const currentCounts = await prisma.user.groupBy({
    by: ['role'],
    where: { ownerId: input.ownerId, isActive: true },
    _count: true,
  });

  const countMap: Record<string, number> = {};
  for (const c of currentCounts) {
    countMap[c.role] = c._count;
  }

  if (input.role === 'ADMIN' && (countMap['ADMIN'] || 0) >= owner.maxAdmins) {
    throw new Error(`Maximum of ${owner.maxAdmins} Admins reached.`);
  }
  if (input.role === 'SITE_ADMIN' && (countMap['SITE_ADMIN'] || 0) >= owner.maxSiteAdmins) {
    throw new Error(`Maximum of ${owner.maxSiteAdmins} Site Admins reached.`);
  }
  if (input.role === 'EMPLOYEE' && (countMap['EMPLOYEE'] || 0) >= owner.maxEmployees) {
    throw new Error(`Maximum of ${owner.maxEmployees} Employees reached.`);
  }

  // Generate unique invitation token
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  const employeeId = `EMP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const user = await prisma.user.create({
    data: {
      ownerId: input.ownerId,
      employeeId,
      email: input.email,
      password: '',  // Set on accept
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      hourlyRate: input.hourlyRate,
      province: (input.province as any) || owner.province,
      invitationToken: token,
      invitationExpiresAt: expiresAt,
      isActive: false, // Activated on accept
    },
  });

  return {
    userId: user.id,
    employeeId: user.employeeId,
    invitationToken: token,
    expiresAt,
  };
}

/**
 * Accept an invitation — employee sets their password
 */
export async function acceptInvitation(
  token: string,
  password: string
) {
  const user = await prisma.user.findUnique({
    where: { invitationToken: token },
  });

  if (!user) {
    throw new Error('Invalid invitation token.');
  }

  if (user.invitationExpiresAt && user.invitationExpiresAt < new Date()) {
    throw new Error('Invitation has expired.');
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hashedPassword,
      isActive: true,
      invitationToken: null,
      invitationExpiresAt: null,
    },
  });

  const payload: JWTPayload = {
    id: updated.id,
    email: updated.email,
    role: updated.role,
    ownerId: updated.ownerId,
    employeeId: updated.employeeId,
  };

  return {
    token: generateToken(payload),
    user: {
      id: updated.id,
      email: updated.email,
      name: `${updated.firstName} ${updated.lastName}`,
      role: updated.role,
      employeeId: updated.employeeId,
    },
  };
}
