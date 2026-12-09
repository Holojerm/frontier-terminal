CREATE TABLE `spv_holdings` (
	`id` text PRIMARY KEY NOT NULL,
	`vehicle_id` text NOT NULL,
	`accession_no` text NOT NULL,
	`filer` text NOT NULL,
	`series` text,
	`period` text NOT NULL,
	`name` text NOT NULL,
	`title` text NOT NULL,
	`cusip` text NOT NULL,
	`balance` real NOT NULL,
	`units` text NOT NULL,
	`currency` text NOT NULL,
	`value_usd` real NOT NULL,
	`price` real,
	`coupon` real,
	`maturity` text,
	`asset_cat` text,
	`fair_value_level` integer,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `spv_holdings_vehicle_idx` ON `spv_holdings` (`vehicle_id`,`cusip`,`period`);--> statement-breakpoint
CREATE TABLE `spv_reports` (
	`accession_no` text PRIMARY KEY NOT NULL,
	`vehicle_id` text NOT NULL,
	`cik` text NOT NULL,
	`filer` text NOT NULL,
	`period` text NOT NULL,
	`filed` text NOT NULL,
	`status` text NOT NULL,
	`detail` text,
	`series` text,
	`raw_key` text,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `spv_reports_vehicle_idx` ON `spv_reports` (`vehicle_id`,`period`);--> statement-breakpoint
CREATE INDEX `spv_reports_status_idx` ON `spv_reports` (`status`,`filed`);