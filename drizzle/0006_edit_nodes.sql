CREATE TABLE `edit_nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`root_run_id` text NOT NULL,
	`parent_id` text,
	`op` text NOT NULL,
	`instruction` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
