-- Data fix: call guidance rows misread before this batch's reader fixes, which the reader never re-reads.
-- Each is a row whose figure the document never gave that line; a row that was right when recorded is untouched.
-- AMD: "$13 billion, plus or minus 300 million" (the band spoken without its "$") and "$5.7 billion-plus, or minus $300 million" stored as the single figure.
UPDATE filed_guidance SET low = 12700000000, high = 13300000000, bound = 'range' WHERE id = '5f1c59ff637ce2ddacf64c349d90573dbd8b9bd54d9de78c56dacbe726e1f86a';
--> statement-breakpoint
UPDATE filed_guidance SET low = 5400000000, high = 6000000000, bound = 'range' WHERE id = '95c5b043d94507fcf538eebd55cbabe3b942c52a2cb62755c0b5cec908a7a2db';
--> statement-breakpoint
-- AMD: "year-over-year growth of approximately 66% and a sequential increase of approximately 27%": the first figure stored as sequential growth.
UPDATE filed_guidance SET unit = 'growth_yoy' WHERE id IN ('6b17dc3942efc934ceff71ca64ea554b68701540ad82041fbc3240e2295d2963', '94a19804076b1691e0c698f71fef6c8d2a0bef27246f8855128932c16b10dc2c', '4b080fa9e1bce14bbb3a2daa8becb652ebae0b2a0b13d3b66d0e2a903d4f8571', '0a3a85fc3a436763a2bc32c55f769ce72838b6683e5d6d8de3570f4fd73aeccf', 'edf19becd1597c2b32f175c7f188f6a8c733f487dc009fc2ac540d3ef072b257');
--> statement-breakpoint
-- NVIDIA: "GAAP and non-GAAP gross margins … 74.9% and 75%, respectively, plus or minus 50 basis points" stored as one range from the GAAP to the non-GAAP figure, or as the figure without its band.
UPDATE filed_guidance SET low = 74.4, high = 75.4, bound = 'range' WHERE id IN ('13db1e90a8e8d4db3fc0d972720853025cb300812dfe4dacd9abc5c60c076c16', '0d96199612cad44dea77569019067dd5073c2658831505f05767d00a000a0c3a');
--> statement-breakpoint
UPDATE filed_guidance SET low = 74.3, high = 75.3, bound = 'range' WHERE id = '3e9adb085648ef8e34f1a37c09afbfd900de8c7e4b5c820578c6050786eedc50';
--> statement-breakpoint
UPDATE filed_guidance SET low = 72.8, high = 73.8, bound = 'range' WHERE id = '924f465af2715fd16c90371c6102516b53e1a966459ae65c3a306d792688b180';
--> statement-breakpoint
UPDATE filed_guidance SET low = 71.3, high = 72.3, bound = 'range' WHERE id = '387c9fb63ef2487dadad1a8589fb8bf9af2afbc38ace19a6ed91e966a79f1a12';
--> statement-breakpoint
UPDATE filed_guidance SET low = 71.5, high = 72.5, bound = 'range' WHERE id = 'b12b4306a9096caed1ca888817a26e2555cbcd7124733b07a085386513aae921';
--> statement-breakpoint
-- Coherent, 2026-11-04 release: the filing's markup cut "between $2.55 billion and | $2.75 billion." in two, and the low end was stored alone.
UPDATE filed_guidance SET low = 2550000000, high = 2750000000, bound = 'range', sentence = 'Revenue for the second quarter of fiscal 2027 is expected to be between $2.55 billion and $2.75 billion.' WHERE id = '1a56eaecb56f887062e09f78a4a1e87cfa581e0cd79657bcdc6b9b81a09e66f8';
--> statement-breakpoint
-- Coherent, 2026-11-04 slides: "first $3B revenue quarter" and "first $4B revenue quarter" are milestones, stored as fiscal 2027 revenue.
DELETE FROM filed_guidance WHERE id IN ('0aa23495b37cf0379c9f96c80a2d855b751a38ffb3353414d0d7c81b2fa86b3a', '7e91cae66d517831f4f23b81aca8d2b4881daa102769e60c6efa2b0255419965');
--> statement-breakpoint
-- "PhotonLink™ – Revenue expected to exceed $100M in the March 2027 quarter": a product line's quarter, stored as the company's fiscal 2027 revenue.
UPDATE filed_guidance SET metric = 'segment_revenue', segment = 'PhotonLink', fiscal_quarter = 3, period_start = '2027-01-01', period_end = '2027-03-31' WHERE id = '2f4eea7e68f068ec4dc3bb87764d5ef2965dc33aff94d03fc7ff066ebffb6099';
--> statement-breakpoint
-- Qualcomm, 2026-11-04: "our data center business … revenues expected to exceed $650 million" stored as total revenue; the same transcript's data center row already holds it.
DELETE FROM filed_guidance WHERE id = '3061d6600ff6f44a9909dad1cc18b4930260a9ccbc33cbe7591698ec8b5a1526';
--> statement-breakpoint
-- Broadcom: "AI semiconductor revenue" stored as total revenue.
UPDATE filed_guidance SET metric = 'ai_revenue', segment = 'AI semiconductor' WHERE id IN ('92e4bd166a0285394091cd48c766fcc58208eacad2607a9d56074e71cadc9e74', 'dd8a1afc93ae4ef9ced25eabd4fc227a0e7db7bbc04104884a2f27cbcb52cf77', '666db66f4547a347ed6732a92fcb27d7eb6368e4a46b933950e1037880e88ca2', '7cbdd80321accbbbb6d5a6c598ae0cdbdb187965e49fa895ee21d1771edcefc2', '15f6151cacc912a272165e4b571021e9753d31b465cd774d54fdd86d3d04a1dc', 'a878cc036301073ee4527b50f816f1ff7d2af7d49ebae57b20333f2e7e03f137');
--> statement-breakpoint
-- Super Micro: four release rows 0080 left holding the range a raise or cut replaced ("from a range of $26 billion to $30 billion to a new range of $23.5 billion to $25 billion").
UPDATE filed_guidance SET low = 23500000000, high = 25000000000 WHERE id = 'fb24a939dd029087adf59867e0cd8fd037efa9ca25d1f9c087d36bde6e02379b';
--> statement-breakpoint
UPDATE filed_guidance SET low = 14700000000, high = 15100000000 WHERE id = 'd1f860acb29c4c8c7ba3571404c48371e035765f1e2091a3c653ad368ba18d42';
--> statement-breakpoint
UPDATE filed_guidance SET low = 6500000000, high = 7500000000 WHERE id = 'd034a23d05b195b6611112d5e8403fea1dc1ba207d5873fd1292dc77635e5840';
--> statement-breakpoint
UPDATE filed_guidance SET low = 4960000000, high = 5040000000 WHERE id = '46fa73b925fd306954f001655b748826584f35fb98c1b1b88691cff2adabc610';
--> statement-breakpoint
-- GE Vernova: "Wind: Organic revenue* down … and $400-$500 million of segment EBITDA losses": the loss stored as revenue.
DELETE FROM filed_guidance WHERE id IN ('c311ca5c42927df215c184a9d47bcb1391443bbc2043127e8f4b802f267a75c3', '021bceeedbf7fe069084aac58c4608b2b06b579856474d07bda5ff81ed416d13', 'e80adab47512b38278f6bde7bee5166d1dcd63621ddd0a4e159c7c1416210ae7', 'e09ea553830898adc7a454333cb3c343ae95c70163ebad6f82b736b6fe18fde0', '9adee5f09c01ba79f900c3364a0aa97c38f99fa53d9db09e9c45b529fc7bd65a', 'd660d3d14339f6ffe4e8f0ed88ed2508610b4670e16c906a6ac41d1a312a3aa6');
--> statement-breakpoint
-- Celestica: "our initial 2027 annual outlook, with revenue of $40.0 billion" (and 2026's, a year earlier) stored as the year being reported.
UPDATE filed_guidance SET fiscal_year = 2027, period_start = '2027-01-01', period_end = '2027-12-31' WHERE id = '4e12099d8a839434ab8f633a5cee25ab12d85b04374d775a1e8c16d6a99545e6';
--> statement-breakpoint
UPDATE filed_guidance SET fiscal_year = 2026, period_start = '2026-01-01', period_end = '2026-12-31' WHERE id = '998f29421189801863b899f88c0c5353af57e4eee33000af57f94b449380590b';
--> statement-breakpoint
-- HPE: "raising revenue growth expectations for the Networking segment" stored as the company's revenue growth.
UPDATE filed_guidance SET metric = 'segment_revenue', segment = 'Networking' WHERE id IN ('c80097f5c4b9f376631b5f6f33b7fd6c520a7c486195bde9df8bc8251d670843', 'ac8e5cad5044ca627f4e43f87577447cf25b077175aafff790cbe4f6026d0575');
--> statement-breakpoint
-- CoreWeave, 2026-02-26: "CapEx deployment to be $6 billion to $7 billion of infrastructure in the quarter" stored as the year's capex.
UPDATE filed_guidance SET fiscal_quarter = 1, period_start = '2026-01-01', period_end = '2026-03-31' WHERE id = '4c7ce33e2a82e749d715f43631b2015bf7ce9d7c72056f7fbd3a86f4a43b751a';
--> statement-breakpoint
-- Figures that are no guide to the line they were stored under: Core Scientific's "~$2.9B Net Proceeds" (capex), Microsoft's "$25 billion from the impact of higher component pricing" (a part of the year's capex), Celestica's "grow revenue by more than $6.5 billion" (a change), AMD's "other than the $100 million that we called out" (a part of the guide), Intel's "vs. $17 billion deployed in 2024" (the year before).
DELETE FROM filed_guidance WHERE id IN ('6f534e87bc4d112ce543694211e4a2a273174906dda6180343587fc070c1074d', 'e284515bce463597d7443ef9fb0f17f9d3fcee4560ddc06c0b4d5bae37ff7068', '525af9506e785605708fa14050853ea443b38a2c93c63ec4586c69c9bb1cf974', 'cb999c6e9220edae918e8ddb088c1891eee4e4e5750def8cdaa12609b841b767', '9aaed9942d668e3be140e9f3476277f3e09f3ee14ff45e723678ab41adeb65ec');
--> statement-breakpoint
-- GE Vernova: "16%-18% organic revenue* growth and 16%-18% segment EBITDA margin": the margin stored as revenue growth.
DELETE FROM filed_guidance WHERE id IN ('e76924c365e490cdb0d8f787292e049f24555f97c4aa5acf51a4e58bc4df8dad', 'b68522dc08dd6a78462a32c279b4e52a986bc31e4eb4f7de2cc401e4b4e2449e', '4c519aa590653506cb9809af8d8d04823f693a52d2ec2edacb7c9d2283d9b42d', 'ee82a0e7fe89ab57c85bc9c7097f342e7ccd909afe824bf74107fed94da120b9', 'b5cdc506682d7c0572cbb91ee24442eb9ed57f6e0e05c4e0d1adbe6942ced84a', '99679fafb06185d39fdfcdfdbdf75ddf2df3bbdea3329aea38133d55640ca61b', 'e78af6b3af6675480b790c0ba44716e5e1747ccb550aff0bd999c854c3657533');
--> statement-breakpoint
-- Rescore every row changed or removed above; the next resolve run writes them again.
DELETE FROM guidance_resolutions WHERE guidance_id IN ('5f1c59ff637ce2ddacf64c349d90573dbd8b9bd54d9de78c56dacbe726e1f86a', '95c5b043d94507fcf538eebd55cbabe3b942c52a2cb62755c0b5cec908a7a2db', '6b17dc3942efc934ceff71ca64ea554b68701540ad82041fbc3240e2295d2963', '94a19804076b1691e0c698f71fef6c8d2a0bef27246f8855128932c16b10dc2c', '4b080fa9e1bce14bbb3a2daa8becb652ebae0b2a0b13d3b66d0e2a903d4f8571', '0a3a85fc3a436763a2bc32c55f769ce72838b6683e5d6d8de3570f4fd73aeccf', 'edf19becd1597c2b32f175c7f188f6a8c733f487dc009fc2ac540d3ef072b257', '13db1e90a8e8d4db3fc0d972720853025cb300812dfe4dacd9abc5c60c076c16', '0d96199612cad44dea77569019067dd5073c2658831505f05767d00a000a0c3a', '3e9adb085648ef8e34f1a37c09afbfd900de8c7e4b5c820578c6050786eedc50', '924f465af2715fd16c90371c6102516b53e1a966459ae65c3a306d792688b180', '387c9fb63ef2487dadad1a8589fb8bf9af2afbc38ace19a6ed91e966a79f1a12', 'b12b4306a9096caed1ca888817a26e2555cbcd7124733b07a085386513aae921', '1a56eaecb56f887062e09f78a4a1e87cfa581e0cd79657bcdc6b9b81a09e66f8', '0aa23495b37cf0379c9f96c80a2d855b751a38ffb3353414d0d7c81b2fa86b3a', '7e91cae66d517831f4f23b81aca8d2b4881daa102769e60c6efa2b0255419965', '2f4eea7e68f068ec4dc3bb87764d5ef2965dc33aff94d03fc7ff066ebffb6099', '3061d6600ff6f44a9909dad1cc18b4930260a9ccbc33cbe7591698ec8b5a1526', '92e4bd166a0285394091cd48c766fcc58208eacad2607a9d56074e71cadc9e74', 'dd8a1afc93ae4ef9ced25eabd4fc227a0e7db7bbc04104884a2f27cbcb52cf77', '666db66f4547a347ed6732a92fcb27d7eb6368e4a46b933950e1037880e88ca2', '7cbdd80321accbbbb6d5a6c598ae0cdbdb187965e49fa895ee21d1771edcefc2', '15f6151cacc912a272165e4b571021e9753d31b465cd774d54fdd86d3d04a1dc', 'a878cc036301073ee4527b50f816f1ff7d2af7d49ebae57b20333f2e7e03f137', 'fb24a939dd029087adf59867e0cd8fd037efa9ca25d1f9c087d36bde6e02379b', 'd1f860acb29c4c8c7ba3571404c48371e035765f1e2091a3c653ad368ba18d42', 'd034a23d05b195b6611112d5e8403fea1dc1ba207d5873fd1292dc77635e5840', '46fa73b925fd306954f001655b748826584f35fb98c1b1b88691cff2adabc610', 'c311ca5c42927df215c184a9d47bcb1391443bbc2043127e8f4b802f267a75c3', '021bceeedbf7fe069084aac58c4608b2b06b579856474d07bda5ff81ed416d13', 'e80adab47512b38278f6bde7bee5166d1dcd63621ddd0a4e159c7c1416210ae7', 'e09ea553830898adc7a454333cb3c343ae95c70163ebad6f82b736b6fe18fde0', '9adee5f09c01ba79f900c3364a0aa97c38f99fa53d9db09e9c45b529fc7bd65a', 'd660d3d14339f6ffe4e8f0ed88ed2508610b4670e16c906a6ac41d1a312a3aa6', '4e12099d8a839434ab8f633a5cee25ab12d85b04374d775a1e8c16d6a99545e6', '998f29421189801863b899f88c0c5353af57e4eee33000af57f94b449380590b', 'c80097f5c4b9f376631b5f6f33b7fd6c520a7c486195bde9df8bc8251d670843', 'ac8e5cad5044ca627f4e43f87577447cf25b077175aafff790cbe4f6026d0575', '4c7ce33e2a82e749d715f43631b2015bf7ce9d7c72056f7fbd3a86f4a43b751a', '6f534e87bc4d112ce543694211e4a2a273174906dda6180343587fc070c1074d', 'e284515bce463597d7443ef9fb0f17f9d3fcee4560ddc06c0b4d5bae37ff7068', '525af9506e785605708fa14050853ea443b38a2c93c63ec4586c69c9bb1cf974', 'cb999c6e9220edae918e8ddb088c1891eee4e4e5750def8cdaa12609b841b767', 'e76924c365e490cdb0d8f787292e049f24555f97c4aa5acf51a4e58bc4df8dad', 'b68522dc08dd6a78462a32c279b4e52a986bc31e4eb4f7de2cc401e4b4e2449e', '4c519aa590653506cb9809af8d8d04823f693a52d2ec2edacb7c9d2283d9b42d', 'ee82a0e7fe89ab57c85bc9c7097f342e7ccd909afe824bf74107fed94da120b9', 'b5cdc506682d7c0572cbb91ee24442eb9ed57f6e0e05c4e0d1adbe6942ced84a', '99679fafb06185d39fdfcdfdbdf75ddf2df3bbdea3329aea38133d55640ca61b', 'e78af6b3af6675480b790c0ba44716e5e1747ccb550aff0bd999c854c3657533', '9aaed9942d668e3be140e9f3476277f3e09f3ee14ff45e723678ab41adeb65ec');
