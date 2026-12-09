CREATE TABLE `spv_documents` (
	`document_id` text PRIMARY KEY NOT NULL,
	`accession_no` text NOT NULL,
	`cik` text NOT NULL,
	`filer` text NOT NULL,
	`form` text NOT NULL,
	`file_type` text NOT NULL,
	`filed` text NOT NULL,
	`search` text NOT NULL,
	`status` text NOT NULL,
	`detail` text,
	`raw_key` text,
	`excerpts` integer NOT NULL,
	`judged_at` text,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `spv_documents_status_idx` ON `spv_documents` (`status`,`judged_at`,`filed`);--> statement-breakpoint
CREATE INDEX `spv_documents_filed_idx` ON `spv_documents` (`search`,`filed`);--> statement-breakpoint
CREATE TABLE `spv_found_ties` (
	`id` text PRIMARY KEY NOT NULL,
	`vehicle_key` text NOT NULL,
	`role` text NOT NULL,
	`campus` text NOT NULL,
	`tenant_ticker` text NOT NULL,
	`links` integer NOT NULL,
	`quote` text NOT NULL,
	`document_id` text NOT NULL,
	`accession_no` text NOT NULL,
	`filer` text NOT NULL,
	`form` text NOT NULL,
	`first_seen_at` text NOT NULL,
	`source_url` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `spv_found_ties_vehicle_idx` ON `spv_found_ties` (`vehicle_key`,`role`);--> statement-breakpoint
CREATE TABLE `spv_found_vehicles` (
	`vehicle_key` text PRIMARY KEY NOT NULL,
	`issuer` text NOT NULL,
	`campus` text NOT NULL,
	`tenant_ticker` text NOT NULL,
	`status` text NOT NULL,
	`cusip6` text,
	`search` text,
	`detail` text,
	`checked_at` text,
	`first_seen_at` text NOT NULL,
	`published_at` text
);
--> statement-breakpoint
CREATE INDEX `spv_found_vehicles_status_idx` ON `spv_found_vehicles` (`status`);