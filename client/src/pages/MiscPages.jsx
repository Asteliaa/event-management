import { Link } from 'react-router';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { HeroStar } from '../components/ui/Star.jsx';

const FEATURES = [
  ['Афиша', 'Все встречи, вебинары и конференции студенческих сообществ Минска в одном месте. Фильтры по формату, городу и датам, ссылкой на подборку можно поделиться.'],
  ['Запись и лист ожидания', 'Записаться можно в один клик. Если мест нет, встаньте в очередь: когда кто-то откажется, место перейдёт к вам автоматически.'],
  ['Билет с QR-кодом', 'Билет приходит сразу после записи. На входе организатор сканирует код телефоном, а на сайт можно войти без пароля, подтвердив вход на телефоне.'],
  ['Чат участников', 'У каждого мероприятия свой чат для тех, кто записался. Организатор публикует там объявления, участники договариваются о встрече.'],
  ['Напоминания', 'За сутки до начала придёт письмо. Можно добавить и свои напоминания, например за час.'],
  ['Для организаторов', 'Создание мероприятий, вопросы при записи, список участников, отметка на входе и статистика посещаемости.'],
];

export function AboutPage() {
  useDocumentTitle('О сервисе');
  return (
    <div className="container page about">
      <section className="page-hero">
        <HeroStar size={200} />
        <h1 className="display-title about__title">О сервисе</h1>
        <p className="about__lead">MeetGrid помогает студенческим сообществам публиковать мероприятия, а участникам записываться, проходить по QR и общаться в чате</p>
      </section>
      <h2 className="about__h">Что умеет MeetGrid</h2>
      <div className="features">
        {FEATURES.map(([title, text]) => (
          <article key={title} className="feature card">
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

export function NotFoundPage() {
  useDocumentTitle('Страница не найдена');
  return (
    <div className="container page">
      <section className="page-hero not-found">
        <HeroStar size={200} />
        <span className="not-found__code display">404</span>
        <h1>Страница не найдена</h1>
        <p>Возможно, мероприятие удалено или ссылка набрана с ошибкой.</p>
        <div className="row">
          <Link to="/" className="btn btn--primary">На главную</Link>
          <Link to="/events" className="btn btn--white">К афише</Link>
        </div>
      </section>
    </div>
  );
}
