-- Read every 8-K and 6-K the raises reader has read once more, with the reader that no
-- longer counts an accordion, a recital of an older facility or notes, or a quarter's
-- statements as a raise, and that tells a private sale agreed from one closed
-- (layers/credit/server/parse/raises.ts). A re-read updates the filing's own rows in place
-- (first_seen_at and series_key kept) and removes the ones it no longer states, such as
-- Nebius's three quarterly 6-Ks restating its 2025 convertibles; no row of another filing is
-- touched. Prospectus supplements read the same as before and stay read. The deal keys of
-- stored rows are set by the reader's first run after deploy (rekeyRaises).
UPDATE `raise_filings` SET `status` = 'pending'
WHERE `status` = 'read' AND `form` IN ('8-K', '6-K');
