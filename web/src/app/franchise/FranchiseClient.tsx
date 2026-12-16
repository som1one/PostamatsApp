"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight, ArrowUpRight, Calculator, Check, CircleCheck, Menu, Plus, Store, X, Zap,
} from "lucide-react";
import { SITE_CONFIG } from "@/shared/seo/site";
import { CalculatorPanel, LeadForm, requests } from "./Inquiry";
import { Dashboard } from "./Dashboard";
import { readOptions } from "./estimate";
import s from "./franchise.module.css";

const links = [
  ["about", "О франшизе"],
  ["calculator", "Калькулятор"],
  ["dashboard", "Кабинет партнёра"],
  ["faq", "Вопросы"],
];

const roles = [
  {
    icon: Zap, title: "Что входит в запуск",
    list: [
      "Два постамата и стартовый набор техники",
      "Помощь с подбором мест и обучением",
      "Сайт, приём платежей и проверка клиентов",
      "Поддержка арендаторов и материалы для рекламы",
    ],
  },
  {
    icon: Store, title: "Что делаете вы",
    list: [
      "Согласуете размещение с владельцами площадок",
      "Устанавливаете и наполняете постаматы",
      "Проверяете состояние вещей после возврата",
      "Следите за спросом и обновляете ассортимент",
    ],
  },
];

const questions = [
  ["Нужно ли арендовать отдельное помещение?", "Для постамата достаточно 1–2 м². Подойдёт холл жилого комплекса, торговый центр или магазин у дома. Режим выдачи зависит от часов работы площадки."],
  ["Можно ли начать с одного постамата?", "В стартовый комплект входят две точки. Это позволяет предложить больше техники в разных районах города. Дальше вы расширяете сеть по мере роста спроса."],
  ["Как клиент забирает и возвращает вещи?", "Клиент выбирает вещь и срок на сайте, проходит проверку и оплачивает заказ. По PIN-коду он открывает ячейку, а после аренды возвращает технику в неё же."],
  ["За что платит партнёр?", "Кроме затрат на запуск точек, предусмотрен разовый паушальный взнос 250 000 ₽ и роялти 20% от выручки. Учитывайте также расходы на место, обслуживание и пополнение ассортимента."],
  ["От чего зависит срок открытия?", "Сначала согласуем адреса и ассортимент, затем организуем доставку, установку и тестовую выдачу. Точный график зависит от города и готовности площадок."],
];

function Brand() {
  return (
    <Link className={s.brand} href="/" aria-label="НаПрокатБеру, главная">
      naprokatberu<img src="/naprokatberu-logo.png" width="48" height="48" alt=".ru" />
    </Link>
  );
}

export function FranchiseClient() {
  const [menu, setMenu] = useState(false);
  const [options, setOptions] = useState(() => readOptions());
  const [request, setRequest] = useState(requests[0]);
  useEffect(() => {
    setOptions(readOptions(new URLSearchParams(window.location.search)));
  }, []);

  return (
    <div id="top" className={s.page}>
      <div className={s.wrap}>
        <header className={s.header} onKeyDown={e => { if (e.key === "Escape") setMenu(false); }}>
          <Brand />
          <nav id="franchise-links" aria-label="Франшиза" className={menu ? s.open : undefined}>
            {links.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={() => setMenu(false)}>{label}</a>
            ))}
          </nav>
          <a className={s.dark} href="#consultation" onClick={() => { setMenu(false); setRequest(requests[0]); }}>
            Оставить заявку <ArrowUpRight size={19} />
          </a>
          <button type="button" className={s.menu} aria-label="Меню" aria-expanded={menu}
            aria-controls="franchise-links" onClick={() => setMenu(!menu)}>
            {menu ? <X /> : <Menu />}
          </button>
        </header>

        <main>
          <section className={s.hero}>
            <div className={s.copy}>
              <span className={s.pill}>Франшиза НаПрокатБеру</span>
              <h1>Бизнес на аренде<br />вещей через<br /><em>постаматы</em></h1>
              <p>Откройте сеть проката техники без персонала на&nbsp;точках. Клиенты сами забирают и возвращают вещи по&nbsp;коду.</p>
              <div className={s.actions}>
                <a className={s.red} href="#consultation" onClick={() => setRequest(requests[0])}>
                  Стать партнёром <ArrowUpRight size={21} />
                </a>
                <a className={s.light} href="#calculator"><Calculator size={19} /> Рассчитать доход</a>
              </div>
            </div>
            <div className={s.art}>
              <svg className={s.orbit} viewBox="0 0 640 540" fill="none" aria-hidden="true">
                <path d="M25 333C-39 257 141 122 345 106C631 84 727 218 541 347C379 460 169 470 87 419" stroke="white" strokeWidth="3" strokeLinecap="round" />
                <path d="M127 58Q127 85 152 87Q127 90 127 116Q124 90 100 87Q124 85 127 58M94 111Q94 126 109 127Q94 129 94 143Q92 129 79 127Q92 126 94 111M575 397Q576 429 605 430Q576 433 575 464Q572 433 545 430Q572 429 575 397" fill="white" />
              </svg>
              <img src="/franchise/locker.webp" fetchPriority="high" alt="Красный постамат с техникой напрокат" />
            </div>
          </section>

          <section className={s.metrics} aria-label="Условия старта">
            <article><span>Инвестиции в 2 точки</span><strong>от 1,3 млн ₽</strong><small>Плюс взнос 250 000 ₽</small></article>
            <article><span>Пример срока запуска</span><strong>4 недели</strong><small>Зависит от готовности площадок</small></article>
            <article><span>Прибыль с точки</span><strong>55–80 тыс. ₽</strong><small>В месяц по базовой модели</small></article>
          </section>

          <section id="about" className={s.section}>
            <h2>Как устроена франшиза</h2>
            <div className={s.pair}>
              {roles.map(({ icon: Icon, title, list }) => (
                <article className={s.role} key={title}>
                  <h3><Icon size={28} /> {title}</h3>
                  <ul>{list.map(item => <li key={item}><Check size={19} />{item}</li>)}</ul>
                </article>
              ))}
            </div>
            <div className={s.plan}>
              <div>
                <h3>Пример запуска за 4 недели</h3>
                <a className={s.dark} href="#consultation" onClick={() => setRequest(requests[1])}>Запросить план <ArrowRight size={18} /></a>
              </div>
              <ol>
                <li><b>1 неделя</b>Выбираем адреса и оцениваем спрос</li>
                <li><b>2 неделя</b>Согласуем места и подбираем технику</li>
                <li><b>3 неделя</b>Доставляем и подключаем постаматы</li>
                <li><b>4 неделя</b>Проверяем выдачу и открываем прокат</li>
              </ol>
            </div>
          </section>

          <CalculatorPanel options={options} setOptions={setOptions} onRequest={() => setRequest(requests[2])} />
          <Dashboard />

          <section className={s.section} id="faq">
            <h2>Частые вопросы</h2>
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}<Plus size={24} /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </section>

          <section className={s.contact} id="consultation">
            <div>
              <h2>Откройте прокат в&nbsp;своём городе</h2>
              <p>Обсудим подходящие адреса, стоимость запуска и сроки установки постаматов.</p>
              <p className={s.note}><CircleCheck size={20} /> К заявке приложим ваш расчёт</p>
              <a className={s.edit} href="#calculator">{options.count} шт. · {options.city.label} · {options.scenario.label} <ArrowUpRight size={17} /></a>
            </div>
            <LeadForm options={options} request={request} setRequest={setRequest} />
          </section>
        </main>
        <footer className={s.footer}>
          <Brand />
          <a href={`mailto:${SITE_CONFIG.supportEmail}`}>{SITE_CONFIG.supportEmail}</a>
          <Link href="/privacy" target="_blank" rel="noreferrer">Политика конфиденциальности</Link>
        </footer>
      </div>
    </div>
  );
}
