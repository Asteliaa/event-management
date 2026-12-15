const up = async ({ context: queryInterface }) => {
  const q = (sql) => queryInterface.sequelize.query(sql)

  await q('ALTER TABLE events DROP CONSTRAINT events_status_check')
  await q('ALTER TABLE events ADD CONSTRAINT events_status_check CHECK (status IN (\'draft\', \'published\', \'cancelled\'))')
  await q('ALTER TABLE events ALTER COLUMN status SET DEFAULT \'draft\'')
  await q('ALTER TABLE events ALTER COLUMN starts_at DROP NOT NULL')
  await q(`ALTER TABLE events
        ADD COLUMN timezone text,
        ADD COLUMN registration_open boolean NOT NULL DEFAULT true,
        ADD COLUMN registration_deadline timestamptz,
        ADD COLUMN schedule_version integer NOT NULL DEFAULT 1 CHECK (schedule_version >= 1),
        ADD COLUMN published_at timestamptz,
        ADD COLUMN cancelled_at timestamptz,
        ADD COLUMN cancel_reason varchar(500)`)
  await q('UPDATE events SET timezone = \'Europe/Minsk\'')
  await q('ALTER TABLE events ALTER COLUMN timezone SET NOT NULL')
  await q('UPDATE events SET published_at = created_at WHERE status IN (\'published\', \'cancelled\')')
  await q('UPDATE events SET cancelled_at = updated_at WHERE status = \'cancelled\'')
  await q(`ALTER TABLE events
        ADD CONSTRAINT events_dates_unless_draft CHECK (status = 'draft' OR starts_at IS NOT NULL),
        ADD CONSTRAINT events_deadline_before_start CHECK (
            registration_deadline IS NULL OR starts_at IS NULL OR registration_deadline <= starts_at),
        ADD CONSTRAINT events_cancelled_at_check CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))`)
  await q('CREATE INDEX events_status_starts_at_idx ON events (status, starts_at)')

  await q('ALTER TABLE reminders ADD COLUMN schedule_version integer NOT NULL DEFAULT 1')

  await q(`
        CREATE TABLE notifications (
            id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            user_id         bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
            type            text        NOT NULL CHECK (type IN (
                                'reminder', 'event_rescheduled', 'event_location_changed', 'event_cancelled',
                                'registration_cancelled')),
            event_id        bigint      REFERENCES events (id) ON DELETE SET NULL,
            registration_id bigint      REFERENCES registrations (id) ON DELETE SET NULL,
            reminder_id     bigint      REFERENCES reminders (id) ON DELETE SET NULL,
            -- только идентификаторы и неперсональные значения (время, версия расписания);
            -- без имен, email и ссылки подключения
            payload         jsonb       NOT NULL DEFAULT '{}',
            dedup_key       text        NOT NULL,
            read_at         timestamptz,
            created_at      timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT notifications_user_dedup_key UNIQUE (user_id, dedup_key)
        )`)
  await q('CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC, id DESC)')
  await q('CREATE INDEX notifications_user_unread_idx ON notifications (user_id) WHERE read_at IS NULL')

  await q(`INSERT INTO notifications (user_id, type, event_id, registration_id, reminder_id, payload, dedup_key, read_at, created_at)
        SELECT user_id, 'reminder', event_id, registration_id, id,
               jsonb_build_object('offsetMinutes', offset_minutes, 'scheduleVersion', 1),
               'reminder:' || id || ':v1', read_at, coalesce(sent_at, updated_at)
        FROM reminders WHERE status = 'sent'`)
  await q('ALTER TABLE reminders DROP COLUMN read_at')
}

const down = async ({ context: queryInterface }) => {
  const q = (sql) => queryInterface.sequelize.query(sql)
  await q('ALTER TABLE reminders ADD COLUMN read_at timestamptz')
  await q(`UPDATE reminders r SET read_at = n.read_at FROM notifications n
        WHERE n.reminder_id = r.id AND n.type = 'reminder' AND n.read_at IS NOT NULL`)
  await q('DROP TABLE notifications')
  await q('ALTER TABLE reminders DROP COLUMN schedule_version')

  await q('DROP INDEX events_status_starts_at_idx')
  await q(`ALTER TABLE events DROP CONSTRAINT events_dates_unless_draft,
        DROP CONSTRAINT events_deadline_before_start, DROP CONSTRAINT events_cancelled_at_check`)
  await q(`ALTER TABLE events DROP COLUMN timezone, DROP COLUMN registration_open, DROP COLUMN registration_deadline,
        DROP COLUMN schedule_version, DROP COLUMN published_at, DROP COLUMN cancelled_at, DROP COLUMN cancel_reason`)
  await q('ALTER TABLE events ALTER COLUMN starts_at SET NOT NULL')
  await q('ALTER TABLE events ALTER COLUMN status SET DEFAULT \'published\'')
  await q('ALTER TABLE events DROP CONSTRAINT events_status_check')
  await q('ALTER TABLE events ADD CONSTRAINT events_status_check CHECK (status IN (\'published\', \'cancelled\'))')
}

module.exports = { up, down }
