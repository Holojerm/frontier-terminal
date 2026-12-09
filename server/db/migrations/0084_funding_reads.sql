CREATE TABLE `atm_sales` (
	`id` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text NOT NULL,
	`accession_no` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`months` integer,
	`shares` real,
	`currency` text NOT NULL,
	`amount` real NOT NULL,
	`amount_basis` text NOT NULL,
	`quote` text NOT NULL,
	`raw_key` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `atm_sales_cik_idx` ON `atm_sales` (`cik`,`period_end`);--> statement-breakpoint
CREATE TABLE `cash_flow_filings` (
	`accession_no` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`report_date` text,
	`status` text NOT NULL,
	`detail` text,
	`report` text,
	`lines` integer NOT NULL,
	`atm_sales` integer NOT NULL,
	`raw_key` text,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `cash_flow_filings_status_idx` ON `cash_flow_filings` (`status`,`filed`);--> statement-breakpoint
CREATE INDEX `cash_flow_filings_ticker_idx` ON `cash_flow_filings` (`ticker`,`filed`);--> statement-breakpoint
CREATE TABLE `financing_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text NOT NULL,
	`accession_no` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`element` text NOT NULL,
	`label` text NOT NULL,
	`bucket` text NOT NULL,
	`atm` integer NOT NULL,
	`period_end` text NOT NULL,
	`months` integer NOT NULL,
	`value` real NOT NULL,
	`raw_key` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `financing_lines_cik_idx` ON `financing_lines` (`cik`,`period_end`);--> statement-breakpoint
CREATE INDEX `financing_lines_accession_idx` ON `financing_lines` (`accession_no`);--> statement-breakpoint
CREATE TABLE `form_d_filings` (
	`accession_no` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`cik` text NOT NULL,
	`issuer` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`status` text NOT NULL,
	`detail` text,
	`offering_key` text,
	`first_sale` text,
	`more_than_one_year` integer,
	`securities` text,
	`exemptions` text,
	`total_offering` real,
	`amount_sold` real,
	`remaining` real,
	`investors` integer,
	`clarification` text,
	`raw_key` text,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `form_d_filings_status_idx` ON `form_d_filings` (`status`,`filed`);--> statement-breakpoint
CREATE INDEX `form_d_filings_entity_idx` ON `form_d_filings` (`entity_id`,`filed`);