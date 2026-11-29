CREATE TYPE "public"."availability" AS ENUM('yes', 'if_needed', 'no');--> statement-breakpoint
CREATE TYPE "public"."event_status" AS ENUM('draft', 'date_polling', 'scheduled', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."rsvp" AS ENUM('pending', 'going', 'maybe', 'declined');--> statement-breakpoint
CREATE TABLE "availability_responses" (
	"date_option_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"availability" "availability" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_responses_date_option_id_user_id_pk" PRIMARY KEY("date_option_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "event_date_options" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "event_invitees" (
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"rsvp" "rsvp" DEFAULT 'pending' NOT NULL,
	"rsvp_at" timestamp with time zone,
	CONSTRAINT "event_invitees_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"host_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"location" text,
	"time_zone" text NOT NULL,
	"status" "event_status" DEFAULT 'draft' NOT NULL,
	"availability_deadline" timestamp with time zone,
	"confirmed_date_option_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "availability_responses" ADD CONSTRAINT "availability_responses_date_option_id_event_date_options_id_fk" FOREIGN KEY ("date_option_id") REFERENCES "public"."event_date_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability_responses" ADD CONSTRAINT "availability_responses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability_responses" ADD CONSTRAINT "availability_responses_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_date_options" ADD CONSTRAINT "event_date_options_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_invitees" ADD CONSTRAINT "event_invitees_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_invitees" ADD CONSTRAINT "event_invitees_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_responses_event_id_index" ON "availability_responses" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "event_date_options_event_id_index" ON "event_date_options" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "event_invitees_user_id_index" ON "event_invitees" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "events_group_id_status_index" ON "events" USING btree ("group_id","status");