// Ответы с объявлениями не кэшируются ни браузером, ни промежуточными прокси:
// после удаления объявления его текст не должен остаться в кэше
const noStore = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('Pragma', 'no-cache');
    next();
};

module.exports = noStore;
