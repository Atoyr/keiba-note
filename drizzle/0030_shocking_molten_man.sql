CREATE TABLE `muse_token` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `muse_token_user_id_unique` ON `muse_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `muse_token_created` ON `muse_token` (`created_at`);--> statement-breakpoint
CREATE INDEX `muse_token_unused` ON `muse_token` (`created_at`) WHERE "muse_token"."last_used_at" IS NULL AND "muse_token"."revoked_at" IS NULL;