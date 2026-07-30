CREATE TABLE `screening_results` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`stock_id` text NOT NULL,
	`name` text NOT NULL,
	`isin` text DEFAULT '' NOT NULL,
	`nse_code` text DEFAULT '' NOT NULL,
	`bse_code` text DEFAULT '' NOT NULL,
	`industry` text NOT NULL,
	`is_financial` integer NOT NULL,
	`gate_status` text NOT NULL,
	`decision` text DEFAULT 'pending' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`failures` text NOT NULL,
	`warnings` text NOT NULL,
	`checks` text NOT NULL,
	`metrics` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `screening_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `screening_results_run_idx` ON `screening_results` (`run_id`);--> statement-breakpoint
CREATE INDEX `screening_results_decision_idx` ON `screening_results` (`decision`);--> statement-breakpoint
CREATE INDEX `screening_results_industry_idx` ON `screening_results` (`industry`);--> statement-breakpoint
CREATE TABLE `screening_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`file_name` text NOT NULL,
	`raw_key` text NOT NULL,
	`imported_at` integer NOT NULL,
	`total` integer NOT NULL,
	`review_count` integer NOT NULL,
	`rejected_count` integer NOT NULL,
	`missing_columns` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `screening_runs_imported_at_idx` ON `screening_runs` (`imported_at`);