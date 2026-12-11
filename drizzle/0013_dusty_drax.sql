CREATE TABLE `tool_calls` (
	`turn_id` text NOT NULL,
	`seq` integer NOT NULL,
	`tool` text NOT NULL,
	`caller` text NOT NULL,
	`args` text NOT NULL,
	`ok` integer NOT NULL,
	`result` text,
	`code` text,
	`detail` text,
	`duration_ms` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`turn_id`, `seq`)
);
