CREATE TABLE `class_map_asks` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`class` text NOT NULL,
	`asked` integer NOT NULL,
	`last_asked_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `judge_runs` ADD `changed_at` text;--> statement-breakpoint
CREATE INDEX `judge_runs_changed_at_idx` ON `judge_runs` (`changed_at`);