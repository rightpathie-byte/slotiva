CREATE TABLE `daily_stats` (
	`day` text PRIMARY KEY NOT NULL,
	`errors` integer NOT NULL,
	`reported_at` integer
);
--> statement-breakpoint
CREATE INDEX `bookings_confirmed_end_idx` ON `bookings` (`end_at`) WHERE status = 'confirmed';