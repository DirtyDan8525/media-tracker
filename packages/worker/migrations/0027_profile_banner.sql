-- Profile banner (Dan, 2026-12-08): which cover or colour, and how blurry. JSON (shared/src/banner.ts); NULL = the default (your #1).
ALTER TABLE users ADD COLUMN banner_json TEXT;
