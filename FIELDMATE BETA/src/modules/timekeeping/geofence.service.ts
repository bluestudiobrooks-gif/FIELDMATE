// ============================================================
// FIELDMATE BETA 1 — Geofence Check-in Service
// Validates employee GPS against project Geo Point
// ============================================================

import { PrismaClient, CheckEventType, CheckValidation } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';

const prisma = new PrismaClient();

// ============================================================
// HAVERSINE FORMULA — Calculate distance between two GPS points
// Returns distance in meters. No external API call needed.
// ============================================================

function haversineDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000; // Earth's radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

// ============================================================
// CHECK-IN/OUT REQUEST INTERFACE
// ============================================================

interface CheckInRequest {
  userId: string;
  projectId: string;
  deviceLat: number;
  deviceLng: number;
  eventType: 'CHECK_IN' | 'CHECK_OUT';
}

interface CheckInResponse {
  success: boolean;
  eventId?: string;
  distanceMeters: number;
  geoRadiusMeters: number;
  validation: CheckValidation;
  message: string;
  timestamp: Date;
}

// ============================================================
// GEOFENCE VALIDATION SERVICE
// ============================================================

export async function validateAndRecordCheckEvent(
  request: CheckInRequest
): Promise<CheckInResponse> {
  // 1. Fetch the project's Geo Point and radius
  const project = await prisma.project.findUnique({
    where: { id: request.projectId },
    select: {
      id: true,
      name: true,
      geoLat: true,
      geoLng: true,
      geoRadiusMeters: true,
      isActive: true,
    },
  });

  if (!project || !project.isActive) {
    return {
      success: false,
      distanceMeters: 0,
      geoRadiusMeters: 0,
      validation: CheckValidation.GPS_INVALID,
      message: 'Project not found or inactive.',
      timestamp: new Date(),
    };
  }

  // 2. Verify user is assigned to this project
  const assignment = await prisma.projectAssignment.findUnique({
    where: {
      userId_projectId: {
        userId: request.userId,
        projectId: request.projectId,
      },
    },
  });

  if (!assignment || assignment.removedAt !== null) {
    return {
      success: false,
      distanceMeters: 0,
      geoRadiusMeters: project.geoRadiusMeters,
      validation: CheckValidation.GPS_INVALID,
      message: 'Employee is not assigned to this project.',
      timestamp: new Date(),
    };
  }

  // 3. Calculate distance using Haversine formula
  const distanceMeters = haversineDistance(
    request.deviceLat,
    request.deviceLng,
    Number(project.geoLat),
    Number(project.geoLng)
  );

  // 4. Determine if within geofence
  const isWithinFence = distanceMeters <= project.geoRadiusMeters;
  const validation = isWithinFence
    ? CheckValidation.GPS_VALID
    : CheckValidation.GPS_INVALID;

  // 5. Record the check event (always record, even if invalid)
  const checkEvent = await prisma.checkEvent.create({
    data: {
      userId: request.userId,
      projectId: request.projectId,
      eventType:
        request.eventType === 'CHECK_IN'
          ? CheckEventType.CHECK_IN
          : CheckEventType.CHECK_OUT,
      deviceLat: new Decimal(request.deviceLat),
      deviceLng: new Decimal(request.deviceLng),
      distanceMeters: new Decimal(distanceMeters.toFixed(2)),
      validation,
      isCorrected: false,
    },
  });

  // 6. Write immutable audit log
  const user = await prisma.user.findUnique({
    where: { id: request.userId },
    select: { employeeId: true },
  });

  await prisma.auditLog.create({
    data: {
      userId: request.userId,
      employeeId: user!.employeeId,
      action: request.eventType,
      entityType: 'CheckEvent',
      entityId: checkEvent.id,
      metadata: {
        deviceLat: request.deviceLat,
        deviceLng: request.deviceLng,
        distanceMeters: parseFloat(distanceMeters.toFixed(2)),
        geoRadiusMeters: project.geoRadiusMeters,
        validation,
        projectName: project.name,
      },
    },
  });

  // 7. Return result
  if (!isWithinFence) {
    return {
      success: false,
      eventId: checkEvent.id,
      distanceMeters: parseFloat(distanceMeters.toFixed(2)),
      geoRadiusMeters: project.geoRadiusMeters,
      validation,
      message: `GPS validation failed. You are ${distanceMeters.toFixed(0)}m from the site (max: ${project.geoRadiusMeters}m).`,
      timestamp: checkEvent.timestamp,
    };
  }

  return {
    success: true,
    eventId: checkEvent.id,
    distanceMeters: parseFloat(distanceMeters.toFixed(2)),
    geoRadiusMeters: project.geoRadiusMeters,
    validation,
    message: `${request.eventType === 'CHECK_IN' ? 'Checked in' : 'Checked out'} successfully at ${project.name}.`,
    timestamp: checkEvent.timestamp,
  };
}
