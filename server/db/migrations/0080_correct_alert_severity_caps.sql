-- Apply two severity caps to alerts stored before the Worker enforced them, so
-- every reader (the feed, its tier filters, MCP, webhooks, social) sees them.
--
-- A hiring-only alert is never critical (layers/talent/server/pipeline/hiring-floor.ts):
-- a job board cannot tell a role filled from a role moved or a hire paused, not even
-- when a department goes dark. Eight judged alerts in production were critical, among
-- them "Anthropic's Data Science & Analytics department goes dark as three Data
-- Engineer roles close" (2026-12-03).
UPDATE `alerts` SET `severity` = 'notable'
WHERE `severity` = 'critical'
  AND EXISTS (SELECT 1 FROM json_each(`alerts`.`change_ids`))
  AND NOT EXISTS (
    SELECT 1 FROM json_each(`alerts`.`change_ids`) AS j
    LEFT JOIN `changes` AS c ON c.`id` = j.`value`
    WHERE c.`entity_type` IS NOT 'job'
  );
--> statement-breakpoint
-- An alert citing only class-map sentences gone from the vendor's page is our quote
-- drifting, not news from the lab, unless the cell was later moved to another model
-- (layers/terminal/server/pipeline/judge/severity-gates.ts). Example: "Alibaba's models
-- page no longer has the sentences the matrix quotes for qwen4-max, qwen3.7-plus and
-- qwen3.8-flash…" (2026-12-08), whose three cells are still under review.
UPDATE `alerts` SET `severity` = 'info'
WHERE `severity` IN ('notable', 'critical')
  AND EXISTS (SELECT 1 FROM json_each(`alerts`.`change_ids`))
  AND NOT EXISTS (
    SELECT 1 FROM json_each(`alerts`.`change_ids`) AS j
    LEFT JOIN `changes` AS c ON c.`id` = j.`value`
    WHERE NOT coalesce(
      c.`entity_type` = 'recommendation'
        AND json_extract(c.`after_json`, '$.present') = 0
        AND NOT EXISTS (
          SELECT 1 FROM `class_map_decisions` AS d
          WHERE d.`provider` = json_extract(c.`after_json`, '$.provider')
            AND d.`class` = json_extract(c.`after_json`, '$.class')
            AND d.`model_slug` IS NOT json_extract(c.`after_json`, '$.model_slug')
            AND d.`decided_at` >= c.`detected_at`
        ),
      0
    )
  );
