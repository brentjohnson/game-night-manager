CREATE TABLE "play_participants" (
	"play_id" uuid NOT NULL,
	"seat" smallint NOT NULL,
	"user_id" uuid,
	"guest_name" text,
	"score" numeric,
	"position" smallint,
	"is_winner" boolean DEFAULT false NOT NULL,
	CONSTRAINT "play_participants_play_id_seat_pk" PRIMARY KEY("play_id","seat"),
	CONSTRAINT "play_participants_member_or_guest" CHECK (("play_participants"."user_id" is null) <> ("play_participants"."guest_name" is null))
);
--> statement-breakpoint
CREATE TABLE "plays" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"event_id" uuid,
	"game_id" uuid NOT NULL,
	"played_at" timestamp with time zone NOT NULL,
	"duration_minutes" smallint,
	"notes" text,
	"recorded_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "play_participants" ADD CONSTRAINT "play_participants_play_id_plays_id_fk" FOREIGN KEY ("play_id") REFERENCES "public"."plays"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_participants" ADD CONSTRAINT "play_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plays" ADD CONSTRAINT "plays_recorded_by_id_users_id_fk" FOREIGN KEY ("recorded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "play_participants_play_id_user_id_index" ON "play_participants" USING btree ("play_id","user_id");--> statement-breakpoint
CREATE INDEX "play_participants_user_id_index" ON "play_participants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "plays_group_recent" ON "plays" USING btree ("group_id","played_at" desc,"id" desc);--> statement-breakpoint
CREATE INDEX "plays_event_id_index" ON "plays" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "plays_group_id_game_id_index" ON "plays" USING btree ("group_id","game_id");