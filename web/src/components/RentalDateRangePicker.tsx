"use client";

import { useEffect, useMemo, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { daysBetweenInclusive } from "@/shared/rentalPricing";
import { formatMoney, pluralizeRu } from "@/shared/format";

export type DateRangeValue = {
  startDate: string;
  endDate: string;
};

const WEEKDAYS = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"] as const;
const MONTHS_NOMINATIVE = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
] as const;
const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

function toInputDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseInputDate(value: string): Date | null {
  if (!value) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const [, y, m, d] = match;
  return new Date(Number(y), Number(m) - 1, Number(d));
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, count: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + count, 1);
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDayMonth(date: Date): string {
  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
}

type CalendarCell = {
  date: Date;
  inMonth: boolean;
  iso: string;
};

function buildMonthGrid(monthStart: Date): CalendarCell[] {
  const cells: CalendarCell[] = [];
  // ISO weekday: пн = 1, вс = 7. JS getDay: вс = 0.
  const jsDow = monthStart.getDay();
  const isoDow = jsDow === 0 ? 7 : jsDow;
  const offset = isoDow - 1;
  const cursor = new Date(
    monthStart.getFullYear(),
    monthStart.getMonth(),
    1 - offset,
  );

  // Всегда 6 строк по 7 ячеек, чтобы высота сетки не «прыгала».
  for (let i = 0; i < 42; i += 1) {
    const cellDate = new Date(cursor);
    cells.push({
      date: cellDate,
      inMonth: cellDate.getMonth() === monthStart.getMonth(),
      iso: toInputDate(cellDate),
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return cells;
}

export function RentalDateRangePicker({
  value,
  onChange,
  totalMinor,
  discountPercent = 0,
  currency,
  maxDays = 30,
  mode = "range",
  disabledDates,
  disabled = false,
  maxRentalDaysByStartDate,
  minimumDays = 1,
}: {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  // Итог в минорных единицах (копейках). Источник правды — `pricing` с
  // бэка либо `selectedPlan.baseAmount`. Не считаем здесь сами, чтобы
  // не расходиться с реальными тарифами в БД.
  totalMinor: number | null;
  // Скидка в целых процентах. Если 0 — бейдж не рисуем.
  discountPercent?: number;
  currency: string;
  maxDays?: number;
  mode?: "range" | "single";
  // Список дат (YYYY-MM-DD), занятых бронью/арендой. Эти дни нельзя
  // выбрать; внутри диапазона они тоже блокируют выбор «через занятое».
  disabledDates?: readonly string[];
  disabled?: boolean;
  maxRentalDaysByStartDate?: Readonly<Record<string, number>>;
  minimumDays?: number;
}) {
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayISO = useMemo(() => toInputDate(today), [today]);
  const startDateObj = useMemo(
    () => parseInputDate(value.startDate),
    [value.startDate],
  );
  const endDateObj = useMemo(
    () => parseInputDate(value.endDate),
    [value.endDate],
  );

  const [viewMonth, setViewMonth] = useState<Date>(() =>
    startOfMonth(startDateObj || today),
  );
  // Какой край редактируем: при первом клике двигаем `start`, при втором —
  // `end`. После выбора end следующий клик начинает новый диапазон.
  const [pendingEdge, setPendingEdge] = useState<"start" | "end">("end");

  useEffect(() => {
    // Если внешне сменили старт (например, пришли с reschedule), показываем
    // его месяц.
    if (startDateObj) {
      setViewMonth((prev) =>
        prev.getMonth() === startDateObj.getMonth() &&
        prev.getFullYear() === startDateObj.getFullYear()
          ? prev
          : startOfMonth(startDateObj),
      );
    }
  }, [startDateObj]);

  const days = useMemo(
    () => daysBetweenInclusive(value.startDate, value.endDate),
    [value.endDate, value.startDate],
  );
  const safeDiscount = Math.max(0, Math.round(discountPercent));

  const monthGrid = useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);

  const minSelectableISO = todayISO;
  const maxSelectableDate = useMemo(() => {
    const limit = new Date(today);
    limit.setDate(limit.getDate() + Math.max(maxDays - 1, 0));
    return limit;
  }, [maxDays, today]);
  const maxSelectableISO = toInputDate(maxSelectableDate);

  const disabledSet = useMemo(
    () => new Set(disabledDates ?? []),
    [disabledDates],
  );

  // Есть ли занятая дата строго между a и b (исключая концы) — нужно,
  // чтобы нельзя было выбрать диапазон «поверх» занятых дней.
  const hasBusyBetween = useMemo(
    () =>
      function check(startISO: string, endISO: string): boolean {
        if (!startISO || !endISO || disabledSet.size === 0) return false;
        const start = parseInputDate(startISO);
        const end = parseInputDate(endISO);
        if (!start || !end) return false;
        const cursor = new Date(start);
        cursor.setDate(cursor.getDate() + 1);
        while (toInputDate(cursor) < endISO) {
          if (disabledSet.has(toInputDate(cursor))) return true;
          cursor.setDate(cursor.getDate() + 1);
        }
        return end > start ? disabledSet.has(endISO) : false;
      },
    [disabledSet],
  );

  function canSelectEnd(iso: string): boolean {
    if (mode === "single" || pendingEdge !== "end" || iso <= value.startDate) return false;
    const days = daysBetweenInclusive(value.startDate, iso);
    return days >= minimumDays && days <= (maxRentalDaysByStartDate?.[value.startDate] ?? Infinity) &&
      !hasBusyBetween(value.startDate, iso);
  }

  function isCellDisabled(iso: string): boolean {
    return disabled || iso < minSelectableISO || iso > maxSelectableISO || disabledSet.has(iso) ||
      (!canSelectEnd(iso) && (maxRentalDaysByStartDate?.[iso] ?? Infinity) < minimumDays);
  }

  function getNextAvailable(startISO: string): string | null {
    const start = parseInputDate(startISO);
    if (!start) return null;
    const cursor = new Date(start);
    cursor.setDate(cursor.getDate() + minimumDays);
    while (toInputDate(cursor) <= maxSelectableISO) {
      if (!disabledSet.has(toInputDate(cursor))) {
        return toInputDate(cursor);
      }
      // Если следующий день занят, значит мы уперлись в занятый блок,
      // мы не можем перепрыгнуть через занятые дни (hasBusyBetween).
      // Поэтому если сразу следующий день занят, мы не можем сделать 2-дневную аренду.
      break;
    }
    return null;
  }

  function handleCellClick(cell: CalendarCell) {
    if (isCellDisabled(cell.iso)) {
      return;
    }
    if (mode === "single") {
      onChange({
        startDate: cell.iso,
        endDate: value.endDate && value.endDate >= cell.iso ? value.endDate : cell.iso,
      });
      return;
    }
    if (pendingEdge === "end" && startDateObj) {
      if (cell.iso <= value.startDate) {
        // Кликнули раньше старта или в тот же день — начинаем заново с этой даты, сразу 2 дня.
        const nextAvail = getNextAvailable(cell.iso);
        onChange({ startDate: cell.iso, endDate: nextAvail || cell.iso });
        setPendingEdge("end");
        return;
      }
      // Нельзя замкнуть диапазон поверх занятых дней.
      if (!canSelectEnd(cell.iso)) {
        const nextAvail = getNextAvailable(cell.iso);
        onChange({ startDate: cell.iso, endDate: nextAvail || cell.iso });
        setPendingEdge("end");
        return;
      }
      onChange({ startDate: value.startDate, endDate: cell.iso });
      setPendingEdge("start");
      return;
    }
    const nextAvail = getNextAvailable(cell.iso);
    onChange({ startDate: cell.iso, endDate: nextAvail || cell.iso });
    setPendingEdge("end");
  }

  function gotoPrevMonth() {
    setViewMonth((prev) => addMonths(prev, -1));
  }

  function gotoNextMonth() {
    setViewMonth((prev) => addMonths(prev, 1));
  }

  const canGoPrev = useMemo(() => {
    const prev = addMonths(viewMonth, -1);
    const lastDayPrev = new Date(prev.getFullYear(), prev.getMonth() + 1, 0);
    return toInputDate(lastDayPrev) >= minSelectableISO;
  }, [minSelectableISO, viewMonth]);
  const canGoNext = useMemo(() => {
    const next = addMonths(viewMonth, 1);
    return toInputDate(next) <= maxSelectableISO;
  }, [maxSelectableISO, viewMonth]);

  const summaryLabel = (() => {
    if (!startDateObj) {
      return mode === "single" ? "Выберите день начала" : "Выберите даты";
    }
    if (mode === "single") {
      return formatDayMonth(startDateObj);
    }
    if (!endDateObj) {
      return formatDayMonth(startDateObj);
    }
    if (isSameDay(startDateObj, endDateObj)) {
      return formatDayMonth(startDateObj);
    }
    return `${formatDayMonth(startDateObj)} — ${formatDayMonth(endDateObj)}`;
  })();

  return (
    <div className="rental-range-picker">
      <div className="rental-range-summary">
        <div className="rental-range-summary-main">
          <span className="rental-range-summary-icon" aria-hidden="true">
            <Calendar size={18} />
          </span>
          <div>
            <strong>{summaryLabel}</strong>
            {mode === "single" ? (
              <span className="muted">Выберите тариф ниже</span>
            ) : (
              <span className="muted">
                {days > 0
                  ? `${days} ${pluralizeRu(days, ["сутки", "суток", "суток"])}`
                  : "—"}
              </span>
            )}
          </div>
        </div>
        {mode === "single" ? null : (
          <div className="rental-range-summary-price">
            <strong>{formatMoney(totalMinor ?? 0, currency)}</strong>
            {safeDiscount > 0 ? (
              <span
                className="rental-range-summary-discount"
                aria-label={`Скидка ${safeDiscount} процентов`}
              >
                −{safeDiscount}%
              </span>
            ) : null}
          </div>
        )}
      </div>

      <div className="rental-range-calendar">
        <div className="rental-range-calendar-header">
          <button
            className="rental-range-nav"
            type="button"
            aria-label="Предыдущий месяц"
            onClick={gotoPrevMonth}
            disabled={!canGoPrev}
          >
            <ChevronLeft size={18} />
          </button>
          <span className="rental-range-month">
            {MONTHS_NOMINATIVE[viewMonth.getMonth()]}, {viewMonth.getFullYear()}
          </span>
          <button
            className="rental-range-nav"
            type="button"
            aria-label="Следующий месяц"
            onClick={gotoNextMonth}
            disabled={!canGoNext}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="rental-range-weekdays" role="row">
          {WEEKDAYS.map((label) => (
            <span key={label} className="rental-range-weekday" role="columnheader">
              {label}
            </span>
          ))}
        </div>

        <div className="rental-range-grid" role="grid">
          {monthGrid.map((cell) => {
            const outOfWindow =
              cell.iso < minSelectableISO || cell.iso > maxSelectableISO;
            const isBusy = disabledSet.has(cell.iso);
            const disabled = isCellDisabled(cell.iso);
            const isStart = startDateObj
              ? isSameDay(cell.date, startDateObj)
              : false;
            const isEnd = endDateObj ? isSameDay(cell.date, endDateObj) : false;
            const inRange =
              startDateObj && endDateObj
                ? cell.iso >= value.startDate && cell.iso <= value.endDate
                : false;
            const isToday = isSameDay(cell.date, today);

            const classes = [
              "rental-range-day",
              cell.inMonth ? "" : "is-outside",
              disabled ? "is-disabled" : "",
              isBusy ? "is-busy" : "",
              isStart ? "is-start" : "",
              isEnd ? "is-end" : "",
              inRange && !isStart && !isEnd ? "is-in-range" : "",
              isToday ? "is-today" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                key={cell.iso}
                className={classes}
                type="button"
                role="gridcell"
                disabled={disabled}
                aria-current={isStart || isEnd ? "date" : undefined}
                aria-label={`${cell.date.getDate()} ${MONTHS_GENITIVE[cell.date.getMonth()]} ${cell.date.getFullYear()}${disabled && !outOfWindow ? ", занято" : ""}`}
                onClick={() => handleCellClick(cell)}
              >
                {cell.date.getDate()}
              </button>
            );
          })}
        </div>
      </div>

      {mode === "single" ? null : (
        <p className="muted small rental-range-hint">
          Стоимость считается прогрессивно: 2 суток — −5%, 3 суток — −10%,
          далее −1% за каждый дополнительный день, но не более 25% за весь
          срок аренды.
        </p>
      )}
    </div>
  );
}
