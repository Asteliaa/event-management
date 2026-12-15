const up = async ({ context: queryInterface }) => {
  const q = (sql) => queryInterface.sequelize.query(sql)
  await q(`ALTER TABLE registrations
        ADD COLUMN attended boolean NOT NULL DEFAULT false,
        ADD COLUMN attendance_marked_at timestamptz,
        ADD COLUMN attendance_marked_by bigint REFERENCES users (id) ON DELETE SET NULL,
        ADD COLUMN cancel_reason varchar(500)`)
  await q(`UPDATE registrations SET attended = true, attendance_marked_at = updated_at, status = 'registered'
             WHERE status = 'attended'`)
  await q('ALTER TABLE registrations DROP CONSTRAINT registrations_status_check')
  await q(`ALTER TABLE registrations
        ADD CONSTRAINT registrations_status_check CHECK (status IN ('registered', 'cancelled')),
        ADD CONSTRAINT registrations_attendance_check CHECK (NOT attended OR (status = 'registered' AND attendance_marked_at IS NOT NULL))`)
}

const down = async ({ context: queryInterface }) => {
  const q = (sql) => queryInterface.sequelize.query(sql)
  await q(`ALTER TABLE registrations DROP CONSTRAINT registrations_attendance_check,
        DROP CONSTRAINT registrations_status_check`)
  await q('UPDATE registrations SET status = \'attended\' WHERE attended')
  await q(`ALTER TABLE registrations
        ADD CONSTRAINT registrations_status_check CHECK (status IN ('registered', 'attended', 'cancelled'))`)
  await q(`ALTER TABLE registrations DROP COLUMN attended, DROP COLUMN attendance_marked_at,
        DROP COLUMN attendance_marked_by, DROP COLUMN cancel_reason`)
}

module.exports = { up, down }
