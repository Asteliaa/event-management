const up = async ({ context: queryInterface }) => {
  const q = (sql) => queryInterface.sequelize.query(sql)
  await q(`ALTER TABLE notifications
        ADD COLUMN email_sent_at timestamptz,
        ADD COLUMN email_attempts integer NOT NULL DEFAULT 0 CHECK (email_attempts >= 0),
        ADD COLUMN email_last_error text,
        ADD COLUMN email_last_attempt_at timestamptz`)
  await q(`CREATE INDEX notifications_email_pending_idx ON notifications (id)
             WHERE type = 'reminder' AND email_sent_at IS NULL`)
  await q('ALTER TABLE users ADD COLUMN email_reminders boolean NOT NULL DEFAULT true')
}

const down = async ({ context: queryInterface }) => {
  const q = (sql) => queryInterface.sequelize.query(sql)
  await q('ALTER TABLE users DROP COLUMN email_reminders')
  await q('DROP INDEX notifications_email_pending_idx')
  await q(`ALTER TABLE notifications
        DROP COLUMN email_last_attempt_at,
        DROP COLUMN email_last_error,
        DROP COLUMN email_attempts,
        DROP COLUMN email_sent_at`)
}

module.exports = { up, down }
