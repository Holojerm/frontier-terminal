CREATE TABLE `ranking_days` (
	`day` text NOT NULL,
	`prefix` text NOT NULL,
	`tokens` integer NOT NULL,
	`n` integer NOT NULL,
	PRIMARY KEY(`day`, `prefix`)
);
--> statement-breakpoint
CREATE INDEX `archive_captures_axis_idx` ON `archive_captures` (`axis`,`fetched_at`);--> statement-breakpoint
CREATE INDEX `grid_load_days_fetched_idx` ON `grid_load_days` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `filed_fact_reads_kind_idx` ON `filed_fact_reads` (`kind`,`status`,`started_at`);--> statement-breakpoint
CREATE INDEX `filed_facts_stated_idx` ON `filed_facts` (`filed`,`id`) WHERE basis <> 'companyconcept';
--> statement-breakpoint
-- Everything below is written by hand: drizzle-kit does not manage triggers.
-- ranking_days is the `ranking` entities summed per UTC day and permaslug prefix,
-- with the filters the week and month reads applied to every row (a text slug, a
-- numeric token count, a date SQLite can read). The triggers are created before the
-- backfill, and the backfill overwrites, so a row written between the two is counted once.
CREATE TRIGGER `ranking_days_insert` AFTER INSERT ON `entities`
WHEN NEW.`entity_type` = 'ranking'
BEGIN
  INSERT INTO `ranking_days` (`day`, `prefix`, `tokens`, `n`)
  SELECT
    date(json_extract(NEW.`payload`, '$.date')),
    CASE WHEN instr(json_extract(NEW.`payload`, '$.model_permaslug'), '/') > 0
      THEN substr(json_extract(NEW.`payload`, '$.model_permaslug'), 1, instr(json_extract(NEW.`payload`, '$.model_permaslug'), '/') - 1)
      ELSE json_extract(NEW.`payload`, '$.model_permaslug') END,
    json_extract(NEW.`payload`, '$.total_tokens'),
    1
  WHERE typeof(json_extract(NEW.`payload`, '$.model_permaslug')) = 'text'
    AND typeof(json_extract(NEW.`payload`, '$.total_tokens')) IN ('integer', 'real')
    AND date(json_extract(NEW.`payload`, '$.date')) IS NOT NULL
  ON CONFLICT (`day`, `prefix`) DO UPDATE SET `tokens` = `tokens` + excluded.`tokens`, `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `ranking_days_delete` AFTER DELETE ON `entities`
WHEN OLD.`entity_type` = 'ranking'
BEGIN
  UPDATE `ranking_days`
  SET `tokens` = `tokens` - json_extract(OLD.`payload`, '$.total_tokens'), `n` = `n` - 1
  WHERE `day` = date(json_extract(OLD.`payload`, '$.date'))
    AND `prefix` = CASE WHEN instr(json_extract(OLD.`payload`, '$.model_permaslug'), '/') > 0
      THEN substr(json_extract(OLD.`payload`, '$.model_permaslug'), 1, instr(json_extract(OLD.`payload`, '$.model_permaslug'), '/') - 1)
      ELSE json_extract(OLD.`payload`, '$.model_permaslug') END
    AND typeof(json_extract(OLD.`payload`, '$.model_permaslug')) = 'text'
    AND typeof(json_extract(OLD.`payload`, '$.total_tokens')) IN ('integer', 'real');
  DELETE FROM `ranking_days`
  WHERE `n` <= 0 AND `day` = date(json_extract(OLD.`payload`, '$.date'));
END;
--> statement-breakpoint
-- An upsert that rewrites a day's row (OpenRouter restates its last 30 days) takes
-- the old count out and puts the new one in.
CREATE TRIGGER `ranking_days_update` AFTER UPDATE OF `payload` ON `entities`
WHEN NEW.`entity_type` = 'ranking'
BEGIN
  UPDATE `ranking_days`
  SET `tokens` = `tokens` - json_extract(OLD.`payload`, '$.total_tokens'), `n` = `n` - 1
  WHERE `day` = date(json_extract(OLD.`payload`, '$.date'))
    AND `prefix` = CASE WHEN instr(json_extract(OLD.`payload`, '$.model_permaslug'), '/') > 0
      THEN substr(json_extract(OLD.`payload`, '$.model_permaslug'), 1, instr(json_extract(OLD.`payload`, '$.model_permaslug'), '/') - 1)
      ELSE json_extract(OLD.`payload`, '$.model_permaslug') END
    AND typeof(json_extract(OLD.`payload`, '$.model_permaslug')) = 'text'
    AND typeof(json_extract(OLD.`payload`, '$.total_tokens')) IN ('integer', 'real');
  DELETE FROM `ranking_days`
  WHERE `n` <= 0 AND `day` = date(json_extract(OLD.`payload`, '$.date'));
  INSERT INTO `ranking_days` (`day`, `prefix`, `tokens`, `n`)
  SELECT
    date(json_extract(NEW.`payload`, '$.date')),
    CASE WHEN instr(json_extract(NEW.`payload`, '$.model_permaslug'), '/') > 0
      THEN substr(json_extract(NEW.`payload`, '$.model_permaslug'), 1, instr(json_extract(NEW.`payload`, '$.model_permaslug'), '/') - 1)
      ELSE json_extract(NEW.`payload`, '$.model_permaslug') END,
    json_extract(NEW.`payload`, '$.total_tokens'),
    1
  WHERE typeof(json_extract(NEW.`payload`, '$.model_permaslug')) = 'text'
    AND typeof(json_extract(NEW.`payload`, '$.total_tokens')) IN ('integer', 'real')
    AND date(json_extract(NEW.`payload`, '$.date')) IS NOT NULL
  ON CONFLICT (`day`, `prefix`) DO UPDATE SET `tokens` = `tokens` + excluded.`tokens`, `n` = `n` + 1;
END;
--> statement-breakpoint
INSERT INTO `ranking_days` (`day`, `prefix`, `tokens`, `n`)
SELECT `day`, `prefix`, sum(`tokens`), count(*)
FROM (
  SELECT
    date(json_extract(`payload`, '$.date')) AS `day`,
    CASE WHEN instr(json_extract(`payload`, '$.model_permaslug'), '/') > 0
      THEN substr(json_extract(`payload`, '$.model_permaslug'), 1, instr(json_extract(`payload`, '$.model_permaslug'), '/') - 1)
      ELSE json_extract(`payload`, '$.model_permaslug') END AS `prefix`,
    json_extract(`payload`, '$.total_tokens') AS `tokens`
  FROM `entities`
  WHERE `entity_type` = 'ranking'
    AND typeof(json_extract(`payload`, '$.model_permaslug')) = 'text'
    AND typeof(json_extract(`payload`, '$.total_tokens')) IN ('integer', 'real')
)
WHERE `day` IS NOT NULL
GROUP BY `day`, `prefix`
ON CONFLICT (`day`, `prefix`) DO UPDATE SET `tokens` = excluded.`tokens`, `n` = excluded.`n`;
