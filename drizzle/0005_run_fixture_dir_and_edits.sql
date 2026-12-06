ALTER TABLE `runs` ADD `fixture_dir` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `edits` text DEFAULT '{}' NOT NULL;