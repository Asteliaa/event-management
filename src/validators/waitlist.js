const { z } = require('zod');
const question = require('./question');

// Лист ожидания (К2). autoPromote: true – согласие на автоматическую запись при освобождении места
// (без него сервис отвечает CONSENT_REQUIRED). Ответы – как при записи (К1)
const join = z.object({
    autoPromote: z.boolean({ invalid_type_error: 'autoPromote – true или false' }).optional(),
    formVersion: question.formVersion.optional(),
    answers: question.answers.optional()
}).strict();

const mine = z.object({ status: z.enum(['waiting', 'promoted', 'left', 'closed', 'all']).default('waiting') });
const forEvent = z.object({ status: z.enum(['waiting', 'promoted', 'left', 'closed', 'all']).default('waiting') });

module.exports = { join, mine, forEvent, answersUpdate: question.answersUpdate };
