CREATE TABLE `runs` (
	`run_id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`format_id` text NOT NULL,
	`topic` text NOT NULL,
	`sources` text DEFAULT '' NOT NULL,
	`target_minutes` real NOT NULL,
	`seed` integer NOT NULL,
	`started_at` integer NOT NULL
);
