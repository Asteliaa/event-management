const { z, recordId } = require('./common');
const { RegistrationQuestion } = require('../models');

// Вопросы регистрационной формы (К1). Схема проверяет форму данных; правила фиксации,
// лимиты и права – в services/question.service.js
const label = z.string().trim().min(3, 'Формулировка не короче 3 символов').max(200, 'Формулировка не длиннее 200 символов');
const help = z.string().trim().max(300, 'Подсказка не длиннее 300 символов');
const optionLabel = z.string().trim().min(1, 'Пустой вариант').max(100, 'Вариант не длиннее 100 символов');
// при правке можно передать id существующего варианта – он сохранится
const option = z.object({ id: z.string().regex(/^o[0-9a-z]{1,15}$/, 'Некорректный id варианта').optional(), label: optionLabel }).strict();
const options = z.array(option).min(2, 'Нужно от 2 до 10 вариантов').max(10, 'Нужно от 2 до 10 вариантов')
    .refine((list) => new Set(list.map((o) => o.label.toLowerCase())).size === list.length, 'Варианты не должны повторяться')
    .refine((list) => {
        const ids = list.map((o) => o.id).filter(Boolean);
        return new Set(ids).size === ids.length;
    }, 'id вариантов не должны повторяться');

const kindRule = (v, ctx) => {
    if (v.kind === 'choice' && !v.options) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Для выбора нужны от 2 до 10 вариантов' });
    }
    if (v.kind && v.kind !== 'choice' && v.options) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Варианты задаются только для вопроса с выбором' });
    }
};

const create = z.object({
    kind: z.enum(RegistrationQuestion.KINDS),
    label,
    help: help.optional(),
    required: z.boolean().optional(),
    options: options.optional()
}).strict().superRefine(kindRule);

// hidden – только true: скрытие окончательное (восстановления на К1 нет)
const update = z.object({
    kind: z.enum(RegistrationQuestion.KINDS).optional(),
    label: label.optional(),
    help: help.optional(),
    required: z.boolean().optional(),
    options: options.optional(),
    hidden: z.literal(true, { message: 'Скрытие окончательное: вернуть вопрос нельзя' }).optional()
}).strict().refine((v) => Object.keys(v).length, 'Передайте хотя бы одно поле');

const reorder = z.object({ ids: z.array(recordId).min(1).max(RegistrationQuestion.MAX_TOTAL) }).strict();

const params = z.object({ id: recordId, questionId: recordId });

// Ответы: значение без неявного преобразования типов – строка для текста и выбора, boolean для флажка
// (строка "false" не считается false). Повтор одного вопроса в запросе отклоняется
const answers = z.array(z.object({
    question: recordId,
    value: z.union([z.string().max(2000, 'Слишком длинный ответ'), z.boolean()], {
        errorMap: () => ({ message: 'Ответ – строка или true/false' })
    })
}).strict()).max(RegistrationQuestion.MAX_TOTAL)
    .superRefine((list, ctx) => {
        const seen = new Set();
        list.forEach((a, i) => {
            if (seen.has(a.question)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'question'], message: 'Ответ на вопрос передан дважды' });
            }
            seen.add(a.question);
        });
    });

const formVersion = z.number({ invalid_type_error: 'formVersion – целое число' }).int().min(1);

const answersUpdate = z.object({ formVersion, answers }).strict();

module.exports = { create, update, reorder, params, answers, formVersion, answersUpdate };
