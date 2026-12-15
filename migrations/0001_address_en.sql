ALTER TABLE `tenants` ADD `address_en` text;--> statement-breakpoint
-- Existing demo salons still with a preset address get its English version.
UPDATE `tenants` SET `address_en` = CASE `address`
  WHEN 'вул. Саксаганського, 41, Київ' THEN '41 Saksahanskoho St, Kyiv'
  WHEN 'вул. Ярославів Вал, 22, Київ' THEN '22 Yaroslaviv Val St, Kyiv'
  WHEN 'вул. Кирилівська, 104, Київ' THEN '104 Kyrylivska St, Kyiv'
  WHEN 'вул. Антоновича, 68, Київ' THEN '68 Antonovycha St, Kyiv'
END WHERE `address` IS NOT NULL;
