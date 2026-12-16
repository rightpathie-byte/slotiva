DROP INDEX `bookings_tenant_client_start_idx`;--> statement-breakpoint
CREATE INDEX `bookings_client_start_idx` ON `bookings` (`client_id`,`start_at`);--> statement-breakpoint
ALTER TABLE `daily_stats` ADD `sandboxes` integer DEFAULT 0 NOT NULL;