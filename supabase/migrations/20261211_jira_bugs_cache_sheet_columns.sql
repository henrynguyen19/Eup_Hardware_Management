-- Thêm các cột từ Google Sheet vào jira_bugs_cache
-- Chạy trong Supabase SQL Editor

ALTER TABLE jira_bugs_cache
  ADD COLUMN IF NOT EXISTS stt            int,
  ADD COLUMN IF NOT EXISTS ngay_tao       text,
  ADD COLUMN IF NOT EXISTS link           text,
  ADD COLUMN IF NOT EXISTS customer_code  text,
  ADD COLUMN IF NOT EXISTS due_date_sheet text,
  ADD COLUMN IF NOT EXISTS done_date      text,
  ADD COLUMN IF NOT EXISTS bug_type       text,
  ADD COLUMN IF NOT EXISTS reporter       text;

-- Xóa các bug sai (không phải của EUP — không phải từ euptw.atlassian.net)
-- Giữ lại EPB-, GO-, HSN-, SG-, UN-, EUD- là các project key EUP đang dùng
DELETE FROM jira_bugs_cache
WHERE issue_key NOT SIMILAR TO '(EPB|GO|HSN|SG|UN|EUD)-%';
