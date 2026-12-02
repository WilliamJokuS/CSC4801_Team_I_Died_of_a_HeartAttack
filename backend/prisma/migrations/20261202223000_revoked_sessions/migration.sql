-- Persist revoked session identifiers across restarts and server instances.
CREATE TABLE "revoked_sessions" (
    "session_key" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "revoked_sessions_pkey" PRIMARY KEY ("session_key")
);

CREATE INDEX "revoked_sessions_expires_at_idx" ON "revoked_sessions"("expires_at");
