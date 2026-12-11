-- Migration: thêm các cột còn thiếu vào jira_bugs_cache
-- Chạy trong Supabase SQL Editor

ALTER TABLE jira_bugs_cache
  ADD COLUMN IF NOT EXISTS duedate         text,
  ADD COLUMN IF NOT EXISTS assignee        text,
  ADD COLUMN IF NOT EXISTS linked_issues   jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_closed       boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS jira_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at      timestamptz DEFAULT now();
