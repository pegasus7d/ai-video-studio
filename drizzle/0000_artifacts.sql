CREATE TABLE `artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`stage` text NOT NULL,
	`format_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`input_hash` text NOT NULL,
	`provider_id` text NOT NULL,
	`provider_version` text NOT NULL,
	`params_hash` text NOT NULL,
	`seed` integer NOT NULL,
	`status` text NOT NULL,
	`paths` text NOT NULL,
	`out` text,
	`parents` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `artifacts_identity` ON `artifacts` (`project_id`,`format_id`,`stage`,`unit_id`,`input_hash`,`provider_id`,`provider_version`,`params_hash`,`seed`);--> statement-breakpoint
CREATE INDEX `artifacts_run` ON `artifacts` (`run_id`,`stage`);--> statement-breakpoint
CREATE INDEX `artifacts_stage_unit` ON `artifacts` (`project_id`,`stage`,`unit_id`);