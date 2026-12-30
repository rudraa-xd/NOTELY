CREATE TABLE `note_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`note_id` text NOT NULL,
	`kind` text NOT NULL,
	`mime_type` text NOT NULL,
	`file_name` text NOT NULL,
	`byte_size` integer NOT NULL,
	`sha256` text NOT NULL,
	`stream_header_b64` text NOT NULL,
	`width` integer,
	`height` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_att_kind" CHECK("note_attachments"."kind" IN ('image', 'pdf')),
	CONSTRAINT "ck_att_mime" CHECK("note_attachments"."mime_type" IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
	CONSTRAINT "ck_att_kind_mime" CHECK(("note_attachments"."kind" = 'image' AND "note_attachments"."mime_type" IN ('image/jpeg', 'image/png', 'image/webp')) OR ("note_attachments"."kind" = 'pdf' AND "note_attachments"."mime_type" = 'application/pdf')),
	CONSTRAINT "ck_att_name" CHECK(length("note_attachments"."file_name") BETWEEN 1 AND 255),
	CONSTRAINT "ck_att_size" CHECK("note_attachments"."byte_size" BETWEEN 1 AND 26214400),
	CONSTRAINT "ck_att_sha256" CHECK(length("note_attachments"."sha256") = 64),
	CONSTRAINT "ck_att_header" CHECK(length("note_attachments"."stream_header_b64") = 32),
	CONSTRAINT "ck_att_dims" CHECK(("note_attachments"."width" IS NULL AND "note_attachments"."height" IS NULL) OR ("note_attachments"."width" > 0 AND "note_attachments"."height" > 0))
);
--> statement-breakpoint
CREATE INDEX `idx_note_attachments_note` ON `note_attachments` (`note_id`,`created_at`);