CREATE TABLE `muse_issue_source` (
	`id` text PRIMARY KEY NOT NULL,
	`source_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `muse_issue_source_key_created` ON `muse_issue_source` (`source_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `muse_issue_source_created` ON `muse_issue_source` (`created_at`);