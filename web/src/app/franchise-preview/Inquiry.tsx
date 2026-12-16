import { useState, type FormEvent } from "react";
import { ArrowUpRight, Check, CircleCheck, Link2 } from "lucide-react";
import { PersonalDataConsent } from "@/components/ConsentCheckbox";
import { ApiError } from "@/shared/api/client";
import { submitFranchiseLead } from "@/shared/api/endpoints";
import {
  CITIES, COUNT_MIN, COUNT_MAX, SCENARIOS, FRANCHISE_FEE,
  calculateNetwork, formatRub, formatRubCompact,
} from "@/shared/franchise";
import { estimateLink, leadComment, startupBudget, type Options } from "./estimate";
import s from "./franchise.module.css";

export const requests = ["Консультация", "План открытия", "Финансовая модель"];

function Share({ options }: { options: Options }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");

  async function share() {
    const value = estimateLink(window.location.href, options);
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setManual(value);
    }
  }

  return (
    <>
      <button type="button" className={s.share} onClick={share} aria-live="polite">
        {copied ? <><Check size={18} /> Скопировано</> : <><Link2 size={18} /> Поделиться расчётом</>}
      </button>
      {manual && <textarea readOnly value={manual} aria-label="Скопируйте расчёт" onFocus={e => e.target.select()} />}
    </>
  );
}

export function CalculatorPanel({ options, setOptions, onRequest }: {
  options: Options;
  setOptions: (value: Options) => void;
  onRequest: () => void;
}) {
  const { count, city, scenario } = options;
  const result = calculateNetwork(count, city, scenario);
  const budget = startupBudget(result);
  return (
    <section className={s.section} id="calculator">
      <h2>Сколько может приносить сеть</h2>
      <div className={s.pair}>
        <div className={s.controls}>
          <div>
            <label htmlFor="count">Количество постаматов <output>{count} шт.</output></label>
            <input id="count" type="range" min={COUNT_MIN} max={COUNT_MAX} value={count}
              onChange={e => setOptions({ ...options, count: e.target.valueAsNumber })} />
            <small>{COUNT_MIN}<span>{COUNT_MAX}</span></small>
          </div>
          <div role="group" aria-label="Население города">
            Население города
            <div className={s.choices}>
              {CITIES.map(c => <button key={c.id} type="button" aria-pressed={city.id === c.id}
                onClick={() => setOptions({ ...options, city: c })}>{c.label}</button>)}
            </div>
          </div>
          <div role="group" aria-label="Сценарий">
            Сценарий
            <div className={s.choices}>
              {SCENARIOS.map(item => <button key={item.id} type="button" aria-pressed={scenario.id === item.id}
                onClick={() => setOptions({ ...options, scenario: item })}>{item.label}</button>)}
            </div>
          </div>
        </div>
        <div className={s.result}>
          <div aria-live="polite">
            Расчётная прибыль сети в месяц
            <strong>{formatRub(result.profitMonth)}</strong>
            <dl>
              <div><dt>Запуск точек</dt><dd>{formatRubCompact(result.investment)}</dd></div>
              <div><dt>Разовый взнос</dt><dd>{formatRub(FRANCHISE_FEE)}</dd></div>
              <div><dt>Всего на старте</dt><dd>{formatRubCompact(budget.total)}</dd></div>
              <div><dt>Окупаемость с учётом взноса</dt><dd>{budget.months} мес.</dd></div>
            </dl>
          </div>
          <div className={s.actions}>
            <a className={s.red} href="#contact" onClick={onRequest}>Запросить модель <ArrowUpRight size={18} /></a>
            <Share key={count + city.id + scenario.id} options={options} />
          </div>
        </div>
      </div>
      <p className={s.fine}>В расчёте учтены расходы и роялти 20% от выручки. Фактическая прибыль зависит от места, ассортимента и спроса.</p>
    </section>
  );
}

export function LeadForm({ options, request, setRequest }: {
  options: Options;
  request: string;
  setRequest: (value: string) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent || status === "sending") return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const phone = String(data.get("phone") ?? "").trim();
    const city = String(data.get("city") ?? "").trim();
    const comment = leadComment(request, options);
    setError("");
    if (!name) return setError("Укажите ваше имя.");
    if (!/^\d{10,15}$/.test(phone.replace(/[\s()+-]/g, ""))) {
      return setError("Проверьте телефон. Пример номера +7 900 000-00-00.");
    }
    setStatus("sending");
    try {
      await submitFranchiseLead({ name, phone, city: city || null, comment });
      setStatus("sent");
    } catch (reason) {
      setStatus("idle");
      const code = reason instanceof ApiError ? reason.code : "";
      setError(code === "INVALID_PHONE" ? "Проверьте номер телефона."
        : code === "TOO_MANY_REQUESTS" ? "Слишком много заявок. Попробуйте позже."
        : "Не удалось отправить заявку. Попробуйте ещё раз или напишите нам на почту.");
    }
  }

  if (status === "sent") return (
    <div role="status" className={s.form}>
      <CircleCheck size={36} />
      <h3>Заявка принята</h3>
      <p>Спасибо! Менеджер свяжется с вами по телефону.</p>
      <button type="button" className={s.dark} onClick={() => { setConsent(false); setStatus("idle"); }}>
        Вернуться к форме
      </button>
    </div>
  );

  return (
    <form className={s.form} onSubmit={submit}>
      <select aria-label="Что вас интересует" value={request} onChange={e => setRequest(e.target.value)}>
        {requests.map(value => <option key={value}>{value}</option>)}
      </select>
      <input aria-label="Имя" name="name" autoComplete="name" required maxLength={120} placeholder="Ваше имя" />
      <input aria-label="Телефон" name="phone" type="tel" autoComplete="tel" required maxLength={32} placeholder="+7 900 000-00-00" />
      <input aria-label="Город" name="city" autoComplete="address-level2" maxLength={120} placeholder="Город размещения" />
      <PersonalDataConsent checked={consent} onChange={setConsent} />
      {error && <span role="alert">{error}</span>}
      <button type="submit" className={s.red} disabled={!consent || status === "sending"}>
        {status === "sending" ? "Отправляем…" : "Отправить заявку"}
        <ArrowUpRight size={19} />
      </button>
    </form>
  );
}
