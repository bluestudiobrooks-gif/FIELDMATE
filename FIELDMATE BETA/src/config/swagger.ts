// ============================================================
// FIELDMATE BETA 1 — Swagger / OpenAPI Configuration
// Auto-documents API using swagger-ui-express with manual spec
// ============================================================

import swaggerUi from 'swagger-ui-express';
import { Express } from 'express';

// ============================================================
// OPENAPI 3.0.3 SPECIFICATION (manually defined for reliability)
// ============================================================

const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Fieldmate Beta 1 API',
    version: '1.0.0',
    description:
      'Multi-tenant SaaS platform for Canadian construction management. ' +
      'GPS timekeeping, CRA-compliant payroll engine, Stripe billing, RBAC.',
    contact: { name: 'Fieldmate Support', email: 'support@fieldmate.ca' },
  },
  servers: [
    { url: 'http://localhost:4100', description: 'Development' },
    { url: 'https://api.fieldmate.ca', description: 'Production' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http' as const,
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      LoginRequest: {
        type: 'object' as const,
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
        },
      },
      RegisterRequest: {
        type: 'object' as const,
        required: ['companyName', 'email', 'password'],
        properties: {
          companyName: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          phone: { type: 'string' },
          province: { type: 'string', enum: ['AB','BC','MB','NB','NL','NS','NT','NU','ON','PE','QC','SK','YT'] },
        },
      },
      CheckEvent: {
        type: 'object' as const,
        required: ['projectId', 'deviceLat', 'deviceLng', 'eventType'],
        properties: {
          projectId: { type: 'string', format: 'uuid' },
          deviceLat: { type: 'number', minimum: -90, maximum: 90 },
          deviceLng: { type: 'number', minimum: -180, maximum: 180 },
          eventType: { type: 'string', enum: ['CHECK_IN', 'CHECK_OUT'] },
        },
      },
      GeneratePayroll: {
        type: 'object' as const,
        required: ['periodStart', 'periodEnd'],
        properties: {
          periodStart: { type: 'string', format: 'date' },
          periodEnd: { type: 'string', format: 'date' },
          payFrequency: { type: 'string', enum: ['weekly','biweekly','semimonthly','monthly'], default: 'biweekly' },
        },
      },
      DisputePayroll: {
        type: 'object' as const,
        required: ['reason'],
        properties: {
          reason: { type: 'string', minLength: 10, maxLength: 2000 },
        },
      },
      CreateProject: {
        type: 'object' as const,
        required: ['name', 'code', 'geoLat', 'geoLng'],
        properties: {
          name: { type: 'string', minLength: 2 },
          code: { type: 'string', pattern: '^[A-Z0-9]+-\\d{4}$' },
          description: { type: 'string' },
          address: { type: 'string' },
          province: { type: 'string' },
          geoLat: { type: 'number', minimum: -90, maximum: 90 },
          geoLng: { type: 'number', minimum: -180, maximum: 180 },
          geoRadiusMeters: { type: 'integer', minimum: 50, maximum: 2000, default: 150 },
          budgetTotal: { type: 'number' },
          startDate: { type: 'string', format: 'date' },
          endDate: { type: 'string', format: 'date' },
        },
      },
      CreateEmployee: {
        type: 'object' as const,
        required: ['email', 'firstName', 'lastName', 'role'],
        properties: {
          email: { type: 'string', format: 'email' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          role: { type: 'string', enum: ['ADMIN', 'SITE_ADMIN', 'EMPLOYEE'] },
          phone: { type: 'string' },
          province: { type: 'string' },
          hourlyRate: { type: 'number' },
          sin: { type: 'string', pattern: '^\\d{9}$', description: 'Canadian SIN (Luhn-validated)' },
        },
      },
      SuccessResponse: {
        type: 'object' as const,
        properties: {
          success: { type: 'boolean' },
          data: { type: 'object' },
          message: { type: 'string' },
        },
      },
      ErrorResponse: {
        type: 'object' as const,
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              timestamp: { type: 'string', format: 'date-time' },
            },
          },
        },
      },
    },
  },
  paths: {
    '/api/v1/health': {
      get: {
        summary: 'Health check',
        tags: ['System'],
        responses: { 200: { description: 'Server is running' } },
      },
    },
    '/api/v1/auth/login': {
      post: {
        summary: 'Authenticate user (platform or tenant)',
        tags: ['Authentication'],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } } },
        responses: {
          200: { description: 'Login successful — returns JWT' },
          401: { description: 'Invalid credentials' },
        },
      },
    },
    '/api/v1/auth/register': {
      post: {
        summary: 'Register a new Owner (construction company)',
        tags: ['Authentication'],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/RegisterRequest' } } } },
        responses: {
          201: { description: 'Owner registered' },
          400: { description: 'Validation error or duplicate email' },
        },
      },
    },
    '/api/v1/auth/invite': {
      post: {
        summary: 'Generate invitation token for team member',
        tags: ['Authentication'],
        security: [{ bearerAuth: [] }],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateEmployee' } } } },
        responses: {
          201: { description: 'Invitation created' },
          400: { description: 'Role limit reached' },
        },
      },
    },
    '/api/v1/auth/accept-invite': {
      post: {
        summary: 'Accept invitation and set password',
        tags: ['Authentication'],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['token', 'password'],
                properties: {
                  token: { type: 'string' },
                  password: { type: 'string', minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Invitation accepted — returns JWT' },
          400: { description: 'Invalid or expired token' },
        },
      },
    },
    '/api/v1/timekeeping/check': {
      post: {
        summary: 'GPS check-in/out validated against project geofence',
        tags: ['Timekeeping'],
        security: [{ bearerAuth: [] }],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/CheckEvent' } } } },
        responses: {
          201: { description: 'Check event recorded — GPS valid' },
          403: { description: 'GPS validation failed — outside geofence' },
        },
      },
    },
    '/api/v1/payroll/generate': {
      post: {
        summary: 'Queue payroll generation (async — returns 202)',
        tags: ['Payroll'],
        security: [{ bearerAuth: [] }],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/GeneratePayroll' } } } },
        responses: {
          202: { description: 'Payroll generation queued — poll /status for progress' },
          400: { description: 'Validation error' },
        },
      },
    },
    '/api/v1/payroll/{id}/status': {
      get: {
        summary: 'Poll payroll run status',
        tags: ['Payroll'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          200: { description: 'Payroll run status and totals' },
          404: { description: 'Not found' },
        },
      },
    },
    '/api/v1/payroll/{id}/entries': {
      get: {
        summary: 'Get payroll entry details per employee',
        tags: ['Payroll'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'List of payroll entries' } },
      },
    },
    '/api/v1/payroll/{id}/approve': {
      post: {
        summary: 'Owner approves payroll — starts 3-day dispute window',
        tags: ['Payroll'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Payroll approved' } },
      },
    },
    '/api/v1/payroll/{id}/dispute': {
      post: {
        summary: 'Employee disputes payroll (3-day window)',
        tags: ['Payroll'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/DisputePayroll' } } } },
        responses: {
          201: { description: 'Dispute submitted' },
          400: { description: 'Dispute window closed' },
        },
      },
    },
    '/api/v1/payroll/{id}/process': {
      post: {
        summary: 'Finalize payroll after dispute window',
        tags: ['Payroll'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Payroll processed' } },
      },
    },
    '/api/v1/payroll': {
      get: {
        summary: 'List payroll runs for this tenant',
        tags: ['Payroll'],
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'List of payroll runs' } },
      },
    },
    '/api/v1/webhooks/stripe': {
      post: {
        summary: 'Stripe webhook receiver (signature-verified)',
        tags: ['Billing'],
        responses: {
          200: { description: 'Webhook processed' },
          400: { description: 'Invalid signature' },
        },
      },
    },
  },
};

// ============================================================
// MOUNT SWAGGER UI
// ============================================================

export function setupSwagger(app: Express): void {
  // Serve raw OpenAPI JSON
  app.get('/api/v1/docs/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });

  // Serve Swagger UI
  app.use(
    '/api/v1/docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec as any, {
      customSiteTitle: 'Fieldmate Beta 1 — API Docs',
      customCss: `
        .swagger-ui .topbar { background-color: #1a1a2e; }
        .swagger-ui .topbar .download-url-wrapper .select-label { color: #e94560; }
      `,
      swaggerOptions: {
        persistAuthorization: true,
        displayRequestDuration: true,
        docExpansion: 'list',
        filter: true,
      },
    })
  );

  console.log('📚 Swagger UI available at /api/v1/docs');
}
