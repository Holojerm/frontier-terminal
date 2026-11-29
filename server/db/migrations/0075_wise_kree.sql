CREATE TABLE `obligation_filings` (
	`accession_no` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`report_date` text,
	`status` text NOT NULL,
	`detail` text,
	`obligations` integer NOT NULL,
	`raw_key` text,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `obligation_filings_status_idx` ON `obligation_filings` (`status`,`filed`);--> statement-breakpoint
CREATE INDEX `obligation_filings_ticker_idx` ON `obligation_filings` (`ticker`,`filed`);--> statement-breakpoint
CREATE TABLE `off_balance_obligations` (
	`id` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text NOT NULL,
	`issuer` text NOT NULL,
	`kind` text NOT NULL,
	`concept` text,
	`dims` text NOT NULL,
	`as_of` text NOT NULL,
	`value` real NOT NULL,
	`basis` text NOT NULL,
	`quote` text NOT NULL,
	`accession_no` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`period_end` text NOT NULL,
	`raw_key` text NOT NULL,
	`first_seen_at` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `off_balance_obligations_series_idx` ON `off_balance_obligations` (`ticker`,`kind`,`as_of`);--> statement-breakpoint
CREATE INDEX `off_balance_obligations_filed_idx` ON `off_balance_obligations` (`filed`,`id`);