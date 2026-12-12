CREATE TABLE `sync_outbox` (
	`op_id` text PRIMARY KEY NOT NULL,
	`entity` text NOT NULL,
	`client_id` text NOT NULL,
	`op` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sync_outbox_client_id_unique` ON `sync_outbox` (`client_id`);