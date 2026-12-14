CREATE TABLE `booking_items` (
	`booking_id` text NOT NULL,
	`position` integer NOT NULL,
	`service_id` text NOT NULL,
	`name_uk` text NOT NULL,
	`name_en` text NOT NULL,
	`price_minor` integer NOT NULL,
	`duration_min` integer NOT NULL,
	PRIMARY KEY(`booking_id`, `position`),
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`location_id` text NOT NULL,
	`client_id` text NOT NULL,
	`master_id` text NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`status` text NOT NULL,
	`source` text NOT NULL,
	`total_minor` integer NOT NULL,
	`prepay_minor` integer NOT NULL,
	`payment_mode` text NOT NULL,
	`cancel_deadline_at` integer NOT NULL,
	`hold_until` integer,
	`client_confirmed_at` integer,
	`late_cancel` integer NOT NULL,
	`cancel_reason` text,
	`idempotency_key` text NOT NULL,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_tenant_idem_uq` ON `bookings` (`tenant_id`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `bookings_tenant_master_start_idx` ON `bookings` (`tenant_id`,`master_id`,`start_at`);--> statement-breakpoint
CREATE INDEX `bookings_tenant_client_start_idx` ON `bookings` (`tenant_id`,`client_id`,`start_at`);--> statement-breakpoint
CREATE INDEX `bookings_status_hold_idx` ON `bookings` (`status`,`hold_until`);--> statement-breakpoint
CREATE TABLE `bot_state` (
	`tg_id` integer PRIMARY KEY NOT NULL,
	`awaiting` text NOT NULL,
	`ref_id` text,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `breaks` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`master_id` text NOT NULL,
	`weekday` integer NOT NULL,
	`start_min` integer NOT NULL,
	`end_min` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `clients` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`tg_id` integer,
	`name` text NOT NULL,
	`phone` text,
	`no_show_count` integer NOT NULL,
	`late_cancel_count` integer NOT NULL,
	`blocked` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clients_tenant_tg_uq` ON `clients` (`tenant_id`,`tg_id`);--> statement-breakpoint
CREATE INDEX `clients_tenant_phone_idx` ON `clients` (`tenant_id`,`phone`);--> statement-breakpoint
CREATE TABLE `demo_overrides` (
	`tenant_id` text NOT NULL,
	`synthetic_id` text NOT NULL,
	`status` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`tenant_id`, `synthetic_id`),
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `invites` (
	`token` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`role` text NOT NULL,
	`master_id` text,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `locations` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`lat` real,
	`lng` real,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `master_services` (
	`master_id` text NOT NULL,
	`service_id` text NOT NULL,
	PRIMARY KEY(`master_id`, `service_id`)
);
--> statement-breakpoint
CREATE INDEX `master_services_service_idx` ON `master_services` (`service_id`);--> statement-breakpoint
CREATE TABLE `masters` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`location_id` text NOT NULL,
	`name` text NOT NULL,
	`title_uk` text NOT NULL,
	`title_en` text NOT NULL,
	`photo` text,
	`sort` integer NOT NULL,
	`visible` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `masters_tenant_visible_sort_idx` ON `masters` (`tenant_id`,`visible`,`sort`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`tenant_id` text NOT NULL,
	`tg_id` integer NOT NULL,
	`role` text NOT NULL,
	`master_id` text,
	PRIMARY KEY(`tenant_id`, `tg_id`, `role`),
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tg_id`) REFERENCES `users`(`tg_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `payment_events` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`event_key` text NOT NULL,
	`received_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_events_event_key_unique` ON `payment_events` (`event_key`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`booking_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_invoice_id` text,
	`kind` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`status` text NOT NULL,
	`provider_modified_at` integer,
	`refunded_minor` integer NOT NULL,
	`refund_status` text,
	`refund_ext_ref` text,
	`page_url` text,
	`last_checked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_provider_invoice_id_unique` ON `payments` (`provider_invoice_id`);--> statement-breakpoint
CREATE INDEX `payments_status_created_idx` ON `payments` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`booking_id` text NOT NULL,
	`master_id` text NOT NULL,
	`client_id` text NOT NULL,
	`rating` integer NOT NULL,
	`comment` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reviews_booking_id_unique` ON `reviews` (`booking_id`);--> statement-breakpoint
CREATE INDEX `reviews_master_idx` ON `reviews` (`master_id`);--> statement-breakpoint
CREATE TABLE `scheduled_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`run_at` integer NOT NULL,
	`status` text NOT NULL,
	`attempts` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `scheduled_jobs_kind_ref_uq` ON `scheduled_jobs` (`kind`,`ref_id`);--> statement-breakpoint
CREATE INDEX `scheduled_jobs_status_run_idx` ON `scheduled_jobs` (`status`,`run_at`);--> statement-breakpoint
CREATE TABLE `service_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`name_uk` text NOT NULL,
	`name_en` text NOT NULL,
	`icon` text NOT NULL,
	`sort` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `services` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`category_id` text NOT NULL,
	`name_uk` text NOT NULL,
	`name_en` text NOT NULL,
	`price_minor` integer NOT NULL,
	`duration_min` integer NOT NULL,
	`payment_mode` text NOT NULL,
	`icon` text NOT NULL,
	`visible` integer NOT NULL,
	`sort` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `services_tenant_visible_sort_idx` ON `services` (`tenant_id`,`visible`,`sort`);--> statement-breakpoint
CREATE TABLE `tenants` (
	`id` text PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`owner_tg_id` integer,
	`preset` text NOT NULL,
	`theme` text NOT NULL,
	`name` text NOT NULL,
	`tagline_uk` text NOT NULL,
	`tagline_en` text NOT NULL,
	`description_uk` text NOT NULL,
	`description_en` text NOT NULL,
	`address` text,
	`lat` real,
	`lng` real,
	`phone` text,
	`instagram` text,
	`timezone` text NOT NULL,
	`default_lang` text NOT NULL,
	`settings` text NOT NULL,
	`catalog_materialized` integer NOT NULL,
	`seed` integer NOT NULL,
	`demo_day` text,
	`sheets_id` text,
	`last_active_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tenants_demo_owner_uq` ON `tenants` (`owner_tg_id`) WHERE mode = 'demo';--> statement-breakpoint
CREATE INDEX `tenants_mode_active_idx` ON `tenants` (`mode`,`last_active_at`);--> statement-breakpoint
CREATE TABLE `time_off` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`master_id` text NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`kind` text NOT NULL,
	`note` text,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `time_off_master_start_idx` ON `time_off` (`master_id`,`start_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`tg_id` integer PRIMARY KEY NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text,
	`username` text,
	`lang` text NOT NULL,
	`phone` text,
	`bot_blocked` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `working_hours` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`master_id` text NOT NULL,
	`weekday` integer NOT NULL,
	`start_min` integer NOT NULL,
	`end_min` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `working_hours_master_weekday_idx` ON `working_hours` (`master_id`,`weekday`);