CREATE TYPE "public"."game_mode" AS ENUM('fixed', 'host_list');--> statement-breakpoint
CREATE TYPE "public"."game_selection_status" AS ENUM('not_started', 'voting', 'voting_closed', 'decided');--> statement-breakpoint
CREATE TYPE "public"."vote_method" AS ENUM('approval');--> statement-breakpoint
CREATE TABLE "ballot_entries" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"value" smallint NOT NULL,
	CONSTRAINT "ballot_entries_event_id_user_id_candidate_id_pk" PRIMARY KEY("event_id","user_id","candidate_id")
);
--> statement-breakpoint
CREATE TABLE "ballots" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"method" "vote_method" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ballots_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "event_candidates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"added_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_selected_games" (
	"event_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "event_selected_games_event_id_game_id_pk" PRIMARY KEY("event_id","game_id")
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY NOT NULL,
	"bgg_id" integer,
	"name" text NOT NULL,
	"year" integer,
	"min_players" integer,
	"max_players" integer,
	"min_playtime" integer,
	"max_playtime" integer,
	"weight" real,
	"thumbnail_url" text,
	"image_url" text,
	"is_custom" boolean DEFAULT false NOT NULL,
	"created_by_id" uuid,
	"metadata_refreshed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "games_bggId_unique" UNIQUE("bgg_id")
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "game_mode" "game_mode" DEFAULT 'fixed' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "vote_method" "vote_method";--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "game_selection_status" "game_selection_status" DEFAULT 'not_started' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "voting_deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "live_results" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ballot_entries" ADD CONSTRAINT "ballot_entries_candidate_id_event_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."event_candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ballot_entries" ADD CONSTRAINT "ballot_entries_event_id_user_id_ballots_event_id_user_id_fk" FOREIGN KEY ("event_id","user_id") REFERENCES "public"."ballots"("event_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ballots" ADD CONSTRAINT "ballots_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ballots" ADD CONSTRAINT "ballots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_candidates" ADD CONSTRAINT "event_candidates_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_candidates" ADD CONSTRAINT "event_candidates_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_candidates" ADD CONSTRAINT "event_candidates_added_by_id_users_id_fk" FOREIGN KEY ("added_by_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_selected_games" ADD CONSTRAINT "event_selected_games_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_selected_games" ADD CONSTRAINT "event_selected_games_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_candidates_event_id_game_id_index" ON "event_candidates" USING btree ("event_id","game_id");--> statement-breakpoint
CREATE INDEX "games_created_by_id_index" ON "games" USING btree ("created_by_id");