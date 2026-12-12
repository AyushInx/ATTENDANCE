CREATE TABLE IF NOT EXISTS "user_data" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "user_data_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_data_user_id_key" ON "user_data"("user_id");

CREATE TABLE "subjects" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "color_tint" TEXT NOT NULL,
    "teacher" TEXT NOT NULL DEFAULT '',
    "room" TEXT NOT NULL DEFAULT '',
    "target" DOUBLE PRECISION NOT NULL DEFAULT 75,
    "type" TEXT NOT NULL DEFAULT 'lecture',
    "initial_present" INTEGER NOT NULL DEFAULT 0,
    "initial_absent" INTEGER NOT NULL DEFAULT 0,
    "start_date" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TEXT NOT NULL DEFAULT '',
    "updated_at" BIGINT NOT NULL,
    "server_seq" BIGINT NOT NULL,
    "deleted_at" BIGINT,

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "class_slots" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "subject_client_id" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "server_seq" BIGINT NOT NULL,
    "deleted_at" BIGINT,

    CONSTRAINT "class_slots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attendance_records" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "subject_client_id" TEXT NOT NULL,
    "slot_client_id" TEXT,
    "date" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "is_extra" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "updated_at" BIGINT NOT NULL,
    "server_seq" BIGINT NOT NULL,
    "deleted_at" BIGINT,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "holidays" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "updated_at" BIGINT NOT NULL,
    "server_seq" BIGINT NOT NULL,
    "deleted_at" BIGINT,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_sync_state" (
    "user_id" TEXT NOT NULL,
    "seq" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_sync_state_pkey" PRIMARY KEY ("user_id")
);

CREATE TABLE "processed_ops" (
    "user_id" TEXT NOT NULL,
    "op_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_ops_pkey" PRIMARY KEY ("user_id","op_id")
);

CREATE UNIQUE INDEX "subjects_user_id_client_id_key" ON "subjects"("user_id", "client_id");
CREATE INDEX "subjects_user_id_server_seq_idx" ON "subjects"("user_id", "server_seq");

CREATE UNIQUE INDEX "class_slots_user_id_client_id_key" ON "class_slots"("user_id", "client_id");
CREATE INDEX "class_slots_user_id_server_seq_idx" ON "class_slots"("user_id", "server_seq");
CREATE INDEX "class_slots_user_id_subject_client_id_idx" ON "class_slots"("user_id", "subject_client_id");

CREATE UNIQUE INDEX "attendance_records_user_id_client_id_key" ON "attendance_records"("user_id", "client_id");
CREATE INDEX "attendance_records_user_id_server_seq_idx" ON "attendance_records"("user_id", "server_seq");
CREATE INDEX "attendance_records_user_id_subject_client_id_slot_client_id_idx" ON "attendance_records"("user_id", "subject_client_id", "slot_client_id", "date");
CREATE UNIQUE INDEX "attendance_records_active_slot_date_uidx" ON "attendance_records"("user_id", "subject_client_id", "slot_client_id", "date") WHERE "deleted_at" IS NULL AND "slot_client_id" IS NOT NULL;

CREATE UNIQUE INDEX "holidays_user_id_client_id_key" ON "holidays"("user_id", "client_id");
CREATE INDEX "holidays_user_id_server_seq_idx" ON "holidays"("user_id", "server_seq");
CREATE INDEX "holidays_user_id_date_idx" ON "holidays"("user_id", "date");
CREATE UNIQUE INDEX "holidays_active_date_uidx" ON "holidays"("user_id", "date") WHERE "deleted_at" IS NULL;

CREATE INDEX "processed_ops_created_at_idx" ON "processed_ops"("created_at");

ALTER TABLE "subjects" ADD CONSTRAINT "subjects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_slots" ADD CONSTRAINT "class_slots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_sync_state" ADD CONSTRAINT "user_sync_state_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "processed_ops" ADD CONSTRAINT "processed_ops_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
