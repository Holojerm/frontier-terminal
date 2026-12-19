-- Claim 2 of the Anthropic thesis reads Anthropic's own OpenRouter tokens from 2026-12-19, in place
-- of its share of the tracked labs' tokens (docs/theses/anthropic.md › Revisions). The next survey
-- tick rebuilds the readings its rule reads, from the rankings rows, as token counts. Readings older
-- than that window are never rewritten and would stay as 0..1 shares beside them, so every stored
-- reading of the claim goes. Each new reading's detail carries every lab's tokens, so the share can
-- still be worked out, and the status log keeps the break of 2026-12-18.
DELETE FROM `claim_readings` WHERE `claim_id` = 'anthropic-demand-growth';
