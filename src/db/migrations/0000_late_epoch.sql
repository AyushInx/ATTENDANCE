CREATE TABLE `attendance_records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` text NOT NULL,
	`slot_id` integer,
	`slot_client_id` text,
	`subject_id` integer NOT NULL,
	`subject_client_id` text NOT NULL,
	`date` text NOT NULL,
	`status` text NOT NULL,
	`is_extra` integer DEFAULT false NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`slot_client_id`) REFERENCES `class_slots`(`client_id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`subject_client_id`) REFERENCES `subjects`(`client_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_records_client_id_unique` ON `attendance_records` (`client_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_attendance_active_slot_date` ON `attendance_records` (`subject_client_id`,`slot_client_id`,`date`) WHERE "attendance_records"."deleted_at" IS NULL AND "attendance_records"."slot_client_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `class_slots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` text NOT NULL,
	`subject_id` integer NOT NULL,
	`subject_client_id` text NOT NULL,
	`weekday` integer NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`subject_client_id`) REFERENCES `subjects`(`client_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `class_slots_client_id_unique` ON `class_slots` (`client_id`);--> statement-breakpoint
CREATE TABLE `holidays` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` text NOT NULL,
	`date` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `holidays_client_id_unique` ON `holidays` (`client_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_holidays_active_date` ON `holidays` (`date`) WHERE "holidays"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `subjects` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`color_tint` text NOT NULL,
	`teacher` text DEFAULT '' NOT NULL,
	`room` text DEFAULT '' NOT NULL,
	`target` real DEFAULT 75 NOT NULL,
	`type` text DEFAULT 'lecture' NOT NULL,
	`initial_present` integer DEFAULT 0 NOT NULL,
	`initial_absent` integer DEFAULT 0 NOT NULL,
	`start_date` text,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT '' NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subjects_client_id_unique` ON `subjects` (`client_id`);