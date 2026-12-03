export function formatMoney(amount?: number | null, currency = "RUB") {
  const value = Number(amount || 0) / 100;
  try {
    return new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${value.toFixed(0)} ${currency}`;
  }
}

export function formatDateTime(value?: string | null) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDate(value?: string | null) {
  if (!value) {
    return "—";
  }
  // Поддерживаем формат YYYY-MM-DD без времени, чтобы не словить смещение по таймзоне.
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  let date: Date;
  if (dateOnlyMatch) {
    const [, year, month, day] = dateOnlyMatch;
    date = new Date(Number(year), Number(month) - 1, Number(day));
  } else {
    date = new Date(value);
  }
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function statusLabel(status?: string | null) {
  const key = status || "unknown";
  const labels: Record<string, string> = {
    online: "онлайн",
    offline: "офлайн",
    maintenance: "обслуживание",
    degraded: "нестабильно",
    profile_empty: "не заполнено",
    profile_partial: "нужно дополнить",
    profile_ready: "заполнено",
    draft: "черновик",
    not_started: "не начата",
    pending_review: "на проверке",
    approved: "одобрено",
    rejected: "отклонено",
    blocked: "заблокировано",
    created: "создана",
    awaiting_payment: "ожидает оплаты",
    payment_authorized: "оплата готова",
    confirmed: "подтверждена",
    expired: "истекла",
    scheduled: "выдача в день брони",
    pickup_ready: "готово к выдаче",
    pickup_opened: "ячейка открыта",
    active: "активна",
    return_in_progress: "возврат",
    completed: "завершена",
    overdue: "просрочена",
    cancelled: "отменена",
    incident: "инцидент",
  };
  return labels[key] ?? key.replaceAll("_", " ");
}

export function pluralizeRu(
  count: number,
  forms: [one: string, few: string, many: string],
) {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;

  if (abs > 10 && abs < 20) {
    return forms[2];
  }
  if (last > 1 && last < 5) {
    return forms[1];
  }
  if (last === 1) {
    return forms[0];
  }
  return forms[2];
}

export function formatCountRu(
  count: number,
  forms: [one: string, few: string, many: string],
) {
  return `${count} ${pluralizeRu(count, forms)}`;
}

export function normalizePhoneInput(value: string) {
  const hasPlus = value.trim().startsWith("+");
  const digits = value.replace(/\D/g, "").slice(0, 15);

  if (!digits && !hasPlus) {
    return "";
  }

  if (!digits && hasPlus) {
    return "+";
  }

  return `+${digits}`;
}

export function normalizePhoneForApi(value: string) {
  const raw = value.replace(/[^\d+]/g, "");
  if (raw.startsWith("+")) {
    return raw;
  }
  if (raw.startsWith("8") && raw.length === 11) {
    return `+7${raw.slice(1)}`;
  }
  if (raw.startsWith("7") && raw.length === 11) {
    return `+${raw}`;
  }
  if (raw.startsWith("375")) {
    return `+${raw}`;
  }
  return raw;
}

export function isPhoneReady(value: string) {
  const normalized = normalizePhoneForApi(value);
  return /^\+7\d{10}$/.test(normalized) || /^\+375\d{9}$/.test(normalized);
}
