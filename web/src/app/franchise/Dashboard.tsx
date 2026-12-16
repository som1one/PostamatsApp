import { useState } from "react";
import { formatRub } from "@/shared/franchise";
import s from "./franchise.module.css";

const cells = [
  ["Проектор", "В аренде", 16, 1490],
  ["Моющий пылесос", "Доступно", 18, 1390],
  ["Шуруповёрт", "Доступно", 9, 790],
  ["Пароочиститель", "Забронировано", 12, 1290],
  ["Игровая приставка", "В аренде", 17, 1790],
  ["Колонка", "Доступно", 8, 2170],
] as const;
const rentals = cells.reduce((n, item) => n + item[2], 0);
const revenue = cells.reduce((n, item) => n + item[2] * item[3], 0);
const royalty = revenue * 0.2;
const rent = 22000;
const service = 15000;

export function Dashboard() {
  const [tab, setTab] = useState("Финансы");
  return (
    <section className={s.section} id="dashboard">
      <h2>Кабинет партнёра</h2>
      <p className={s.intro}>Посмотрите месяц работы одной точки в торговом центре. Все данные демонстрационные.</p>
      <div className={s.pair}>
        <figure className={s.photo}>
          <img loading="lazy" src="/franchise/point.webp" alt="Пример размещения постамата в торговом центре" />
          <figcaption>Визуализация точки</figcaption>
        </figure>
        <div className={s.demo}>
          <div className={s.choices} role="group" aria-label="Разделы кабинета">
            {["Финансы", "Аренды", "Ячейки"].map(label =>
              <button type="button" key={label} onClick={() => setTab(label)} aria-pressed={tab === label}>{label}</button>
            )}
          </div>
          {tab === "Финансы" ? (
            <dl>
              <div><dt>Аренд за месяц</dt><dd>{rentals}</dd></div>
              <div><dt>Выручка</dt><dd>{formatRub(revenue)}</dd></div>
              <div><dt>Роялти 20%</dt><dd>−{formatRub(royalty)}</dd></div>
              <div><dt>Аренда места</dt><dd>−{formatRub(rent)}</dd></div>
              <div><dt>Прочие расходы</dt><dd>−{formatRub(service)}</dd></div>
              <div><dt>Прибыль</dt><dd>{formatRub(revenue - royalty - rent - service)}</dd></div>
            </dl>
          ) : tab === "Аренды" ? (
            <table>
              <thead><tr><th>Техника</th><th>Аренд</th><th>Выручка</th></tr></thead>
              <tbody>{cells.map(([name, , count, price]) => (
                <tr key={name}><td>{name}</td><td>{count}</td><td>{formatRub(price * count)}</td></tr>
              ))}</tbody>
            </table>
          ) : (
            <div className={s.cells}>{cells.map(([name, state], index) => (
              <div key={name}><small>Ячейка 0{index + 1}</small><b>{name}</b><span data-state={state}>{state}</span></div>
            ))}</div>
          )}
        </div>
      </div>
    </section>
  );
}
