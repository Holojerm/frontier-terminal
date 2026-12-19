-- Data fix (#996): two segment guides from HPE's 2026-11-23 transcript, stored as the company's FY2027 revenue
-- growth beside its own 27% to 35%. The reader that misread them is fixed (layers/companies/server/calls/extract.ts),
-- and it never re-reads a call document, so the stored rows are corrected here. Each update is guarded by the row's
-- stored line and figures, so a row that is no longer as misread is left alone.
-- "We expect networking revenue to grow 11% to 13%": the networking line, not total revenue.
UPDATE filed_guidance SET metric = 'segment_revenue', segment = 'networking' WHERE id = 'a92c19fe6f9fadd43e1954ad9271655298e48dc8745b8948f3f06e040fa62a4a' AND ticker = 'HPE' AND metric = 'revenue' AND segment IS NULL AND low = 11 AND high = 13;
--> statement-breakpoint
-- "In Cloud and AI, we expect revenue to grow 68% to 78%": the Cloud and AI line, not total revenue.
UPDATE filed_guidance SET metric = 'ai_revenue', segment = 'Cloud and AI' WHERE id = '3b862f60983ba2401522c2ffc5ffeb8356985996d3a48b64b356f4c57139e081' AND ticker = 'HPE' AND metric = 'revenue' AND segment IS NULL AND low = 68 AND high = 78;
