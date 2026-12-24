CREATE TABLE `device_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `folders` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "ck_folders_name" CHECK(length("folders"."name") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_folders_name` ON `folders` ("name" COLLATE NOCASE);--> statement-breakpoint
CREATE TABLE `habit_checkins` (
	`habit_id` text NOT NULL,
	`local_date` text NOT NULL,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`habit_id`, `local_date`),
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_checkins_date` ON `habit_checkins` (`local_date`);--> statement-breakpoint
CREATE TABLE `habit_schedule_versions` (
	`habit_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`weekdays` integer NOT NULL,
	PRIMARY KEY(`habit_id`, `effective_from`),
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_schedule_weekdays" CHECK("habit_schedule_versions"."weekdays" BETWEEN 1 AND 127)
);
--> statement-breakpoint
CREATE TABLE `habits` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`start_date` text NOT NULL,
	`archived_on` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "ck_habits_name" CHECK(length("habits"."name") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE `note_tags` (
	`note_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`note_id`, `tag_id`),
	FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_note_tags_tag` ON `note_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY NOT NULL,
	`folder_id` text,
	`title` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`is_pinned` integer DEFAULT false NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "ck_notes_title" CHECK(length("notes"."title") <= 200),
	CONSTRAINT "ck_notes_pinned" CHECK("notes"."is_pinned" IN (0, 1))
);
--> statement-breakpoint
CREATE INDEX `idx_notes_list` ON `notes` (`archived_at`,"is_pinned" DESC,"updated_at" DESC);--> statement-breakpoint
CREATE INDEX `idx_notes_folder` ON `notes` (`folder_id`,`archived_at`,"updated_at" DESC);--> statement-breakpoint
CREATE TABLE `planner_completions` (
	`item_id` text NOT NULL,
	`local_date` text NOT NULL,
	`completed_at` integer NOT NULL,
	PRIMARY KEY(`item_id`, `local_date`),
	FOREIGN KEY (`item_id`) REFERENCES `planner_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_pcomp_date` ON `planner_completions` (`local_date`);--> statement-breakpoint
CREATE TABLE `planner_exceptions` (
	`item_id` text NOT NULL,
	`local_date` text NOT NULL,
	PRIMARY KEY(`item_id`, `local_date`),
	FOREIGN KEY (`item_id`) REFERENCES `planner_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `planner_items` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`details` text,
	`start_minute` integer,
	`duration_minutes` integer,
	`recurrence` text NOT NULL,
	`one_off_date` text,
	`weekdays` integer,
	`interval_weeks` integer,
	`anchor_date` text,
	`end_date` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "ck_planner_kind" CHECK("planner_items"."kind" IN ('activity', 'task')),
	CONSTRAINT "ck_planner_title" CHECK(length("planner_items"."title") BETWEEN 1 AND 200),
	CONSTRAINT "ck_planner_start" CHECK("planner_items"."start_minute" IS NULL OR "planner_items"."start_minute" BETWEEN 0 AND 1439),
	CONSTRAINT "ck_planner_duration" CHECK("planner_items"."duration_minutes" IS NULL OR "planner_items"."duration_minutes" BETWEEN 1 AND 1440),
	CONSTRAINT "ck_planner_weekdays" CHECK("planner_items"."weekdays" IS NULL OR "planner_items"."weekdays" BETWEEN 1 AND 127),
	CONSTRAINT "ck_planner_interval" CHECK("planner_items"."interval_weeks" IS NULL OR "planner_items"."interval_weeks" BETWEEN 1 AND 4),
	CONSTRAINT "ck_planner_recurrence" CHECK(("planner_items"."recurrence" = 'none' AND "planner_items"."one_off_date" IS NOT NULL AND "planner_items"."weekdays" IS NULL AND "planner_items"."interval_weeks" IS NULL AND "planner_items"."anchor_date" IS NULL AND "planner_items"."end_date" IS NULL) OR ("planner_items"."recurrence" = 'weekly' AND "planner_items"."one_off_date" IS NULL AND "planner_items"."weekdays" IS NOT NULL AND "planner_items"."interval_weeks" IS NOT NULL AND "planner_items"."anchor_date" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_planner_one_off` ON `planner_items` (`one_off_date`);--> statement-breakpoint
CREATE INDEX `idx_planner_recurring` ON `planner_items` (`recurrence`,`anchor_date`,`end_date`);--> statement-breakpoint
CREATE TABLE `preferences` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "ck_tags_name" CHECK(length("tags"."name") BETWEEN 1 AND 40)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tags_name` ON `tags` ("name" COLLATE NOCASE);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`details` text,
	`priority` integer DEFAULT 1 NOT NULL,
	`due_date` text,
	`completed_at` integer,
	`completed_date` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "ck_tasks_title" CHECK(length("tasks"."title") BETWEEN 1 AND 200),
	CONSTRAINT "ck_tasks_priority" CHECK("tasks"."priority" IN (0, 1, 2)),
	CONSTRAINT "ck_tasks_completed" CHECK(("tasks"."completed_at" IS NULL) = ("tasks"."completed_date" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_tasks_due` ON `tasks` (`due_date`);--> statement-breakpoint
CREATE INDEX `idx_tasks_completed_date` ON `tasks` (`completed_date`);--> statement-breakpoint
CREATE INDEX `idx_tasks_open` ON `tasks` (`completed_at`,`due_date`);