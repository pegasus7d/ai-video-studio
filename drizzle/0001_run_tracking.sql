CREATE TABLE `run_artifacts` (
	`run_id` text NOT NULL,
	`artifact_id` text NOT NULL,
	`stage` text NOT NULL,
	`unit_id` text NOT NULL,
	`reused` integer NOT NULL,
	PRIMARY KEY(`run_id`, `artifact_id`)
);
--> statement-breakpoint
CREATE INDEX `run_artifacts_run` ON `run_artifacts` (`run_id`,`stage`);--> statement-breakpoint
CREATE TABLE `stage_runs` (
	`run_id` text NOT NULL,
	`stage` text NOT NULL,
	`provider_id` text NOT NULL,
	`planned` integer NOT NULL,
	`reused` integer NOT NULL,
	`produced` integer NOT NULL,
	`failed` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`started_at` integer NOT NULL,
	PRIMARY KEY(`run_id`, `stage`)
);
