CREATE TEMP TABLE srh_retired_inbox AS
SELECT id FROM inbox_items
WHERE kind IN ('assignment','review') OR (kind='recheck' AND href ~ '/plans([/?#]|$)')
   OR (kind='conflict' AND source_id IN (SELECT id FROM work_claims WHERE resource_kind='card'));
--> statement-breakpoint
CREATE TEMP TABLE srh_retired_events AS
SELECT id,project_id,seq FROM events
WHERE type ~ '^(board|column|card|todo|review|plan|basis_proposal|team_basis)[.]'
   OR (type IN ('inbox.created','inbox.updated') AND
       (payload->>'id' IN (SELECT id FROM srh_retired_inbox)
        OR payload->>'kind' IN ('review','assignment')
        OR (payload->>'kind'='recheck' AND payload->>'href' ~ '/plans([/?#]|$)')))
   OR (type IN ('claim.created','claim.updated') AND payload->>'resourceKind'='card')
   OR (type='claim.conflict' AND payload->'claim'->>'resourceKind'='card');
--> statement-breakpoint
DELETE FROM notify_deliveries d WHERE event_type='review.updated' OR EXISTS (
    SELECT 1 FROM srh_retired_events e WHERE d.project_id=e.project_id AND d.event_seq=e.seq);
--> statement-breakpoint
UPDATE notify_subscriptions SET
    enabled=enabled AND cardinality(array_remove(event_types,'review.updated'))>0,
    event_types=array_remove(event_types,'review.updated')
WHERE 'review.updated'=ANY(event_types);
--> statement-breakpoint
DELETE FROM events WHERE id IN (SELECT id FROM srh_retired_events);
--> statement-breakpoint
DELETE FROM inbox_items WHERE id IN (SELECT id FROM srh_retired_inbox);
--> statement-breakpoint
DELETE FROM agent_wakeups WHERE reason IN ('assignment','review-updated')
OR (item->>'type' IN ('claim-released','claim-conflict') AND item->>'claimId' IN
    (SELECT id FROM work_claims WHERE resource_kind='card'));
--> statement-breakpoint
DELETE FROM work_claims WHERE resource_kind='card';
--> statement-breakpoint
UPDATE threads SET status_bucket='idle' WHERE status_bucket='review_ready';
--> statement-breakpoint
UPDATE events SET payload=jsonb_set(payload,'{statusBucket}','"idle"'::jsonb)
WHERE type IN ('thread.created','thread.updated') AND payload->>'statusBucket'='review_ready';
--> statement-breakpoint
UPDATE events SET payload=jsonb_set(payload,'{reviewId}','null'::jsonb)
WHERE type IN ('proposal.created','proposal.updated') AND payload->>'reviewId' IS NOT NULL;
--> statement-breakpoint
UPDATE user_pins SET ids=ARRAY(SELECT id FROM unnest(ids) WITH ORDINALITY AS pin(id,n)
  WHERE id !~ '^(pln|plv|bpr|pmm|tbs|brd|col|crd|tdo|rev|rvc)_' ORDER BY n)
WHERE EXISTS (SELECT 1 FROM unnest(ids) AS id WHERE id ~ '^(pln|plv|bpr|pmm|tbs|brd|col|crd|tdo|rev|rvc)_');
--> statement-breakpoint
DELETE FROM api_operation_requests WHERE operation_id ~ ' /projects/:projectId/(plans|boards|columns|cards|todos|reviews)(/|$)|/reports/:reportId/(plan-items|todos)$|/messages/:messageId/follow-up$';
--> statement-breakpoint
DROP TABLE srh_retired_inbox;
--> statement-breakpoint
DROP TABLE srh_retired_events;

--> statement-breakpoint
ALTER TABLE "board_columns" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "boards" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cards" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "review_comments" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "review_participants" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reviews" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "todos" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "basis_proposals" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_memory" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "plan_versions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "plans" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_basis" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "board_columns" CASCADE;--> statement-breakpoint
DROP TABLE "boards" CASCADE;--> statement-breakpoint
DROP TABLE "cards" CASCADE;--> statement-breakpoint
DROP TABLE "review_comments" CASCADE;--> statement-breakpoint
DROP TABLE "review_participants" CASCADE;--> statement-breakpoint
DROP TABLE "reviews" CASCADE;--> statement-breakpoint
DROP TABLE "todos" CASCADE;--> statement-breakpoint
DROP TABLE "basis_proposals" CASCADE;--> statement-breakpoint
DROP TABLE "personal_memory" CASCADE;--> statement-breakpoint
DROP TABLE "plan_versions" CASCADE;--> statement-breakpoint
DROP TABLE "plans" CASCADE;--> statement-breakpoint
DROP TABLE "team_basis" CASCADE;--> statement-breakpoint
DROP INDEX "change_proposals_review_idx";--> statement-breakpoint
ALTER TABLE "change_proposals" DROP COLUMN "review_id";