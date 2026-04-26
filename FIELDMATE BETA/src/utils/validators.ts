// ============================================================
// FIELDMATE BETA 1 — Zod Validation Schemas (DTOs)
// Project and Employee CRUD + Canadian-specific validations
// ============================================================

import { z } from 'zod';

// ============================================================
// SHARED VALIDATORS
// ============================================================

/** Canadian Social Insurance Number: 9 digits, Luhn-valid */
export const sinSchema = z
  .string()
  .regex(/^\d{9}$/, 'SIN must be exactly 9 digits')
  .refine(
    (sin) => {
      // Luhn algorithm validation for Canadian SIN
      const digits = sin.split('').map(Number);
      let sum = 0;
      for (let i = 0; i < 9; i++) {
        let d = digits[i];
        if (i % 2 === 1) {
          d *= 2;
          if (d > 9) d -= 9;
        }
        sum += d;
      }
      return sum % 10 === 0;
    },
    { message: 'Invalid SIN — Luhn check failed' }
  );

/** Employee ID format: PREFIX-XXXXXXXX (e.g., EMP-00000001) */
export const employeeIdSchema = z
  .string()
  .regex(
    /^(OWN|ADM|SA|EMP)-[A-Z0-9]{1,10}$/,
    'Employee ID must follow format: PREFIX-XXXXXXXX (OWN, ADM, SA, or EMP)'
  );

/** Canadian phone number */
export const phoneSchema = z
  .string()
  .regex(
    /^\+?1?[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}$/,
    'Invalid Canadian phone number'
  )
  .optional()
  .nullable();

/** Canadian province enum */
export const provinceSchema = z.enum([
  'AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT',
]);

/** Pagination params */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

/** UUID param */
export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid ID format'),
});

// ============================================================
// PROJECT SCHEMAS
// ============================================================

const projectBaseSchema = z.object({
  name: z
    .string()
    .min(2, 'Project name must be at least 2 characters')
    .max(200),
  code: z
    .string()
    .min(2)
    .max(20)
    .regex(/^[A-Z0-9]+-\d{4}$/, 'Code format: LETTERS-YEAR (e.g., LOR-2026)'),
  description: z.string().max(2000).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  province: provinceSchema.default('ON'),

  // Geofence — required for site check-in
  geoLat: z
    .number()
    .min(-90)
    .max(90, 'Latitude must be between -90 and 90'),
  geoLng: z
    .number()
    .min(-180)
    .max(180, 'Longitude must be between -180 and 180'),
  geoRadiusMeters: z
    .number()
    .int()
    .min(50, 'Minimum geofence radius is 50 meters')
    .max(2000, 'Maximum geofence radius is 2000 meters')
    .default(150),

  // Budget
  budgetTotal: z.number().positive().optional().nullable(),
  startDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
});

export const createProjectSchema = projectBaseSchema.refine(
  (data) => {
    if (data.startDate && data.endDate) {
      return data.endDate > data.startDate;
    }
    return true;
  },
  { message: 'End date must be after start date', path: ['endDate'] }
);

// Derive update schema from base object (before refine) — code is immutable
export const updateProjectSchema = projectBaseSchema
  .partial()
  .omit({ code: true });

export const projectQuerySchema = paginationSchema.extend({
  isActive: z
    .string()
    .transform((v) => v === 'true')
    .optional(),
  province: provinceSchema.optional(),
  search: z.string().max(100).optional(),
});

// ============================================================
// EMPLOYEE SCHEMAS
// ============================================================

const employeeBaseSchema = z.object({
  email: z.string().email('Invalid email address'),
  firstName: z
    .string()
    .min(1, 'First name is required')
    .max(100),
  lastName: z
    .string()
    .min(1, 'Last name is required')
    .max(100),
  role: z.enum(['ADMIN', 'SITE_ADMIN', 'EMPLOYEE'], {
    errorMap: () => ({ message: 'Role must be ADMIN, SITE_ADMIN, or EMPLOYEE' }),
  }),
  phone: phoneSchema,
  province: provinceSchema.default('ON'),

  // Employment
  hourlyRate: z
    .number()
    .positive('Hourly rate must be positive')
    .max(500, 'Hourly rate exceeds maximum')
    .optional(),
  overtimeMultiplier: z
    .number()
    .min(1.0)
    .max(3.0)
    .default(1.5),
  dateOfBirth: z.coerce.date().optional().nullable(),
  hireDate: z.coerce.date().optional().nullable(),

  // SIN is required for payroll processing (encrypted at rest)
  sin: sinSchema.optional(),

  // Emergency contact
  emergencyName: z.string().max(100).optional().nullable(),
  emergencyPhone: phoneSchema,
  emergencyRelation: z.string().max(50).optional().nullable(),

  // Payment
  paymentMethod: z
    .enum(['direct_deposit', 'cheque'])
    .default('direct_deposit'),
  bankInstitution: z.string().max(5).optional().nullable(),
  bankTransit: z.string().max(5).optional().nullable(),
  bankAccount: z.string().max(15).optional().nullable(),
});

export const createEmployeeSchema = employeeBaseSchema;

// Derive update schema from base object — role changes are a separate operation
export const updateEmployeeSchema = employeeBaseSchema
  .partial()
  .omit({ role: true });

export const employeeQuerySchema = paginationSchema.extend({
  role: z.enum(['ADMIN', 'SITE_ADMIN', 'EMPLOYEE']).optional(),
  isActive: z
    .string()
    .transform((v) => v === 'true')
    .optional(),
  projectId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
});

// ============================================================
// PAYROLL SCHEMAS
// ============================================================

export const generatePayrollSchema = z.object({
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  payFrequency: z
    .enum(['weekly', 'biweekly', 'semimonthly', 'monthly'])
    .default('biweekly'),
}).refine(
  (data) => data.periodEnd > data.periodStart,
  { message: 'Period end must be after period start', path: ['periodEnd'] }
);

export const disputePayrollSchema = z.object({
  reason: z
    .string()
    .min(10, 'Please provide a detailed reason (min 10 characters)')
    .max(2000),
});

// ============================================================
// CHECK-IN CORRECTION SCHEMA (Admin / Site Admin)
// ============================================================

export const correctCheckEventSchema = z.object({
  checkEventId: z.string().uuid(),
  correctionNote: z
    .string()
    .min(5, 'Correction note is required')
    .max(500),
  newTimestamp: z.coerce.date().optional(),
  newEventType: z.enum(['CHECK_IN', 'CHECK_OUT']).optional(),
});

// ============================================================
// TYPE EXPORTS (inferred from schemas)
// ============================================================

export type CreateProjectDTO = z.infer<typeof createProjectSchema>;
export type UpdateProjectDTO = z.infer<typeof updateProjectSchema>;
export type CreateEmployeeDTO = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeDTO = z.infer<typeof updateEmployeeSchema>;
export type GeneratePayrollDTO = z.infer<typeof generatePayrollSchema>;
export type DisputePayrollDTO = z.infer<typeof disputePayrollSchema>;
