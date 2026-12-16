PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=4000;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,handle TEXT NOT NULL UNIQUE,hash TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS calendar_assets(id TEXT PRIMARY KEY,original BLOB NOT NULL,preview BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS calendar_collections(
 id TEXT PRIMARY KEY,name TEXT NOT NULL,style TEXT NOT NULL,description TEXT NOT NULL,preset TEXT NOT NULL,
 cover TEXT REFERENCES calendar_assets(id),status TEXT NOT NULL CHECK(status IN ('draft','preview','live','retired')),created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS calendar_templates(
 id TEXT PRIMARY KEY,collection TEXT NOT NULL REFERENCES calendar_collections(id),month INTEGER NOT NULL CHECK(month BETWEEN 1 AND 12),
 name TEXT NOT NULL,preset TEXT NOT NULL,dx INTEGER NOT NULL DEFAULT 0,dy INTEGER NOT NULL DEFAULT 0,hy INTEGER NOT NULL DEFAULT 0,
 asset TEXT REFERENCES calendar_assets(id),approved INTEGER NOT NULL DEFAULT 0, UNIQUE(collection,month)
);
CREATE TABLE IF NOT EXISTS calendar_products(id TEXT PRIMARY KEY,name TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('month','series','bundle')),price INTEGER NOT NULL CHECK(price>0),active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS calendar_product_items(product TEXT REFERENCES calendar_products(id),slot TEXT REFERENCES calendar_templates(id),PRIMARY KEY(product,slot));
CREATE TABLE IF NOT EXISTS calendar_orders(
 id TEXT PRIMARY KEY,user TEXT NOT NULL REFERENCES users(id),product TEXT NOT NULL REFERENCES calendar_products(id),name TEXT NOT NULL,
 amount INTEGER NOT NULL,currency TEXT NOT NULL DEFAULT 'CNY',provider TEXT NOT NULL,created INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','paid','closed','refunded','partial')),payment TEXT,checkout TEXT,link TEXT,paid INTEGER,refunded INTEGER NOT NULL DEFAULT 0,
 UNIQUE(provider,payment),UNIQUE(provider,checkout)
);
CREATE INDEX IF NOT EXISTS order_history ON calendar_orders(user,created DESC);
CREATE TABLE IF NOT EXISTS calendar_order_items(orders TEXT REFERENCES calendar_orders(id),slot TEXT REFERENCES calendar_templates(id),PRIMARY KEY(orders,slot));
CREATE TABLE IF NOT EXISTS calendar_payment_events(provider TEXT,event TEXT,orders TEXT REFERENCES calendar_orders(id),created INTEGER NOT NULL,PRIMARY KEY(provider,event));
CREATE TABLE IF NOT EXISTS calendar_entitlements(
 user TEXT REFERENCES users(id),orders TEXT,slot TEXT,granted INTEGER NOT NULL,revoked INTEGER,
 PRIMARY KEY(orders,slot),FOREIGN KEY(orders,slot) REFERENCES calendar_order_items(orders,slot)
);
CREATE INDEX IF NOT EXISTS permissions ON calendar_entitlements(user,slot,revoked);
CREATE TABLE IF NOT EXISTS user_calendars(user TEXT PRIMARY KEY REFERENCES users(id),collection TEXT REFERENCES calendar_collections(id),year INTEGER,month INTEGER,weekStart INTEGER);
CREATE TABLE IF NOT EXISTS user_calendar_month_settings(user TEXT REFERENCES users(id),slot TEXT REFERENCES calendar_templates(id),year INTEGER,data TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(user,slot,year));
CREATE TABLE IF NOT EXISTS calendar_events(id TEXT PRIMARY KEY,user TEXT NOT NULL REFERENCES users(id),date TEXT NOT NULL,title TEXT NOT NULL,description TEXT,start TEXT,end TEXT,color TEXT);
CREATE INDEX IF NOT EXISTS agenda ON calendar_events(user,date,start);
