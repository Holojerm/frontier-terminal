CREATE TABLE `token_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`stated_by` text NOT NULL,
	`ticker` text,
	`lab` text,
	`stated_on` text NOT NULL,
	`tokens` real NOT NULL,
	`per` text NOT NULL,
	`per_day` real,
	`qualifier` text NOT NULL,
	`scope` text,
	`quote` text NOT NULL,
	`origin` text NOT NULL,
	`document_id` text,
	`first_seen_at` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `token_claims_stated_idx` ON `token_claims` (`stated_on`);--> statement-breakpoint
CREATE INDEX `token_claims_lab_idx` ON `token_claims` (`lab`,`stated_on`);--> statement-breakpoint
ALTER TABLE `call_documents` ADD `tokens_read_at` text;