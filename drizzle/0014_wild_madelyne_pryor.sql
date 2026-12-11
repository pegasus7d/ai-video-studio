ALTER TABLE `runs` ADD `from_run` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `from_node` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `edit_nodes` ADD `turn_id` text;--> statement-breakpoint
ALTER TABLE `tool_calls` ADD `run_id` text;--> statement-breakpoint
CREATE INDEX `tool_calls_run` ON `tool_calls` (`run_id`);