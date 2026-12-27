CREATE TABLE `habit_archive_periods` (
	`habit_id` text NOT NULL,
	`archived_from` text NOT NULL,
	`archived_until` text NOT NULL,
	PRIMARY KEY(`habit_id`, `archived_from`),
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_archive_period" CHECK("habit_archive_periods"."archived_until" > "habit_archive_periods"."archived_from")
);
