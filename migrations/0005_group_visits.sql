ALTER TABLE `bookings` ADD `group_id` text;--> statement-breakpoint
CREATE INDEX `bookings_group_idx` ON `bookings` (`group_id`) WHERE group_id is not null;--> statement-breakpoint
ALTER TABLE `payments` ADD `refund_due_minor` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `refund_minor` integer;--> statement-breakpoint
-- Refunds asked for before this migration were always for the whole payment.
UPDATE `payments` SET `refund_due_minor` = `amount_minor`, `refund_minor` = `amount_minor` WHERE `refund_status` is not null;
