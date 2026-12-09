CREATE INDEX `reported_figures_withdrawn_idx` ON `reported_figures` (`withdrawn_at`);--> statement-breakpoint
CREATE INDEX `reported_reviews_key_idx` ON `reported_reviews` (`title_key`,`judged_at`);--> statement-breakpoint
CREATE INDEX `credit_documents_fetched_idx` ON `credit_documents` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `debt_offerings_fetched_idx` ON `debt_offerings` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `debt_tranches_fetched_idx` ON `debt_tranches` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `obligation_filings_fetched_idx` ON `obligation_filings` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `off_balance_obligations_fetched_idx` ON `off_balance_obligations` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `capital_raises_fetched_idx` ON `capital_raises` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `raise_filings_fetched_idx` ON `raise_filings` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `cash_flow_filings_fetched_idx` ON `cash_flow_filings` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `form_d_filings_fetched_idx` ON `form_d_filings` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `spv_holdings_fetched_idx` ON `spv_holdings` (`fetched_at`);--> statement-breakpoint
CREATE INDEX `spv_reports_fetched_idx` ON `spv_reports` (`fetched_at`);--> statement-breakpoint
-- Everything below is written by hand: drizzle-kit does not manage triggers.
-- The credit tables join row_counts (migration 0060) under the key '', so a cache
-- stamp reads their size from one counter row. Each trigger is created before its
-- backfill, and the backfill overwrites, so a row written between the two is counted once.
CREATE TRIGGER `credit_documents_count_insert` AFTER INSERT ON `credit_documents`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('credit_documents', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `credit_documents_count_delete` AFTER DELETE ON `credit_documents`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'credit_documents' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'credit_documents', '', count(*) FROM `credit_documents` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `debt_offerings_count_insert` AFTER INSERT ON `debt_offerings`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('debt_offerings', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `debt_offerings_count_delete` AFTER DELETE ON `debt_offerings`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'debt_offerings' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'debt_offerings', '', count(*) FROM `debt_offerings` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `debt_tranches_count_insert` AFTER INSERT ON `debt_tranches`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('debt_tranches', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `debt_tranches_count_delete` AFTER DELETE ON `debt_tranches`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'debt_tranches' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'debt_tranches', '', count(*) FROM `debt_tranches` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `obligation_filings_count_insert` AFTER INSERT ON `obligation_filings`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('obligation_filings', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `obligation_filings_count_delete` AFTER DELETE ON `obligation_filings`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'obligation_filings' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'obligation_filings', '', count(*) FROM `obligation_filings` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `off_balance_obligations_count_insert` AFTER INSERT ON `off_balance_obligations`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('off_balance_obligations', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `off_balance_obligations_count_delete` AFTER DELETE ON `off_balance_obligations`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'off_balance_obligations' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'off_balance_obligations', '', count(*) FROM `off_balance_obligations` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `capital_raises_count_insert` AFTER INSERT ON `capital_raises`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('capital_raises', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `capital_raises_count_delete` AFTER DELETE ON `capital_raises`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'capital_raises' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'capital_raises', '', count(*) FROM `capital_raises` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `raise_filings_count_insert` AFTER INSERT ON `raise_filings`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('raise_filings', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `raise_filings_count_delete` AFTER DELETE ON `raise_filings`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'raise_filings' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'raise_filings', '', count(*) FROM `raise_filings` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `cash_flow_filings_count_insert` AFTER INSERT ON `cash_flow_filings`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('cash_flow_filings', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `cash_flow_filings_count_delete` AFTER DELETE ON `cash_flow_filings`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'cash_flow_filings' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'cash_flow_filings', '', count(*) FROM `cash_flow_filings` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `form_d_filings_count_insert` AFTER INSERT ON `form_d_filings`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('form_d_filings', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `form_d_filings_count_delete` AFTER DELETE ON `form_d_filings`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'form_d_filings' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'form_d_filings', '', count(*) FROM `form_d_filings` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `spv_holdings_count_insert` AFTER INSERT ON `spv_holdings`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('spv_holdings', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `spv_holdings_count_delete` AFTER DELETE ON `spv_holdings`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'spv_holdings' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'spv_holdings', '', count(*) FROM `spv_holdings` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
--> statement-breakpoint
CREATE TRIGGER `spv_reports_count_insert` AFTER INSERT ON `spv_reports`
BEGIN
  INSERT INTO `row_counts` (`table_name`, `key`, `n`) VALUES ('spv_reports', '', 1)
  ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = `n` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `spv_reports_count_delete` AFTER DELETE ON `spv_reports`
BEGIN
  UPDATE `row_counts` SET `n` = `n` - 1 WHERE `table_name` = 'spv_reports' AND `key` = '';
END;
--> statement-breakpoint
INSERT INTO `row_counts` (`table_name`, `key`, `n`)
SELECT 'spv_reports', '', count(*) FROM `spv_reports` WHERE true
ON CONFLICT (`table_name`, `key`) DO UPDATE SET `n` = excluded.`n`;
