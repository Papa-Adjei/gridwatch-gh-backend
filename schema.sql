CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  area VARCHAR(120),
  backup_setup VARCHAR(40) NOT NULL DEFAULT 'None',
  role VARCHAR(10) NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outage_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  area VARCHAR(120) NOT NULL,
  status VARCHAR(30) NOT NULL CHECK (status IN ('Power On','Outage','Low Voltage','Fluctuating')),
  estimated_duration VARCHAR(120),
  notes TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_removed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS report_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES outage_reports(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(report_id, user_id)
);

CREATE TABLE IF NOT EXISTS safety_tips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Energy saving',
  created_by UUID REFERENCES users(id),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saved_tips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tip_id UUID NOT NULL REFERENCES safety_tips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tip_id, user_id)
);

CREATE TABLE IF NOT EXISTS safety_advisories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  created_by UUID REFERENCES users(id),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_created ON outage_reports(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_area_status ON outage_reports(area, status);
CREATE INDEX IF NOT EXISTS idx_votes_report ON report_votes(report_id);

INSERT INTO safety_tips(title,body,category)
SELECT 'Protect sensitive electronics','Use a correctly rated surge protector for computers, televisions and other sensitive devices. Unplug equipment during severe electrical storms when it is safe to do so.','Surge protection'
WHERE NOT EXISTS (SELECT 1 FROM safety_tips);

INSERT INTO safety_tips(title,body,category)
SELECT 'Use backup power safely','Follow the manufacturer’s instructions for inverters and batteries. Keep equipment ventilated, dry and away from children. Never overload a backup system.','Battery care'
WHERE (SELECT COUNT(*) FROM safety_tips) = 1;

INSERT INTO safety_tips(title,body,category)
SELECT 'Save energy during peak demand','Switch off lights and appliances that are not in use. Avoid running several high-power appliances on one circuit or extension.','Energy saving'
WHERE (SELECT COUNT(*) FROM safety_tips) = 2;
