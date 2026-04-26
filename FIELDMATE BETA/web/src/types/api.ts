// ============================================================
// FIELDMATE BETA 1 — API Type Definitions
// Mirrors the backend Prisma models and API responses
// ============================================================

// ============================================================
// AUTH
// ============================================================

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'SUPER_ADMIN' | 'OWNER' | 'ADMIN' | 'SITE_ADMIN' | 'EMPLOYEE';
  ownerId?: string;
  employeeId?: string;
}

export interface LoginResponse {
  success: boolean;
  token: string;
  user: AuthUser;
  message: string;
}

// ============================================================
// OWNER DASHBOARD
// ============================================================

export interface ActiveEmployee {
  userId: string;
  projectId: string;
  timestamp: string;
  distanceMeters: number | null;
  user: {
    employeeId: string;
    firstName: string;
    lastName: string;
  };
  project: {
    name: string;
    code: string;
  };
}

export interface DashboardProject {
  id: string;
  name: string;
  code: string;
  geoLat: number;
  geoLng: number;
  geoRadiusMeters: number;
  budgetTotal: number | null;
  budgetSpent: number;
  budgetProgress: number | null;
  startDate: string | null;
  endDate: string | null;
  staticMapUrl: string;
  _count: { assignments: number; checkEvents: number };
}

export interface LiveSiteVideo {
  id: string;
  projectId: string;
  title: string | null;
  fileSizeBytes: number;
  createdAt: string;
  project: { name: string };
}

export interface PendingPayroll {
  id: string;
  status: string;
  periodStart: string;
  periodEnd: string;
  totalGross: number;
  totalNet: number;
  disputeDeadline: string | null;
  _count: { entries: number; disputes: number };
}

export interface RecentActivity {
  id: string;
  eventType: 'CHECK_IN' | 'CHECK_OUT';
  timestamp: string;
  distanceMeters: number | null;
  user: { employeeId: string; firstName: string; lastName: string };
  project: { name: string };
}

export interface StorageInfo {
  usedBytes: number;
  usedGb: number;
  quotaGb: number;
  percentUsed: number;
}

export interface OwnerDashboardData {
  company: string;
  overview: {
    activeEmployeesToday: number;
    totalEmployees: number;
    employeesByRole: Record<string, number>;
    weeklyHoursTotal: number;
  };
  activeToday: ActiveEmployee[];
  weeklyHoursByEmployee: Record<string, number>;
  projects: DashboardProject[];
  liveSiteTv: LiveSiteVideo[];
  pendingPayrolls: PendingPayroll[];
  recentActivity: RecentActivity[];
  storage: StorageInfo;
}

// ============================================================
// SUPER ADMIN DASHBOARD
// ============================================================

export interface SuperAdminOwner {
  id: string;
  companyName: string;
  email: string;
  status: string;
  province: string;
  users: number;
  projects: number;
  storageUsedGb: number;
  storageQuotaGb: number;
  createdAt: string;
}

export interface NasMetrics {
  mountPath: string;
  isAccessible: boolean;
  totalTenantDirs: number;
}

export interface SuperAdminDashboardData {
  platform: {
    totalOwners: number;
    subscriptionBreakdown: Record<string, number>;
    totalUsers: number;
    usersByRole: Record<string, number>;
    showPricing: boolean;
    maintenanceMode: boolean;
  };
  activity: {
    checkInsToday: number;
    checkInsLast30Days: number;
    avgCheckInsPerDay: number;
  };
  payroll: {
    processedLast30Days: number;
    totalGrossProcessed: number;
    totalNetProcessed: number;
  };
  storage: {
    nas: NasMetrics;
    alerts: Array<{
      companyName: string;
      usedGb: number;
      quotaGb: number;
      percentUsed: number;
    }>;
  };
  websockets: { totalConnections: number; rooms: Record<string, number> };
  owners: SuperAdminOwner[];
  recentSupport: Array<{
    id: string;
    action: string;
    notes: string | null;
    createdAt: string;
    owner: { companyName: string };
    admin: { name: string };
  }>;
}

// ============================================================
// WEBSOCKET EVENTS
// ============================================================

export interface CheckInEvent {
  employeeId: string;
  employeeName: string;
  projectId: string;
  projectName: string;
  distanceMeters: number;
  validation: string;
  timestamp: string;
}

export interface CheckOutEvent {
  employeeId: string;
  employeeName: string;
  projectId: string;
  projectName: string;
  hoursWorked: number;
  timestamp: string;
}

export interface LiveTvUpdatedEvent {
  projectId: string;
  fileName: string;
  uploadedBy: string;
  timestamp: string;
}

export interface FirehoseEvent {
  event: string;
  ownerId: string;
  data: unknown;
  timestamp: string;
}

// ============================================================
// API RESPONSE WRAPPER
// ============================================================

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}
