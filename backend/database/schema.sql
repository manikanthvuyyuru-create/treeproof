-- TreeProof PostgreSQL schema
-- gen_random_uuid() is built into PostgreSQL 13+ (no extension required)

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('INDIVIDUAL','ORGANIZER','CARETAKER','INSPECTOR','ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE project_visibility AS ENUM ('PUBLIC','PRIVATE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE project_status AS ENUM ('PLANNED','ACTIVE','COMPLETED','ARCHIVED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE tree_status AS ENUM ('ALIVE','DEAD','MISSING','NEEDS_ATTENTION','NEEDS_INSPECTION','UNDER_REVIEW');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE review_status AS ENUM ('PENDING','SUBMITTED','APPROVED','REJECTED','FLAGGED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE task_status AS ENUM ('PENDING','IN_PROGRESS','COMPLETED','OVERDUE','CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE task_type AS ENUM ('WATERING','WEEDING','SOIL_MAINTENANCE','MULCHING','TREE_PROTECTION','TREE_INSPECTION','OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) UNIQUE NOT NULL,
  phone VARCHAR(40),
  password_hash VARCHAR(255) NOT NULL,
  role user_role NOT NULL DEFAULT 'INDIVIDUAL',
  profile_image TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS projects (
  project_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name VARCHAR(160) NOT NULL,
  description TEXT,
  organizer_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  start_date DATE,
  end_date DATE,
  target_tree_count INTEGER CHECK (target_tree_count IS NULL OR target_tree_count >= 0),
  location TEXT,
  visibility project_visibility NOT NULL DEFAULT 'PRIVATE',
  status project_status NOT NULL DEFAULT 'ACTIVE',
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sites (
  site_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  site_name VARCHAR(160) NOT NULL,
  address TEXT,
  latitude DECIMAL(9,6),
  longitude DECIMAL(9,6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_members (
  membership_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  role VARCHAR(40) NOT NULL DEFAULT 'MEMBER',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id, user_id)
);

CREATE TABLE IF NOT EXISTS trees (
  tree_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_code VARCHAR(30) UNIQUE NOT NULL,
  site_id UUID NOT NULL REFERENCES sites(site_id) ON DELETE RESTRICT,
  species_name VARCHAR(120),
  common_name VARCHAR(120),
  planted_date DATE NOT NULL,
  planted_by UUID REFERENCES users(user_id) ON DELETE SET NULL,
  caretaker_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
  current_status tree_status NOT NULL DEFAULT 'NEEDS_INSPECTION',
  replacement_of UUID REFERENCES trees(tree_id) ON DELETE SET NULL,
  latitude DECIMAL(9,6),
  longitude DECIMAL(9,6),
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT replacement_not_self CHECK (replacement_of IS NULL OR replacement_of <> tree_id)
);

-- Sequence for human-friendly tree codes (collision-safe)
CREATE SEQUENCE IF NOT EXISTS tree_code_seq START 1;

CREATE TABLE IF NOT EXISTS inspections (
  inspection_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id UUID NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
  inspector_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  inspection_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  condition tree_status NOT NULL,
  height_cm DECIMAL(8,2) CHECK (height_cm IS NULL OR height_cm >= 0),
  trunk_girth_cm DECIMAL(8,2) CHECK (trunk_girth_cm IS NULL OR trunk_girth_cm >= 0),
  leaf_condition VARCHAR(60),
  soil_condition VARCHAR(60),
  watering_condition VARCHAR(60),
  remarks TEXT,
  review_status review_status NOT NULL DEFAULT 'SUBMITTED',
  reviewed_by UUID REFERENCES users(user_id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  latitude DECIMAL(9,6),
  longitude DECIMAL(9,6),
  idempotency_key VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(80);

CREATE TABLE IF NOT EXISTS tree_photos (
  photo_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id UUID NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
  inspection_id UUID REFERENCES inspections(inspection_id) ON DELETE SET NULL,
  uploaded_by UUID REFERENCES users(user_id) ON DELETE SET NULL,
  photo_url TEXT NOT NULL,
  public_id TEXT,
  captured_at TIMESTAMPTZ,
  latitude DECIMAL(9,6),
  longitude DECIMAL(9,6),
  review_status review_status NOT NULL DEFAULT 'APPROVED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS care_tasks (
  task_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id UUID REFERENCES trees(tree_id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(project_id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES users(user_id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(user_id) ON DELETE SET NULL,
  task_type task_type NOT NULL DEFAULT 'OTHER',
  description TEXT,
  due_date DATE,
  completed_at TIMESTAMPTZ,
  task_status task_status NOT NULL DEFAULT 'PENDING',
  idempotency_key VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE care_tasks ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(80);

CREATE TABLE IF NOT EXISTS activity_logs (
  activity_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id UUID,
  action VARCHAR(60) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  type VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body TEXT,
  entity_type VARCHAR(60),
  entity_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One-time 6-digit email verification codes (registration and email change)
CREATE TABLE IF NOT EXISTS email_verifications (
  verification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(160) NOT NULL,
  purpose VARCHAR(40) NOT NULL,
  code_hash VARCHAR(128) NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_projects_organizer ON projects(organizer_id);
CREATE INDEX IF NOT EXISTS idx_sites_project ON sites(project_id);
CREATE INDEX IF NOT EXISTS idx_members_project ON project_members(project_id);
CREATE INDEX IF NOT EXISTS idx_members_user ON project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_email_verifications_lookup ON email_verifications (LOWER(email), purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trees_site ON trees(site_id);
CREATE INDEX IF NOT EXISTS idx_trees_code ON trees(tree_code);
CREATE INDEX IF NOT EXISTS idx_trees_status ON trees(current_status);
CREATE INDEX IF NOT EXISTS idx_trees_caretaker ON trees(caretaker_id);
CREATE INDEX IF NOT EXISTS idx_trees_replacement_of ON trees(replacement_of);
CREATE INDEX IF NOT EXISTS idx_inspections_tree ON inspections(tree_id);
CREATE INDEX IF NOT EXISTS idx_inspections_date ON inspections(inspection_date DESC);
CREATE INDEX IF NOT EXISTS idx_photos_tree ON tree_photos(tree_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned ON care_tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON care_tasks(task_status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON care_tasks(due_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tasks_idempotency ON care_tasks(created_by, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_inspections_idempotency ON inspections(inspector_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activity_entity ON activity_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);
