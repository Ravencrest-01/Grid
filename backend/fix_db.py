from app import db
db.pool.open()
db.execute("ALTER TABLE tariff ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Europe/Berlin'")
