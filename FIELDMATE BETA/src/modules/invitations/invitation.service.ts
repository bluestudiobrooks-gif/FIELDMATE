// ============================================================
// FIELDMATE BETA 1 — Invitation Service
// Secure Token Generation, RBAC Validation, and NAS Upload
// ============================================================

import crypto from 'crypto';
import { PrismaClient, SystemRole, InvitationStatus } from '@prisma/client';
import { writeStreamToNas } from '../storage/nas.storage.service';

// Sentinel project segment for owner-scoped (non-project) files like profiles.
const GLOBAL_PROJECT = '_global';

const prisma = new PrismaClient();

// ============================================================
// RBAC UTILITIES
// ============================================================

const ROLE_HIERARCHY: Record<SystemRole, number> = {
  SUPER_ADMIN: 100,
  OWNER: 80,
  ADMIN: 60,
  SITE_ADMIN: 40,
  EMPLOYEE: 20,
};

export function canInviteRole(inviterRole: SystemRole, targetRole: SystemRole): boolean {
  // Can only invite roles strictly lower than yourself
  return ROLE_HIERARCHY[inviterRole] > ROLE_HIERARCHY[targetRole];
}

// ============================================================
// CREATE INVITATION
// ============================================================

interface CreateInvitationDto {
  email: string;
  role: SystemRole;
  inviterId: string;
  inviterRole: SystemRole;
  ownerId?: string; // Optional if SUPER_ADMIN is inviting an OWNER
}

export async function createInvitation(data: CreateInvitationDto) {
  // 1. Validate RBAC
  if (!canInviteRole(data.inviterRole, data.role)) {
    throw new Error('Forbidden: You do not have permission to invite this role.');
  }

  if (data.role !== 'OWNER' && !data.ownerId) {
    throw new Error('Owner ID is required when inviting tenant users.');
  }

  // 2. Check if user already exists
  const existingUser = await prisma.user.findUnique({ where: { email: data.email } });
  if (existingUser) {
    throw new Error('User already exists.');
  }

  // Check PlatformUser too if we're dealing with Super Admins (though they don't get invited here usually)
  const existingPlatformUser = await prisma.platformUser.findUnique({ where: { email: data.email } });
  if (existingPlatformUser) {
    throw new Error('Email is already registered in the platform.');
  }

  // 3. Generate secure token
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // 4. Create record with 48h expiration
  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + 48);

  const invitation = await prisma.invitation.create({
    data: {
      email: data.email,
      role: data.role,
      tokenHash,
      status: 'PENDING',
      expiresAt,
      invitedById: data.inviterId,
      ownerId: data.role === 'OWNER' ? null : data.ownerId,
    },
  });

  // 5. Generate Magic Link — public-facing URL goes through Cloudflare.
  const baseUrl =
    process.env.PUBLIC_BASE_URL || 'https://fieldmate.bluestudiolab.com';
  const magicLink = `${baseUrl}/accept-invite?token=${rawToken}`;

  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    expiresAt: invitation.expiresAt,
    magicLink, // In production, this is emailed and NOT returned in the API
  };
}

// ============================================================
// VERIFY INVITATION
// ============================================================

export async function verifyInvitationToken(rawToken: string) {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // Use constant-time comparison indirectly by fetching the exact hash
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash },
  });

  if (!invitation) {
    throw new Error('Invalid invitation token.');
  }

  if (invitation.status !== 'PENDING') {
    throw new Error('This invitation has already been used or expired.');
  }

  if (invitation.expiresAt < new Date()) {
    // Auto-update to EXPIRED
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: 'EXPIRED' },
    });
    throw new Error('This invitation has expired.');
  }

  return invitation;
}

// ============================================================
// ACCEPT INVITATION & UPLOAD PHOTO
// ============================================================

import bcrypt from 'bcrypt';

interface AcceptInvitationDto {
  rawToken: string;
  firstName: string;
  lastName: string;
  passwordRaw: string;
  emergencyName: string;
  emergencyPhone: string;
  emergencyRelation: string;
  photoStream?: NodeJS.ReadableStream;
  photoMimeType?: string;
  photoName?: string;
}

export async function acceptInvitationAndProvision(data: AcceptInvitationDto) {
  // 1. Verify token
  const invitation = await verifyInvitationToken(data.rawToken);

  // 2. Hash password
  const hashedPassword = await bcrypt.hash(data.passwordRaw, 10);

  // 3. Begin provisioning
  let newUser;

  if (invitation.role === 'OWNER') {
    // The Super Admin invited a new Owner. We create an Owner and a User.
    // In a real app, company name would be requested in the form.
    const owner = await prisma.owner.create({
      data: {
        companyName: `Company of ${data.firstName} ${data.lastName}`,
        email: invitation.email,
        subscriptionStatus: 'TRIALING',
      },
    });

    newUser = await prisma.user.create({
      data: {
        ownerId: owner.id,
        employeeId: 'OWNER-01',
        email: invitation.email,
        password: hashedPassword,
        firstName: data.firstName,
        lastName: data.lastName,
        role: 'OWNER',
        emergencyName: data.emergencyName,
        emergencyPhone: data.emergencyPhone,
        emergencyRelation: data.emergencyRelation,
      },
    });

  } else {
    if (!invitation.ownerId) throw new Error('System error: missing owner context for employee.');

    // Count existing users to generate employee ID
    const count = await prisma.user.count({ where: { ownerId: invitation.ownerId } });
    const empIdStr = `EMP-${String(count + 1).padStart(4, '0')}`;

    newUser = await prisma.user.create({
      data: {
        ownerId: invitation.ownerId,
        employeeId: empIdStr,
        email: invitation.email,
        password: hashedPassword,
        firstName: data.firstName,
        lastName: data.lastName,
        role: invitation.role,
        emergencyName: data.emergencyName,
        emergencyPhone: data.emergencyPhone,
        emergencyRelation: data.emergencyRelation,
      },
    });
  }

  // 4. Handle NAS Photo Upload if provided
  let photoUrl = null;
  if (data.photoStream && data.photoName && data.photoMimeType && newUser.ownerId) {
    // Profiles are owner-scoped (no project context) → _global sentinel.
    const meta = await writeStreamToNas(data.photoStream, {
      ownerId: newUser.ownerId,
      projectId: GLOBAL_PROJECT,
      category: 'profiles',
      originalName: data.photoName,
      mimeType: data.photoMimeType,
    });

    // Save document record
    const doc = await prisma.document.create({
      data: {
        ownerId: newUser.ownerId,
        uploadedById: newUser.id,
        category: 'profiles',
        fileName: meta.storedName,
        fileUrl: meta.relativePath,
        fileSizeBytes: meta.sizeBytes,
        mimeType: meta.mimeType,
      },
    });
    photoUrl = doc.fileUrl;
  }

  // 5. Mark invitation as accepted
  await prisma.invitation.update({
    where: { id: invitation.id },
    data: { status: 'ACCEPTED' },
  });

  return {
    user: newUser,
    photoUrl,
  };
}
