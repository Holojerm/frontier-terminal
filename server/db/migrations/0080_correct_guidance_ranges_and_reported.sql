-- Data fix: guidance and press rows stored before this batch's parser fixes, which the readers never re-read.
-- Super Micro raised or cut a range in the same release ("to a new range of $X to $Y"); the stored row kept the range it replaced.
UPDATE filed_guidance SET low = 23500000000, high = 25000000000, bound = 'range' WHERE id = 'a07367c940fa5f74f72d64e3eb69ac3325b308135b1bd6f13dfdd2960e43ff61';
--> statement-breakpoint
UPDATE filed_guidance SET low = 21800000000, high = 22600000000, bound = 'range' WHERE id = 'efb8d18a898e87eaead7614001c70c888f46e232d972567f7f4ca48cf6c32973';
--> statement-breakpoint
UPDATE filed_guidance SET low = 14700000000, high = 15100000000, bound = 'range' WHERE id = 'd9ca73eb4b21b3d02566aba24dcce0d4cbc73c18b8ce5d1cd639ae1c19f2e609';
--> statement-breakpoint
UPDATE filed_guidance SET low = 14300000000, high = 14700000000, bound = 'range' WHERE id IN ('f37361e2a7f0b4591b7407c72ca3a1edfe815263a4f20bf9b5d0c93ef95a26e9', '0b81778d51ac510f78f026bacb8ee0a011c28fbf0b1f688b2ff2e60ee95cd42c');
--> statement-breakpoint
UPDATE filed_guidance SET low = 10000000000, high = 11000000000, bound = 'range' WHERE id = '8d2a2793f2539a0b8e8e2977517ddedd7a45d3e02eb7eac7e9e69e4b251abed2';
--> statement-breakpoint
UPDATE filed_guidance SET low = 6600000000, high = 6800000000, bound = 'range' WHERE id = '6aa8343026af5e43ecb14216990c22deda31eb1479fc917cca01d312a3f6b3ca';
--> statement-breakpoint
UPDATE filed_guidance SET low = 6500000000, high = 7500000000, bound = 'range' WHERE id = 'b8d1bc393b5caca87d58d1d2d12c34b78a5027989580feb987eca78b87acabbd';
--> statement-breakpoint
UPDATE filed_guidance SET low = 4960000000, high = 5040000000, bound = 'range' WHERE id = 'e98c536ab108fd35ecd613207da945f7b1a5844b55d7d9716af1b0289f03a445';
--> statement-breakpoint
-- "at least $X" is a floor, not a range ending at X.
UPDATE filed_guidance SET bound = 'at_least' WHERE id = 'f891f0dc4ab595ee12f75172142f750b03a077f65448c5d9adae085dad050243';
--> statement-breakpoint
-- Nebius: a slide's 2027 capex cell repeated beside the sentence that states the range.
DELETE FROM filed_guidance WHERE id = '56b0fcc864cea24a40d50d95abdbce9001c7c7c32acd419c03c1a7d4fcee14e6';
--> statement-breakpoint
-- Rescore every row changed or removed above; the next resolve run writes them again.
DELETE FROM guidance_resolutions WHERE guidance_id IN ('a07367c940fa5f74f72d64e3eb69ac3325b308135b1bd6f13dfdd2960e43ff61', 'efb8d18a898e87eaead7614001c70c888f46e232d972567f7f4ca48cf6c32973', 'd9ca73eb4b21b3d02566aba24dcce0d4cbc73c18b8ce5d1cd639ae1c19f2e609', 'f37361e2a7f0b4591b7407c72ca3a1edfe815263a4f20bf9b5d0c93ef95a26e9', '0b81778d51ac510f78f026bacb8ee0a011c28fbf0b1f688b2ff2e60ee95cd42c', '8d2a2793f2539a0b8e8e2977517ddedd7a45d3e02eb7eac7e9e69e4b251abed2', '6aa8343026af5e43ecb14216990c22deda31eb1479fc917cca01d312a3f6b3ca', 'b8d1bc393b5caca87d58d1d2d12c34b78a5027989580feb987eca78b87acabbd', 'e98c536ab108fd35ecd613207da945f7b1a5844b55d7d9716af1b0289f03a445', 'f891f0dc4ab595ee12f75172142f750b03a077f65448c5d9adae085dad050243', '56b0fcc864cea24a40d50d95abdbce9001c7c7c32acd419c03c1a7d4fcee14e6');
--> statement-breakpoint
-- Anthropic valuation: "$14B" (a Pathstone figure, not Anthropic's) and "$90 billion IPO" (an offering size) read as valuations.
UPDATE reported_figures SET withdrawn_at = '2026-12-09T00:00:00.000Z' WHERE id IN ('c8f6dd6f479ed7fabaa176adc10f16774148d86506db60af7c2258a44e70b2b4', '5be7a73da997203e3d876d0c4ede84e687520c21012b57424fca8b205d9707d2') AND withdrawn_at IS NULL;
