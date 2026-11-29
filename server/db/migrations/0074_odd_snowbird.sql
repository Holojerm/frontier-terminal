CREATE TABLE `credit_documents` (
	`document_id` text PRIMARY KEY NOT NULL,
	`accession_no` text NOT NULL,
	`cik` text NOT NULL,
	`filer` text NOT NULL,
	`form` text NOT NULL,
	`file_type` text NOT NULL,
	`filed` text NOT NULL,
	`kind` text NOT NULL,
	`scope` text NOT NULL,
	`status` text NOT NULL,
	`detail` text,
	`raw_key` text,
	`tranches` integer NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `credit_documents_status_idx` ON `credit_documents` (`status`,`filed`);--> statement-breakpoint
CREATE INDEX `credit_documents_cik_idx` ON `credit_documents` (`cik`,`filed`);--> statement-breakpoint
CREATE TABLE `credit_sweep_months` (
	`month` text PRIMARY KEY NOT NULL,
	`searched_at` text NOT NULL,
	`hits` integer NOT NULL,
	`status` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `debt_offerings` (
	`id` text PRIMARY KEY NOT NULL,
	`cik` text NOT NULL,
	`ticker` text,
	`issuer` text NOT NULL,
	`accession_no` text NOT NULL,
	`form` text NOT NULL,
	`filed` text NOT NULL,
	`trade_date` text NOT NULL,
	`settlement_date` text,
	`basis` text NOT NULL,
	`scope` text NOT NULL,
	`moodys` text,
	`moodys_outlook` text,
	`sp` text,
	`sp_outlook` text,
	`fitch` text,
	`fitch_outlook` text,
	`rating_notch` integer,
	`ratings_text` text,
	`raw_key` text NOT NULL,
	`first_seen_at` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `debt_offerings_cik_idx` ON `debt_offerings` (`cik`,`trade_date`);--> statement-breakpoint
CREATE INDEX `debt_offerings_scope_idx` ON `debt_offerings` (`scope`,`trade_date`);--> statement-breakpoint
CREATE TABLE `debt_tranches` (
	`id` text PRIMARY KEY NOT NULL,
	`offering_id` text NOT NULL,
	`cik` text NOT NULL,
	`ticker` text,
	`trade_date` text NOT NULL,
	`label` text NOT NULL,
	`currency` text NOT NULL,
	`principal` real,
	`maturity` text NOT NULL,
	`maturity_precision` text NOT NULL,
	`tenor_years` real NOT NULL,
	`coupon` real,
	`rate_type` text NOT NULL,
	`price_to_public` real,
	`benchmark` text,
	`benchmark_kind` text,
	`benchmark_yield` real,
	`spread_bp` real,
	`yield` real,
	`spread_basis` text,
	`check` text NOT NULL,
	`cusip` text,
	`quote` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `debt_tranches_cik_idx` ON `debt_tranches` (`cik`,`trade_date`);--> statement-breakpoint
CREATE INDEX `debt_tranches_offering_idx` ON `debt_tranches` (`offering_id`);--> statement-breakpoint
CREATE INDEX `debt_tranches_curve_idx` ON `debt_tranches` (`benchmark_kind`,`trade_date`);--> statement-breakpoint
CREATE TABLE `treasury_par_curve` (
	`date` text NOT NULL,
	`tenor_months` integer NOT NULL,
	`yield` real NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL,
	PRIMARY KEY(`date`, `tenor_months`)
);
