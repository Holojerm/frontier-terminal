CREATE TABLE `capital_raises` (
	`id` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text NOT NULL,
	`issuer` text NOT NULL,
	`instrument` text NOT NULL,
	`class` text NOT NULL,
	`event` text NOT NULL,
	`date` text NOT NULL,
	`currency` text NOT NULL,
	`amount` real,
	`amount_basis` text NOT NULL,
	`shares` real,
	`price` real,
	`reference_price` real,
	`reference_date` text,
	`coupon` real,
	`maturity` text,
	`conversion_price` real,
	`conversion_premium_pct` real,
	`warrants` real,
	`warrant_strike` real,
	`warrant_expiry` text,
	`label` text NOT NULL,
	`quote` text NOT NULL,
	`series_key` text NOT NULL,
	`accession_no` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`raw_key` text NOT NULL,
	`first_seen_at` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `capital_raises_cik_idx` ON `capital_raises` (`cik`,`date`);--> statement-breakpoint
CREATE INDEX `capital_raises_instrument_idx` ON `capital_raises` (`instrument`,`date`);--> statement-breakpoint
CREATE INDEX `capital_raises_series_idx` ON `capital_raises` (`series_key`);--> statement-breakpoint
CREATE TABLE `raise_feed_pages` (
	`name` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`filing_from` text NOT NULL,
	`filing_to` text NOT NULL,
	`filings` integer NOT NULL,
	`read_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `raise_filings` (
	`accession_no` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text NOT NULL,
	`form` text NOT NULL,
	`items` text NOT NULL,
	`filed` text NOT NULL,
	`status` text NOT NULL,
	`detail` text,
	`raises` integer NOT NULL,
	`notes` integer NOT NULL,
	`raw_key` text,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `raise_filings_status_idx` ON `raise_filings` (`status`,`filed`);--> statement-breakpoint
CREATE INDEX `raise_filings_ticker_idx` ON `raise_filings` (`ticker`,`filed`);