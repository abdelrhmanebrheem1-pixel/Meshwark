-- Marketplace and farm-cycle management. Additive only: legacy customers, stores and orders remain untouched.
ALTER TABLE users ADD COLUMN market_role TEXT CHECK(market_role IN ('farmer','trader'));
CREATE TABLE farms (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES users(id),
 name TEXT NOT NULL,
 manager_phone TEXT NOT NULL,
 governorate TEXT,
 city TEXT,
 address TEXT NOT NULL,
 bird_count INTEGER NOT NULL DEFAULT 0,
 avg_weight_kg REAL,
 breed TEXT,
 housing_type TEXT NOT NULL CHECK(housing_type IN ('ارضى','بطاريات')),
 sale_date TEXT,
 asking_price_kg REAL,
 notes TEXT,
 images_json TEXT,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_farms_status_sale ON farms(status,active,sale_date);
CREATE INDEX idx_farms_owner ON farms(owner_id);
CREATE INDEX idx_farms_location ON farms(governorate,city);
CREATE TABLE farm_cycles (
 id TEXT PRIMARY KEY,
 farm_id TEXT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
 cycle_no INTEGER NOT NULL,
 title TEXT,
 breed TEXT,
 start_date TEXT NOT NULL,
 initial_birds INTEGER NOT NULL DEFAULT 0,
 initial_weight_g REAL NOT NULL DEFAULT 40,
 current_birds INTEGER,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','archived')),
 notes TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(farm_id,cycle_no)
);
CREATE INDEX idx_cycles_farm ON farm_cycles(farm_id,status);
CREATE TABLE cycle_daily_logs (
 id TEXT PRIMARY KEY,
 cycle_id TEXT NOT NULL REFERENCES farm_cycles(id) ON DELETE CASCADE,
 log_date TEXT NOT NULL,
 age_days INTEGER NOT NULL,
 avg_weight_g REAL,
 feed_kg REAL NOT NULL DEFAULT 0,
 water_liters REAL NOT NULL DEFAULT 0,
 light_hours REAL,
 dark_hours REAL,
 fan_hours REAL,
 temperature_c REAL,
 mortality_count INTEGER NOT NULL DEFAULT 0,
 notes TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(cycle_id,log_date)
);
CREATE INDEX idx_cycle_logs_date ON cycle_daily_logs(cycle_id,log_date);
CREATE TABLE cycle_vaccinations (
 id TEXT PRIMARY KEY,
 cycle_id TEXT NOT NULL REFERENCES farm_cycles(id) ON DELETE CASCADE,
 scheduled_date TEXT NOT NULL,
 age_days INTEGER,
 vaccine_name TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','done','skipped')),
 notes TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE cycle_diseases (
 id TEXT PRIMARY KEY,
 cycle_id TEXT NOT NULL REFERENCES farm_cycles(id) ON DELETE CASCADE,
 reported_date TEXT NOT NULL,
 age_days INTEGER,
 disease_name TEXT NOT NULL,
 symptoms TEXT,
 treatment TEXT,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','monitoring','closed')),
 notes TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE market_inquiries (
 id TEXT PRIMARY KEY,
 farm_id TEXT NOT NULL REFERENCES farms(id),
 trader_id TEXT NOT NULL REFERENCES users(id),
 quantity INTEGER NOT NULL,
 target_price_kg REAL,
 message TEXT,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','contacted','accepted','rejected','closed')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_market_inquiries_farm ON market_inquiries(farm_id,status);
CREATE INDEX idx_market_inquiries_trader ON market_inquiries(trader_id,created_at);
CREATE TABLE farm_favorites (
 trader_id TEXT NOT NULL REFERENCES users(id),
 farm_id TEXT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(trader_id,farm_id)
);

ALTER TABLE farms ADD COLUMN area_m2 REAL;
