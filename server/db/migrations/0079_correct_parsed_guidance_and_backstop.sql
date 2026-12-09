-- Data fix: rows stored before the call reader's parser fixes, which it never re-reads.
-- Cerebras' 2026-11-12 release lists record results, not outlook: drop them.
DELETE FROM guidance_resolutions WHERE guidance_id IN ('06c6ea2e47aa8cfb209cdd072de48f843dfb2f5ea2f271623332b0187c2e9fb2', '82a698c07f0a153d4c9553f7afcf99f963af3b851970318e729fb519acb71e98', '735be21000ef1ae987ebaedb2c3dcf43ea60ecfb39032f29a647974b35d8917e');
--> statement-breakpoint
DELETE FROM filed_guidance WHERE id IN ('06c6ea2e47aa8cfb209cdd072de48f843dfb2f5ea2f271623332b0187c2e9fb2', '82a698c07f0a153d4c9553f7afcf99f963af3b851970318e729fb519acb71e98', '735be21000ef1ae987ebaedb2c3dcf43ea60ecfb39032f29a647974b35d8917e');
--> statement-breakpoint
-- Super Micro's "full fiscal year" outlook was read as Q2 FY2027; its fiscal year ends in June.
UPDATE filed_guidance SET fiscal_quarter = NULL, period_start = '2026-07-01', period_end = '2027-06-30' WHERE id = 'f8b27204eca5aea299c50abb352d35ab4e9502db6b28bb5ccc3767c57e37b5e6';
--> statement-breakpoint
DELETE FROM guidance_resolutions WHERE guidance_id = 'f8b27204eca5aea299c50abb352d35ab4e9502db6b28bb5ccc3767c57e37b5e6';
--> statement-breakpoint
-- List bullets kept at the start of a quote or a segment name.
UPDATE filed_guidance SET sentence = ltrim(sentence, '•▪●·◦‣∙ ') WHERE substr(sentence, 1, 1) IN ('•', '▪', '●', '·', '◦', '‣', '∙');
--> statement-breakpoint
UPDATE filed_guidance SET sentence = substr(sentence, 2) WHERE sentence GLOB 'o[A-Z]*';
--> statement-breakpoint
UPDATE filed_guidance SET segment = ltrim(segment, '•▪●·◦‣∙ ') WHERE substr(segment, 1, 1) IN ('•', '▪', '●', '·', '◦', '‣', '∙');
--> statement-breakpoint
UPDATE filed_guidance SET segment = substr(segment, 2) WHERE segment GLOB 'o[A-Z]*';
--> statement-breakpoint
-- Hut 8's lease is backstopped by Google; Hut 8 guarantees nothing to Google.
-- The id is the passage key (suppliers/store.ts › passageId) over the new relation.
UPDATE supplier_passages SET id = '65085542dc794f8c0d2a6b6b649e9cb7453e3260c3cb57a65bbece7d0c751ff3' WHERE ticker = 'HUT' AND relation = 'guarantee' AND counterparty = 'Google' AND source_url = 'https://www.sec.gov/Archives/edgar/data/1964789/000110465926090025/hut-20260630x10q.htm' AND quote LIKE '%backstop provided by Google%';
--> statement-breakpoint
UPDATE supplier_passages SET relation = 'backstopped' WHERE ticker = 'HUT' AND relation = 'guarantee' AND quote LIKE '%backstop provided by Google%';
