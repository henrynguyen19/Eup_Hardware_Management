-- Xóa toàn bộ bug không phải EPB- ra khỏi jira_bugs_cache
-- Chỉ giữ lại bug có issue_key bắt đầu bằng EPB-
DELETE FROM jira_bugs_cache
WHERE issue_key NOT LIKE 'EPB-%';
