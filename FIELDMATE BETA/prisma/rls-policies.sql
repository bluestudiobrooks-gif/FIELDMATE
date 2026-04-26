-- ============================================================
-- FIELDMATE BETA 1 — Row-Level Security Policies
-- Apply AFTER Prisma migration generates the tables
-- ============================================================

-- Enable RLS on all tenant-scoped tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE check_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE certifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_site_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE stripe_invoice_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- TENANT ISOLATION POLICIES
-- The middleware sets: SET app.current_owner_id = '<uuid>';
-- Super Admin bypasses RLS via a separate DB role.
-- ============================================================

-- Users: isolate by owner_id
CREATE POLICY tenant_users ON users
  USING (owner_id = current_setting('app.current_owner_id', true)::uuid);

-- Projects: isolate by owner_id
CREATE POLICY tenant_projects ON projects
  USING (owner_id = current_setting('app.current_owner_id', true)::uuid);

-- Project Assignments: isolate via project join
CREATE POLICY tenant_assignments ON project_assignments
  USING (
    project_id IN (
      SELECT id FROM projects
      WHERE owner_id = current_setting('app.current_owner_id', true)::uuid
    )
  );

-- Check Events: isolate via user join
CREATE POLICY tenant_check_events ON check_events
  USING (
    user_id IN (
      SELECT id FROM users
      WHERE owner_id = current_setting('app.current_owner_id', true)::uuid
    )
  );

-- Payroll Runs: isolate by owner_id
CREATE POLICY tenant_payroll_runs ON payroll_runs
  USING (owner_id = current_setting('app.current_owner_id', true)::uuid);

-- Payroll Entries: isolate via payroll run join
CREATE POLICY tenant_payroll_entries ON payroll_entries
  USING (
    payroll_run_id IN (
      SELECT id FROM payroll_runs
      WHERE owner_id = current_setting('app.current_owner_id', true)::uuid
    )
  );

-- Payroll Disputes: isolate via payroll run join
CREATE POLICY tenant_payroll_disputes ON payroll_disputes
  USING (
    payroll_run_id IN (
      SELECT id FROM payroll_runs
      WHERE owner_id = current_setting('app.current_owner_id', true)::uuid
    )
  );

-- Certifications: isolate via user join
CREATE POLICY tenant_certifications ON certifications
  USING (
    user_id IN (
      SELECT id FROM users
      WHERE owner_id = current_setting('app.current_owner_id', true)::uuid
    )
  );

-- Documents: isolate by owner_id
CREATE POLICY tenant_documents ON documents
  USING (owner_id = current_setting('app.current_owner_id', true)::uuid);

-- Expenses: isolate via project join
CREATE POLICY tenant_expenses ON expenses
  USING (
    project_id IN (
      SELECT id FROM projects
      WHERE owner_id = current_setting('app.current_owner_id', true)::uuid
    )
  );

-- Live Site Videos: isolate by owner_id
CREATE POLICY tenant_live_site_videos ON live_site_videos
  USING (owner_id = current_setting('app.current_owner_id', true)::uuid);

-- Stripe Invoice Records: isolate by owner_id
CREATE POLICY tenant_stripe_invoices ON stripe_invoice_records
  USING (owner_id = current_setting('app.current_owner_id', true)::uuid);

-- Audit Logs: isolate via user join
CREATE POLICY tenant_audit_logs ON audit_logs
  USING (
    user_id IN (
      SELECT id FROM users
      WHERE owner_id = current_setting('app.current_owner_id', true)::uuid
    )
  );

-- Support Logs: isolate by owner_id
CREATE POLICY tenant_support_logs ON support_logs
  USING (owner_id = current_setting('app.current_owner_id', true)::uuid);

-- ============================================================
-- SUPER ADMIN BYPASS ROLE
-- The app uses a separate PG role for super admin operations
-- that bypasses RLS entirely.
-- ============================================================

-- Create roles (run as postgres superuser)
-- CREATE ROLE fieldmate_app LOGIN PASSWORD 'secure_password';
-- CREATE ROLE fieldmate_superadmin LOGIN PASSWORD 'secure_password' BYPASSRLS;

-- GRANT ALL ON ALL TABLES IN SCHEMA public TO fieldmate_app;
-- GRANT ALL ON ALL TABLES IN SCHEMA public TO fieldmate_superadmin;
