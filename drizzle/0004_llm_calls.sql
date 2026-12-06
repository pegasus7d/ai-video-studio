CREATE TABLE `llm_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`stage` text NOT NULL,
	`unit_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`model` text NOT NULL,
	`purpose` text NOT NULL,
	`seq` integer NOT NULL,
	`system` text,
	`prompt` text NOT NULL,
	`response` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `llm_calls_run` ON `llm_calls` (`run_id`,`stage`,`unit_id`);