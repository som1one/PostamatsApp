"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  CalendarPlus,
  CheckCircle2,
  Clock3,
  ImageIcon,
  Key,
  MapPin,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  XCircle,
  Copy,
  type LucideIcon,
} from "lucide-react";
import { PageChrome } from "@/components/PageChrome";
import { PageHeader } from "@/components/PageHeader";
import { RequireAuth } from "@/components/RequireAuth";
import { StatusPill } from "@/components/StatusPill";
import { Surface } from "@/components/Surface";
import { ApiError } from "@/shared/api/client";
import {
  authorizePaymentDevStub,
  cancelRentalBeforePickup,
  cancelReservation,
  confirmRentalPickup,
  confirmReservation,
  extendRental,
  fetchMyReservations,
  fetchPayment,
  fetchRentalExtensionOptions,
  fetchReservation,
  fetchRental,
  fetchRentals,
  openRentalCell,
  requestRentalReturn,
} from "@/shared/api/endpoints";
import type {
  RentalDetail,
  RentalExtensionOption,
  RentalExtensionOptions,
  RentalListItem,
  ReservationSummary,
  UpcomingReservation,
} from "@/shared/api/types";
import { buildRescheduleProductHref } from "@/shared/checkout/reschedule";
import { formatCountRu, formatDateTime, formatMoney } from "@/shared/format";
import { resolvePublicAssetUrl } from "@/shared/media";
import { canStartRentalReturn, isRentalFinished } from "@/shared/rentalStatus";
import { ReturnFlow } from "./ReturnFlow";
import {
  applyConfirmReturnResult,
  clearReturnDraft,
  getSessionDraftStorage,
  isPast,
  mergeRentalDetailIntoListItem,
  type ConfirmReturnResult,
} from "./returnFlowState";

type OrderData =
  | { type: "reservation"; data: UpcomingReservation; detail?: ReservationSummary | null }
  | { type: "rental"; data: RentalListItem; detail?: RentalDetail };

const DEV_PAYMENT_BYPASS_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_DEV_PAYMENT_BYPASS === "true";

function formatDurationLabel(diffMs: number) {
  const totalMinutes = Math.max(1, Math.ceil(Math.abs(diffMs) / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];

  if (days > 0) {
    parts.push(formatCountRu(days, ["день", "дня", "дней"]));
  }
  if (hours > 0) {
    parts.push(formatCountRu(hours, ["час", "часа", "часов"]));
  }
  if (days === 0 && minutes > 0) {
    parts.push(formatCountRu(minutes, ["минута", "минуты", "минут"]));
  }

  return parts.join(" ");
}

// Дата выдачи хранится как полночь выбранного дня (время пользователь не
// выбирает), поэтому показываем только день — без «00:00».
function formatPickupDayLabel(value?: string | null) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return "сегодня";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export type DeadlineMeta = {
  tone: "warn" | "danger" | "success";
  title: string;
  text: string;
  Icon: LucideIcon;
};

export function computeOrderDeadlineMeta(
  rental: RentalListItem,
  nowMs: number,
): DeadlineMeta | null {
  if (rental.status === "return_in_progress") {
    return {
      tone: "success",
      title: "Возврат уже начат",
      text: "Завершите возврат через открытую ячейку постамата.",
      Icon: CheckCircle2,
    };
  }
  // Завершённые аренды (терминальный статус ИЛИ проставлен actualEndAt) не
  // рисуют deadline-плашку вне зависимости от того, прошло ли плановое
  // окончание. Это закрывает в т.ч. случаи, когда статус ещё не успел
  // прийти к "completed" (отставание webhook'а, ручная админская правка),
  // но фактический возврат уже зафиксирован.
  if (isRentalFinished(rental)) {
    return null;
  }
  if (!rental.plannedEndAt) return null;
  const plannedEndMs = new Date(rental.plannedEndAt).getTime();
  if (Number.isNaN(plannedEndMs)) return null;
  // До фактического забора `plannedEndAt` — предварительный: он посчитан от
  // выбранной клиентом ДАТЫ, то есть от 00:00, и бэкенд перезапишет его
  // вместе с `startsAt` на confirm-pickup. Обратный отсчёт и просрочка здесь
  // врут — сутки пойдут с момента получения PIN. Ср. `getRentalDeadlineMeta`
  // в @/shared/rentalDeadline: логика намеренно одинаковая.
  if (["pickup_ready", "pickup_opened"].includes(rental.status)) {
    const startsMs = rental.startsAt ? new Date(rental.startsAt).getTime() : Number.NaN;
    // Срок аренды = plannedEndAt - startsAt: оба значения бэкенд посчитал
    // согласованно, поэтому разница даёт ровно оплаченную длительность.
    const term = Number.isNaN(startsMs) ? null : formatDurationLabel(plannedEndMs - startsMs);
    const termText = term
      ? `Срок (${term}) отсчитывается с момента, когда вы заберёте товар.`
      : "Срок отсчитывается с момента, когда вы заберёте товар.";
    // Дедлайн забора — жёсткий: по нему шедулер отменяет аренду и возвращает
    // деньги. Без этой строки бронь для клиента исчезала бы без объяснений.
    const pickupExpiresAt = rental.pickupExpiresAt;
    const pickupExpiresMs = pickupExpiresAt ? new Date(pickupExpiresAt).getTime() : Number.NaN;
    if (pickupExpiresAt && !Number.isNaN(pickupExpiresMs)) {
      if (pickupExpiresMs <= nowMs) {
        return {
          tone: "danger",
          title: "Время на получение истекло",
          text: "Бронь вот-вот отменится, деньги вернутся на карту.",
          Icon: AlertTriangle,
        };
      }
      return {
        tone: "warn",
        title: "Аренда начнётся после получения PIN",
        text: `${termText} Забрать нужно до ${formatDateTime(pickupExpiresAt)} — иначе бронь отменится и деньги вернутся.`,
        Icon: Clock3,
      };
    }
    return {
      tone: "warn",
      title: "Аренда начнётся после получения PIN",
      text: termText,
      Icon: Clock3,
    };
  }
  const diffMs = plannedEndMs - nowMs;
  const duration = formatDurationLabel(diffMs);
  if (rental.status === "overdue" || diffMs <= 0) {
    return {
      tone: "danger",
      title: `Просрочено на ${duration}`,
      text: "Стоит оформить возврат как можно скорее.",
      Icon: AlertTriangle,
    };
  }
  if (rental.status === "active") {
    return {
      tone: "warn",
      title: `До возврата: ${duration}`,
      text: `Вернуть до ${formatDateTime(rental.plannedEndAt)}`,
      Icon: Clock3,
    };
  }
  return null;
}

function getReservationCancelMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === "RESERVATION_NOT_CANCELLABLE") {
      return "Эту бронь уже нельзя отменить вручную.";
    }
    if (error.code === "RESERVATION_CANCEL_FAILED") {
      return "Не удалось отменить бронь. Попробуйте ещё раз.";
    }
    if (error.code === "YOOKASSA_CANCEL_FAILED") {
      return "Не удалось отменить платёж в платёжной системе. Попробуйте позже или обратитесь в поддержку.";
    }
  }

  return error instanceof Error ? error.message : "Не удалось отменить бронь";
}

export function OrderDetailClient({ id }: { id: string }) {
  return (
    <PageChrome>
      <RequireAuth>
        <OrderDetailContent id={id} />
      </RequireAuth>
    </PageChrome>
  );
}

function OrderDetailContent({ id }: { id: string }) {
  const router = useRouter();
  const [order, setOrder] = useState<OrderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Подтверждение открытия ячейки: пользователь должен быть рядом с
  // постаматом. Кнопка «Открыть» в подтверждении загорается через 3 с.
  const [openConfirmId, setOpenConfirmId] = useState<string | null>(null);
  const [openCountdown, setOpenCountdown] = useState(0);
  // Dialog for cancelling a paid reservation (payment_authorized)
  const [showRefundDialog, setShowRefundDialog] = useState(false);
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);
  const [pinCopied, setPinCopied] = useState(false);
  // Confirmation dialog before issuing PIN ("Get PIN" flow)
  const [showGetPinDialog, setShowGetPinDialog] = useState(false);
  // Cancel rental before pickup (starts tomorrow+)
  const [showCancelRentalDialog, setShowCancelRentalDialog] = useState(false);
  const [returnRetryVersion, setReturnRetryVersion] = useState(0);
  // ── Продление аренды ───────────────────────────────────────
  const [showExtendDialog, setShowExtendDialog] = useState(false);
  const [extensionOptions, setExtensionOptions] = useState<RentalExtensionOptions | null>(null);
  const [extensionLoading, setExtensionLoading] = useState(false);
  const [extensionError, setExtensionError] = useState("");
  const [selectedExtension, setSelectedExtension] = useState<RentalExtensionOption | null>(null);
  const [extendBusy, setExtendBusy] = useState(false);
  // id платежа продления, оплату которого ждём (после возврата из ЮKassa).
  const [extensionPaymentId, setExtensionPaymentId] = useState<string | null>(null);

  // silent — обновить данные без экрана загрузки: иначе степпер возврата
  // размонтируется посреди съёмки, а квитанция мигнёт.
  const load = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      // Try to find as rental first (has detail endpoint)
      try {
        const rentalDetail = await fetchRental(id);
        // Also get list item for consistent data
        const rentals = await fetchRentals();
        const listItem = rentals.find((r) => r.id === id);
        if (listItem) {
          setOrder({
            type: "rental",
            data: mergeRentalDetailIntoListItem(listItem, rentalDetail),
            detail: rentalDetail,
          });
        } else {
          // Build a minimal list item from detail
          setOrder({
            type: "rental",
            data: {
              id: rentalDetail.id,
              status: rentalDetail.status,
              cancelReason: rentalDetail.cancelReason,
              returnRequest: rentalDetail.returnRequest,
              returnReport: rentalDetail.returnReport,
              startsAt: rentalDetail.startsAt,
              pickupExpiresAt: rentalDetail.pickupExpiresAt,
              plannedEndAt: rentalDetail.plannedEndAt,
              actualEndAt: rentalDetail.actualEndAt,
              product: rentalDetail.product,
              locker: rentalDetail.pickupLocker,
            },
            detail: rentalDetail,
          });
        }
        return;
      } catch {
        // Not a rental, try reservation
        if (silent) {
          // Тихое обновление аренды: сеть мигнула — оставляем то, что уже на экране.
          return;
        }
      }

      const reservations = await fetchMyReservations();
      const reservation = reservations.find((r) => r.id === id);
      if (reservation) {
        let detail: ReservationSummary | null = null;
        try {
          detail = await fetchReservation(id);
        } catch {
          detail = null;
        }
        setOrder({ type: "reservation", data: reservation, detail });
        return;
      }

      setError("Заказ не найден");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить заказ");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const returnCodeExpiresAt = order?.type === "rental" ? order.data.returnRequest?.expiresAt : null;
  useEffect(() => {
    if (!returnCodeExpiresAt) return;
    const remaining = Date.parse(returnCodeExpiresAt) - Date.now();
    if (!Number.isFinite(remaining)) return;
    const timer = window.setTimeout(() => setNowMs(Date.now()), Math.max(0, remaining + 1));
    return () => window.clearTimeout(timer);
  }, [returnCodeExpiresAt]);

  // Обратный отсчёт для кнопки «Открыть» в подтверждении: пока > 0,
  // кнопка остаётся заблокированной, чтобы пользователь успел подойти
  // к ячейке.
  useEffect(() => {
    if (openConfirmId === null || openCountdown <= 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      setOpenCountdown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [openConfirmId, openCountdown]);

  // Возврат из ЮKassa после оплаты продления (?extensionPaymentId=...) и
  // переход из списка заказов с просьбой сразу открыть диалог (?extend=1).
  // window.location вместо useSearchParams — чтобы не оборачивать страницу
  // в Suspense ради одного параметра.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentId = params.get("extensionPaymentId");
    if (paymentId) {
      setExtensionPaymentId(paymentId);
    }
    if (params.get("extend") === "1") {
      setShowExtendDialog(true);
    }
    if (paymentId || params.get("extend")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // Варианты продления загружаются при каждом открытии диалога: потолок
  // по следующей брони мог измениться, пока страница была открыта.
  useEffect(() => {
    if (!showExtendDialog) {
      return;
    }
    let cancelled = false;
    setExtensionLoading(true);
    setExtensionError("");
    setSelectedExtension(null);
    fetchRentalExtensionOptions(id)
      .then((extension) => {
        if (cancelled) return;
        setExtensionOptions(extension);
        setSelectedExtension(extension.options.find((option) => option.available) || null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === "RENTAL_NOT_EXTENDABLE") {
          setExtensionError("Эту аренду сейчас нельзя продлить.");
        } else {
          setExtensionError(
            err instanceof Error ? err.message : "Не удалось загрузить варианты продления",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setExtensionLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showExtendDialog, id]);

  // Ждём подтверждения оплаты продления. Сам GET /payments/{id} на бэке
  // сверяется с ЮKassa и после успешной оплаты сдвигает срок аренды.
  useEffect(() => {
    if (!extensionPaymentId) {
      return;
    }
    let cancelled = false;
    let attempts = 0;
    setMessage("Проверяем оплату продления…");
    setError("");
    const poll = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const payment = await fetchPayment(extensionPaymentId);
        if (cancelled) return;
        if (["authorized", "captured"].includes(payment.status)) {
          setExtensionPaymentId(null);
          setMessage("Оплата прошла — аренда продлена.");
          await load();
          return;
        }
        if (["failed", "cancelled"].includes(payment.status)) {
          setExtensionPaymentId(null);
          setMessage("");
          setError("Оплата продления не прошла. Попробуйте ещё раз.");
          return;
        }
      } catch {
        // Сеть мигнула — следующая попытка через таймаут.
      }
      if (attempts >= 60) {
        setExtensionPaymentId(null);
        setMessage("");
        setError(
          "Не дождались подтверждения оплаты. Если деньги списались, срок продлится автоматически в течение пары минут — обновите страницу.",
        );
        return;
      }
      window.setTimeout(poll, 3000);
    };
    void poll();
    return () => {
      cancelled = true;
    };
  }, [extensionPaymentId, load]);

  async function handleExtend() {
    if (!selectedExtension) return;
    setExtendBusy(true);
    setExtensionError("");
    try {
      const result = await extendRental(id, {
        durationType: selectedExtension.durationType,
        durationValue: selectedExtension.durationValue,
        returnUrl: `${window.location.origin}/profile/orders/${id}`,
      });
      if (DEV_PAYMENT_BYPASS_ENABLED) {
        await authorizePaymentDevStub(result.payment.id);
        setShowExtendDialog(false);
        setMessage(`Аренда продлена до ${formatDateTime(result.extension.newEndAt)}.`);
        await load();
        return;
      }
      const confirmationUrl = result.confirmation?.confirmationUrl;
      if (confirmationUrl) {
        window.location.href = confirmationUrl;
        return;
      }
      setShowExtendDialog(false);
      setExtensionPaymentId(result.payment.id);
    } catch (err) {
      if (err instanceof ApiError && err.code === "EXTENSION_CONFLICT") {
        setExtensionError(
          "Продлить на этот срок нельзя: вещь уже забронирована следующим клиентом. Выберите срок покороче.",
        );
      } else if (err instanceof ApiError && err.code === "PRICE_PLAN_NOT_FOUND") {
        setExtensionError("Для этого срока нет тарифа. Выберите другой вариант.");
      } else if (err instanceof ApiError && err.code === "RENTAL_NOT_EXTENDABLE") {
        setExtensionError("Эту аренду сейчас нельзя продлить.");
      } else {
        setExtensionError(
          err instanceof Error ? err.message : "Не удалось оформить продление",
        );
      }
    } finally {
      setExtendBusy(false);
    }
  }

  async function handleReturn(rentalId: string, retryExpired = false) {
    if (retryExpired && !window.confirm("Товар у вас, а ячейка пуста и закрыта? После подтверждения старый код перестанет действовать.")) {
      return;
    }
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const { return: started } = await requestRentalReturn(rentalId, undefined, retryExpired);
      if (retryExpired) {
        clearReturnDraft(getSessionDraftStorage(), rentalId);
        setReturnRetryVersion((version) => version + 1);
      }
      // Ячейка уже зарезервирована и PIN выдан — показываем степпер сразу, не
      // дожидаясь перечитывания заказа: на слабой сети у постамата оно может
      // не пройти, а опрос степпера догонит статус сам.
      setOrder((current) =>
        current && current.type === "rental" && current.data.id === rentalId
          ? {
              type: "rental",
              data: {
                ...current.data, status: "return_in_progress", cancelReason: null, returnRequest: started,
              },
              detail: current.detail
                ? { ...current.detail, status: "return_in_progress", cancelReason: null, returnRequest: started }
                : current.detail,
            }
          : current,
      );
      // Инструкцию с бэка («…и закройте дверцу») наверх не выводим: дальше ведёт
      // степпер возврата, а дверцу закрывать можно только после фото.
      await load({ silent: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "RETURN_DOOR_OPEN") {
        setError("Закройте пустую ячейку и попробуйте снова. Если товар уже внутри, обратитесь в поддержку.");
        await load({ silent: true });
      } else if (err instanceof ApiError && err.code === "RETURN_REVIEW_REQUIRED") {
        setError("Не удалось подтвердить, что ячейка свободна. Напишите в поддержку для ручного возврата.");
        await load({ silent: true });
      } else if (err instanceof ApiError && err.code === "RETURN_PIN_EXPIRED") {
        setNowMs(Date.now());
        setError("Срок кода истёк. Если товар ещё у вас, получите новый код в заказе.");
      } else if (err instanceof ApiError && err.code === "LOCKER_OFFLINE") {
        setError("Постамат сейчас офлайн. Повторите позже или договоритесь с поддержкой о ручном возврате.");
      } else if (err instanceof ApiError && ["RETURN_CELL_NOT_AVAILABLE", "RETURN_CELL_NOT_OPERABLE"].includes(err.code || "")) {
        setError("Ячейка выдачи сейчас недоступна для возврата. Обратитесь в поддержку.");
      } else if (err instanceof ApiError && err.code === "RETURN_PICKUP_CELL_UNKNOWN") {
        setError("Не удалось определить ячейку выдачи. Обратитесь в поддержку.");
      } else if (
        err instanceof ApiError &&
        (err.code === "RETURN_PIN_SYNC_FAILED" || err.code === "ESI_NOT_CONFIGURED")
      ) {
        // Код не записался в постамат — показывать его нельзя, он не сработает.
        setError("Постамат не принял код возврата. Попробуйте ещё раз через пару минут.");
      } else {
        setError(err instanceof Error ? err.message : "Не удалось начать возврат");
      }
    } finally {
      setBusy(false);
    }
  }

  function startOpenCellConfirm(rentalId: string) {
    setError("");
    setMessage("");
    setOpenConfirmId(rentalId);
    setOpenCountdown(3);
  }

  function cancelOpenCellConfirm() {
    setOpenConfirmId(null);
    setOpenCountdown(0);
  }

  async function handleOpenCell(rentalId: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      // На бэке ждём подтверждения от ESI до 5 секунд, поэтому на этом
      // этапе показываем "идёт открытие". Сообщение об успехе ставим
      // только после реального ответа.
      setMessage("Отправляем команду в постамат…");
      await openRentalCell(rentalId);
      setMessage("Ячейка открыта. Заберите товар.");
      cancelOpenCellConfirm();
      await load();
    } catch (err) {
      // Команда не подтвердилась — гасим промежуточное сообщение, чтобы
      // не оставалось «Отправляем команду…» рядом с ошибкой.
      setMessage("");
      if (err instanceof ApiError) {
        if (err.code === "PICKUP_NOT_YET_AVAILABLE") {
          // Бэкенд может вернуть детализацию (startsAt). Кнопка и так
          // должна была быть disabled — это страховка на гонке часов.
          setError("Ячейку можно открыть только в назначенное время. Обновите страницу через минуту.");
        } else if (err.code === "PICKUP_EXPIRED") {
          setError("Срок получения истёк. Обновите страницу, чтобы проверить статус заказа.");
        } else if (err.code === "LOCKER_OFFLINE") {
          setError(
            "Постамат сейчас офлайн. Попробуйте чуть позже — в ночные часы устройство может уходить в режим обслуживания.",
          );
        } else if (err.code === "LOCKER_NOT_CONFIGURED") {
          setError("Постамат пока не привязан к серверу. Обратитесь в поддержку.");
        } else if (err.code === "CELL_NOT_OPERABLE") {
          setError("Ячейка временно неисправна. Обратитесь в поддержку.");
        } else if (err.code === "LOCKER_OPEN_NOT_CONFIRMED") {
          setError(
            "Команда отправлена, но постамат не подтвердил открытие. Подойдите к ячейке и попробуйте ещё раз через минуту.",
          );
        } else if (err.code === "ESI_OPEN_FAILED") {
          setError("Не удалось открыть ячейку. Попробуйте ещё раз через минуту.");
        } else {
          setError(err.message || "Не удалось открыть ячейку");
        }
      } else {
        setError(err instanceof Error ? err.message : "Не удалось открыть ячейку");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmPickup(rentalId: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await confirmRentalPickup(rentalId);
      setMessage("Аренда началась. PIN-код ниже — введите его на постамате.");
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "PICKUP_NOT_YET_AVAILABLE") {
        setError("Получить PIN можно только в назначенное время. Обновите страницу через минуту.");
      } else if (err instanceof ApiError && err.code === "PICKUP_EXPIRED") {
        setError("Срок получения истёк. Обновите страницу, чтобы проверить статус заказа.");
      } else if (err instanceof ApiError && err.code === "RENTAL_NOT_PICKUP_READY") {
        setError("Не удалось получить PIN. Обновите страницу.");
      } else if (
        err instanceof ApiError &&
        ["LOCKER_OFFLINE", "LOCKER_NOT_CONFIGURED", "PIN_SYNC_FAILED"].includes(err.code ?? "")
      ) {
        // Код не удалось записать в постамат — выдавать его бессмысленно,
        // на клавиатуре он не сработает.
        setError(
          "Постамат сейчас не отвечает, поэтому код выдать нельзя — он бы не подошёл. Попробуйте через минуту или напишите в поддержку.",
        );
      } else {
        setError(err instanceof Error ? err.message : "Не удалось получить PIN");
      }
    } finally {
      setBusy(false);
    }
  }

  // Оплаченная бронь ещё не превращена в аренду (возврат с оплаты не
  // отработал). Дожимаем confirm вручную и уходим на страницу аренды.
  async function handleContinueAfterPayment(reservationId: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const rental = await confirmReservation(reservationId);
      if (!rental) {
        // Вещь ещё занята — аренды с PIN пока нет. Перечитываем бронь,
        // чтобы показать ожидание вместо кнопки.
        await load();
        setBusy(false);
        return;
      }
      router.replace(`/profile/orders/${rental.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "LOCKER_OFFLINE") {
        setError("Постамат сейчас офлайн. Попробуйте чуть позже — бронь сохранится.");
      } else if (err instanceof ApiError && err.code === "RESERVATION_EXPIRED") {
        setError("Срок брони истёк. Оформите аренду заново.");
      } else if (err instanceof ApiError && err.code === "LOCKER_NOT_CONFIGURED") {
        setError("Постамат пока не привязан к серверу. Обратитесь в поддержку.");
      } else {
        setError(err instanceof Error ? err.message : "Не удалось продолжить оформление");
      }
      setBusy(false);
    }
  }

  async function handleCancelRentalBeforePickup(rentalId: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await cancelRentalBeforePickup(rentalId);
      setMessage("Аренда отменена. Средства вернутся тем же способом оплаты.");
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "RENTAL_NOT_CANCELLABLE") {
        setError("Отмена доступна только если аренда начинается завтра или позже.");
      } else if (err instanceof ApiError && err.code === "YOOKASSA_REFUND_FAILED") {
        setError("Не удалось оформить возврат. Попробуйте позже или обратитесь в поддержку.");
      } else {
        setError(err instanceof Error ? err.message : "Не удалось отменить аренду");
      }
    } finally {
      setBusy(false);
    }
  }

  // ── Возврат с фото (ReturnFlow) ─────────────────────────────
  // Опрос во время возврата: статус и отчёт берём из свежего detail.
  const handleReturnDetail = useCallback((rentalDetail: RentalDetail) => {
    setOrder((current) =>
      current && current.type === "rental" && current.data.id === rentalDetail.id
        ? {
            type: "rental",
            data: mergeRentalDetailIntoListItem(current.data, rentalDetail),
            detail: rentalDetail,
          }
        : current,
    );
  }, []);

  // Ответ confirm-return применяем сразу (квитанция на месте степпера), а
  // бонусы и фактическое окончание догружаем тихо.
  const handleReturnConfirmed = useCallback(
    (result: ConfirmReturnResult) => {
      setOrder((current) => {
        if (!current || current.type !== "rental") {
          return current;
        }
        const data = applyConfirmReturnResult(current.data, result);
        return {
          type: "rental",
          data,
          detail: current.detail
            ? {
                ...current.detail,
                status: data.status,
                returnRequest: data.returnRequest,
                returnReport: data.returnReport,
              }
            : current.detail,
        };
      });
      void load({ silent: true });
    },
    [load],
  );

  const refreshReturnSilently = useCallback(() => {
    void load({ silent: true });
  }, [load]);

  // Called when user clicks cancel button
  function handleCancelClick(reservationId: string, status: string) {
    // For paid reservations — show refund dialog first
    if (status === "payment_authorized") {
      setPendingCancelId(reservationId);
      setShowRefundDialog(true);
      return;
    }
    // For unpaid reservations — cancel immediately
    void doCancel(reservationId);
  }

  async function doCancel(reservationId: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await cancelReservation(reservationId);
      setOrder((current) => {
        if (!current || current.type !== "reservation" || current.data.id !== reservationId) {
          return current;
        }

        return {
          type: "reservation",
          detail: current.detail ?? null,
          data: {
            ...current.data,
            status: result.reservation.status,
            cancelledAt: result.reservation.cancelledAt ?? null,
            cancelReason: "cancelled_by_user",
          },
        };
      });
      setMessage("Бронь отменена.");
    } catch (err) {
      setError(getReservationCancelMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function handleRefundConfirm() {
    if (!pendingCancelId) return;
    const id = pendingCancelId;
    setShowRefundDialog(false);
    setPendingCancelId(null);
    void doCancel(id);
  }

  async function handleReschedule() {
    setShowRefundDialog(false);
    setPendingCancelId(null);

    if (!order || order.type !== "reservation") {
      router.push("/catalog");
      return;
    }

    let detail = order.detail ?? null;
    if (!detail) {
      try {
        detail = await fetchReservation(order.data.id);
        setOrder((current) =>
          current && current.type === "reservation" && current.data.id === order.data.id
            ? { ...current, detail }
            : current,
        );
      } catch {
        detail = null;
      }
    }

    const href = detail ? buildRescheduleProductHref(detail) : null;
    router.push(href || `/catalog/${order.data.product.id}`);
  }

  if (loading) {
    return (
      <>
        <PageHeader eyebrow="Заказы" title="Загрузка..." />
        <div className="loader">Загружаем заказ</div>
      </>
    );
  }

  if (!order) {
    return (
      <>
        <PageHeader eyebrow="Заказы" title="Заказ не найден" />
        {error ? <div className="alert alert-danger">{error}</div> : null}
        <Link href="/profile/orders" className="button button-secondary">
          <ArrowLeft size={18} />
          Назад к заказам
        </Link>
      </>
    );
  }

  const isReservation = order.type === "reservation";
  const isPickupScheduled = order.type === "reservation" && Boolean(
    order.data.pickupAt && new Date(order.data.pickupAt).getTime() > nowMs,
  );
  const productName = isReservation
    ? order.detail?.product?.name || order.data.product.name || "Товар"
    : order.data.product.name || "Товар";
  const coverUrl = isReservation
    ? resolvePublicAssetUrl(order.detail?.product?.coverUrl || order.data.product.coverUrl)
    : resolvePublicAssetUrl(order.data.product.coverUrl);
  const status = order.data.status;
  const incidentReturn = !isReservation && status === "incident" && canStartRentalReturn(order.data);
  const expiredReturn = !isReservation && (
    (status === "return_in_progress" && isPast(order.data.returnRequest?.expiresAt, nowMs))
    || (incidentReturn && order.data.cancelReason === "return_timeout")
  );
  const returnUnderReview = !isReservation && status === "return_in_progress" && order.detail && !order.detail.returnRequest;

  return (
    <>
      <PageHeader
        eyebrow="Заказы"
        title={productName}
        actions={<StatusPill status={status} />}
      />

      <Link href="/profile/orders" className="button button-secondary" style={{ marginBottom: 18 }}>
        <ArrowLeft size={18} />
        Назад к заказам
      </Link>

      {message ? <div className="alert">{message}</div> : null}
      {error ? <div className="alert alert-danger">{error}</div> : null}

      <div className="order-detail-layout">
        {/* Main info panel */}
        <Surface className="detail-panel order-detail-card">
          {incidentReturn || expiredReturn || returnUnderReview ? (
            <section className="rental-deadline rental-deadline-warn">
              <Clock3 size={18} aria-hidden="true" />
              <div>
                <strong>{expiredReturn ? "Срок кода возврата истёк" : "Возврат не подтверждён"}</strong>
                <p>{incidentReturn || expiredReturn
                  ? "Если товар у вас, получите новый код у постамата. Если уже положили товар в ячейку, напишите в поддержку для подтверждения возврата."
                  : "Статус обновится после проверки ячейки."}</p>
                {incidentReturn || expiredReturn ? (
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => handleReturn(order.data.id, true)}
                  >
                    {incidentReturn ? "Оформить возврат" : "Получить новый код"}
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}
          {!isReservation ? (
            <ReturnFlow
              key={`${order.data.id}-${returnRetryVersion}`}
              rental={order.data}
              detail={order.detail}
              onDetail={handleReturnDetail}
              onConfirmed={handleReturnConfirmed}
              onRefresh={refreshReturnSilently}
            />
          ) : null}

          <div className="product-cover" style={{ borderRadius: 16, maxHeight: 320 }}>
            {coverUrl ? (
              <img src={coverUrl || undefined} alt={productName} />
            ) : (
              <ImageIcon size={44} color="#dd362d" />
            )}
          </div>

          <div className="meta-list">
            {isReservation ? (
              <>
                <div className="meta-line">
                  <span>Постамат</span>
                  <strong>{order.data.locker.name || "—"}</strong>
                </div>
                <div className="meta-line">
                  <span>Адрес</span>
                  <strong>{order.data.locker.address || "—"}</strong>
                </div>
                {order.data.pickupAt ? (
                  <div className="meta-line">
                    <span>Получение</span>
                    <strong>
                      {(() => {
                        const label = formatPickupDayLabel(order.data.pickupAt);
                        return label === "сегодня" ? "Сегодня" : label || "—";
                      })()}
                    </strong>
                  </div>
                ) : null}
                <div className="meta-line">
                  <span>{order.data.status === "payment_authorized" ? "Бронь активна до" : "Оплатить до"}</span>
                  <strong>{formatDateTime(order.data.expiresAt)}</strong>
                </div>
                {order.data.cancelledAt ? (
                  <div className="meta-line">
                    <span>Отменена</span>
                    <strong>{formatDateTime(order.data.cancelledAt)}</strong>
                  </div>
                ) : null}
                {order.data.status === "cancelled" ? (
                  <div className="rental-deadline rental-deadline-success">
                    <CheckCircle2 size={16} />
                    <div>
                      <strong>Бронь отменена</strong>
                      <span>Постамат и товар больше не зарезервированы за вами.</span>
                    </div>
                  </div>
                ) : (
                  (() => {
                  const expiresMs = new Date(order.data.expiresAt).getTime();
                  const diffMs = expiresMs - nowMs;
                  if (Number.isNaN(expiresMs)) return null;
                  const duration = formatDurationLabel(diffMs);
                  if (diffMs <= 0) {
                    return (
                      <div className="rental-deadline rental-deadline-danger">
                        <AlertTriangle size={16} />
                        <div>
                          <strong>Бронь истекла {duration} назад</strong>
                          <span>Эта бронь уже недоступна для выдачи.</span>
                        </div>
                      </div>
                    );
                  }
                  if (order.data.status === "payment_authorized") {
                    const pickupLabel = formatPickupDayLabel(order.data.pickupAt);
                    return (
                      <div className="rental-deadline rental-deadline-success">
                        <CheckCircle2 size={16} />
                        <div>
                          <strong>Оплата подтверждена</strong>
                          <span>
                            {isPickupScheduled && pickupLabel
                              ? `Получение запланировано на ${pickupLabel}. PIN-код появится в день выдачи.`
                              : order.data.waitingForUnit
                              ? pickupLabel && pickupLabel !== "сегодня"
                                ? `Получение запланировано на ${pickupLabel}. PIN-код появится, когда вещь вернётся в постамат.`
                                : "PIN-код появится, как только вещь вернётся в постамат."
                              : pickupLabel === "сегодня"
                                ? "Получение сегодня — нажмите «Перейти к получению» ниже."
                                : pickupLabel
                                  ? `Получение запланировано на ${pickupLabel}.`
                                  : `Бронь активна до ${formatDateTime(order.data.expiresAt)}.`}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div className="rental-deadline rental-deadline-warn">
                      <Clock3 size={16} />
                      <div>
                        <strong>До отмены брони: {duration}</strong>
                        <span>Оплатите до {formatDateTime(order.data.expiresAt)}.</span>
                      </div>
                    </div>
                  );
                  })()
                )}
              </>
            ) : (
              <>
                <div className="meta-line">
                  <span>Постамат</span>
                  <strong>{order.data.locker.name || "—"}</strong>
                </div>
                {order.detail?.pickupLocker?.address ? (
                  <div className="meta-line">
                    <span>Адрес</span>
                    <strong>{order.detail.pickupLocker.address}</strong>
                  </div>
                ) : null}
                {order.detail?.pickupCell?.label ? (
                  <div className="meta-line">
                    <span>Ячейка выдачи и возврата</span>
                    <strong>{order.detail.pickupCell.label}</strong>
                  </div>
                ) : null}
                {order.detail?.startsAt && ["active", "overdue", "incident", "return_in_progress", "completed", "cancelled"].includes(order.data.status) ? (
                  <div className="meta-line">
                    <span>Начало аренды</span>
                    <strong>{formatDateTime(order.detail.startsAt)}</strong>
                  </div>
                ) : (
                  <div className="meta-line">
                    <span>Начало аренды</span>
                    <strong>{order.detail?.startsAt
                      ? new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(order.detail.startsAt))
                      : "—"
                    }</strong>
                  </div>
                )}
                <div className="meta-line">
                  <span>Плановое окончание</span>
                  <strong>{["active", "overdue", "incident", "return_in_progress", "completed"].includes(order.data.status)
                    ? formatDateTime(order.data.plannedEndAt)
                    : order.data.plannedEndAt
                      ? new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(order.data.plannedEndAt))
                      : "—"
                  }</strong>
                </div>
                {order.data.actualEndAt ? (
                  <div className="meta-line">
                    <span>Фактическое окончание</span>
                    <strong>{formatDateTime(order.data.actualEndAt)}</strong>
                  </div>
                ) : null}
                {order.detail?.paymentSummary?.bonusSpent ? (
                  <div className="meta-line">
                    <span>Оплачено бонусами</span>
                    <strong>
                      {formatMoney(
                        order.detail.paymentSummary.bonusSpent,
                        order.detail.paymentSummary.currency,
                      )}
                    </strong>
                  </div>
                ) : null}
                {order.detail?.paymentSummary?.bonusAccrued ? (
                  <div className="meta-line">
                    <span>Начислено бонусов</span>
                    <strong>
                      +
                      {formatMoney(
                        order.detail.paymentSummary.bonusAccrued,
                        order.detail.paymentSummary.currency,
                      )}
                    </strong>
                  </div>
                ) : null}
                {(() => {
                  const meta = computeOrderDeadlineMeta(order.data, nowMs);
                  // Во время возврата всё сказано в степпере — плашка только дублирует.
                  if (!meta || order.data.status === "return_in_progress") return null;
                  return (
                    <div className={`rental-deadline rental-deadline-${meta.tone}`}>
                      <meta.Icon size={16} />
                      <div>
                        <strong>{meta.title}</strong>
                        <span>{meta.text}</span>
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>

          {/* Action buttons — inline in main panel */}
          <div className="detail-actions">
            {/* Get PIN button before pickup — confirms the user is at the locker */}
            {!isReservation && order.data.status === "pickup_ready" ? (() => {
              const startsAtStr = order.detail?.startsAt;
              const startsAtMs = startsAtStr ? new Date(startsAtStr).getTime() : 0;
              // Окно доступа открывается за 1 час до starts_at — то же
              // условие, что и на бэке.
              const PICKUP_LEAD_GRACE_MS = 60 * 60 * 1000;
              const tooEarly = startsAtMs > 0 && Date.now() < startsAtMs - PICKUP_LEAD_GRACE_MS;
              const dateLabel = startsAtStr
                ? new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" }).format(new Date(startsAtStr))
                : "";
              return (
                <>
                  <p className="muted detail-actions-hint">
                    {tooEarly
                      ? `Получение запланировано на ${dateLabel}. Получить PIN-код можно будет в этот день.`
                      : "Когда подойдёте к постамату, нажмите «Получить PIN». После этого начнётся аренда."}
                  </p>
                  <button
                    className="button button-primary"
                    type="button"
                    disabled={busy || tooEarly}
                    onClick={() => setShowGetPinDialog(true)}
                  >
                    <PackageCheck size={18} />
                    Получить PIN
                  </button>
                  {/* Cancel allowed only if starts_at is tomorrow or later */}
                  {startsAtMs > 0 && new Date(startsAtMs).toDateString() !== new Date().toDateString() ? (
                    <button
                      className="button button-ghost"
                      type="button"
                      disabled={busy}
                      onClick={() => setShowCancelRentalDialog(true)}
                    >
                      <XCircle size={18} />
                      Отменить
                    </button>
                  ) : null}
                </>
              );
            })() : null}

            {/* PIN shown after pickup confirmation (rental is active) */}
            {!isReservation &&
              ["pickup_opened", "active", "overdue"].includes(order.data.status) &&
              order.detail?.pickupPin ? (
              <>
                <p className="muted detail-actions-hint">
                  Введите PIN-код на клавиатуре постамата, чтобы открыть ячейку.
                </p>
                <div className="pickup-pin-display" style={{ padding: "16px", backgroundColor: "#f0fdf4", borderRadius: "12px", border: "1px solid #bbf7d0", textAlign: "center", marginBottom: "16px" }}>
                  <div style={{ fontSize: "13px", color: "#166534", marginBottom: "4px" }}>{pinCopied ? "Скопировано ✓" : "Ваш PIN-код:"}</div>
                  <div style={{ fontSize: "32px", fontWeight: "bold", fontFamily: "monospace", color: "#15803d", display: "inline-flex", alignItems: "center", gap: "12px" }}>
                    {order.detail.pickupPin}
                    <button
                      type="button"
                      className="button button-ghost button-sm"
                      style={{ padding: "6px", minHeight: "unset", minWidth: "unset", borderRadius: "8px", color: "#15803d" }}
                      onClick={() => {
                        navigator.clipboard.writeText(order.detail!.pickupPin!);
                        setPinCopied(true);
                        setTimeout(() => setPinCopied(false), 2000);
                      }}
                      title="Скопировать PIN-код"
                    >
                      <Copy size={20} />
                    </button>
                  </div>
                </div>
              </>
            ) : null}

            {/* Continue to pickup: paid reservation not yet converted into a rental */}
            {isReservation &&
            order.data.status === "payment_authorized" &&
            !isPickupScheduled &&
            order.data.waitingForUnit ? (
              <p className="muted detail-actions-hint">
                Оплата прошла. Вещь сейчас у другого клиента или на проверке после
                возврата — как только она освободится, здесь появится PIN-код. Если
                она не успеет освободиться в день получения, бронь отменится, а деньги
                вернутся.
              </p>
            ) : null}
            {isReservation &&
            order.data.status === "payment_authorized" &&
            !isPickupScheduled &&
            !order.data.waitingForUnit ? (
              <>
                <p className="muted detail-actions-hint">
                  Оплата прошла. Нажмите «Перейти к получению» — заказ откроется с
                  кнопкой получения PIN-кода.
                </p>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={busy}
                  onClick={() => handleContinueAfterPayment(order.data.id)}
                >
                  <PackageCheck size={18} />
                  {busy ? "Оформляем…" : "Перейти к получению"}
                </button>
              </>
            ) : null}

            {/* Reschedule button for paid reservation */}
            {isReservation && order.data.status === "payment_authorized" ? (
              <button
                className="button button-secondary"
                type="button"
                disabled={busy}
                onClick={handleReschedule}
              >
                <ArrowLeftRight size={18} />
                Перенести
              </button>
            ) : null}

            {/* Cancel reservation */}
            {isReservation &&
              ["created", "awaiting_payment", "payment_authorized"].includes(order.data.status) ? (
              <button
                className="button button-secondary"
                type="button"
                disabled={busy}
                onClick={() => handleCancelClick(order.data.id, order.data.status)}
              >
                <XCircle size={18} />
                Отменить
              </button>
            ) : null}

            {/* Extend rental — после показа PIN, рядом с возвратом. Ячейку
                постамата продление не открывает: вещь остаётся у клиента. */}
            {!isReservation && ["active", "overdue"].includes(order.data.status) ? (
              <button
                className="button button-primary"
                type="button"
                disabled={busy || extendBusy}
                onClick={() => setShowExtendDialog(true)}
              >
                <CalendarPlus size={18} />
                Продлить аренду
              </button>
            ) : null}

            {/* Return rental */}
            {!isReservation && ["active", "overdue"].includes(order.data.status) ? (
              <button
                className="button button-secondary"
                type="button"
                disabled={busy}
                onClick={() => handleReturn(order.data.id)}
              >
                <RotateCcw size={18} />
                Оформить возврат
              </button>
            ) : null}

            {/* Cancelled due to pickup expired */}
            {!isReservation &&
              order.data.status === "cancelled" &&
              order.data.cancelReason === "pickup_expired" ? (
              <div className="rental-deadline rental-deadline-warn">
                <RefreshCw size={16} />
                <div>
                  <strong>Время получения истекло</strong>
                  <span>
                    Вы не забрали товар вовремя, бронь отменена — деньги вернутся на карту.
                    Хотите выбрать другой?{" "}
                    <Link href="/catalog" className="link">
                      Перейти в каталог
                    </Link>
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </Surface>
      </div>

      {/* Extend rental dialog: выбор срока → оплата ЮKassa. Срок сдвинется
          после подтверждения оплаты; постамат в этом флоу не участвует. */}
      {showExtendDialog ? (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-icon">
              <CalendarPlus size={28} />
            </div>
            <h2 className="modal-title">Продлить аренду</h2>
            {extensionLoading ? (
              <p className="modal-text">Загружаем варианты…</p>
            ) : extensionOptions && extensionOptions.options.length > 0 ? (
              <>
                <p className="modal-text">
                  Выбранный срок добавится к текущему окончанию аренды. Вещь остаётся у
                  вас — идти к постамату не нужно.
                </p>
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    margin: "12px 0",
                    textAlign: "left",
                  }}
                >
                  {extensionOptions.options.map((option) => {
                    const key = `${option.durationType}-${option.durationValue}`;
                    const selected =
                      selectedExtension?.durationType === option.durationType &&
                      selectedExtension?.durationValue === option.durationValue;
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={!option.available || extendBusy}
                        onClick={() => setSelectedExtension(option)}
                        style={{
                          padding: "10px 14px",
                          borderRadius: 12,
                          border: selected
                            ? "2px solid var(--primary, #c40404)"
                            : "1px solid var(--border, #e2e2e2)",
                          background: "transparent",
                          opacity: option.available ? 1 : 0.45,
                          cursor: option.available ? "pointer" : "not-allowed",
                          textAlign: "left",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "baseline",
                          gap: 12,
                        }}
                      >
                        <span>
                          <strong>{option.name || `${option.durationValue} ${option.durationType}`}</strong>
                          <span className="muted small" style={{ display: "block" }}>
                            {option.available
                              ? `до ${formatDateTime(option.newEndAt)}`
                              : "занято следующей бронью"}
                          </span>
                        </span>
                        <strong style={{ whiteSpace: "nowrap" }}>
                          {formatMoney(option.amount, option.currency)}
                        </strong>
                      </button>
                    );
                  })}
                </div>
                {extensionOptions.maxEndAt &&
                extensionOptions.options.some((option) => !option.available) ? (
                  <p className="muted small">
                    Продлить можно максимум до {formatDateTime(extensionOptions.maxEndAt)} —
                    дальше вещь уже забронирована следующим клиентом.
                  </p>
                ) : null}
              </>
            ) : (
              <p className="modal-text">Вариантов продления сейчас нет.</p>
            )}
            {extensionError ? (
              <p className="modal-text" style={{ color: "var(--danger, #dd362d)" }}>
                {extensionError}
              </p>
            ) : null}
            <div className="modal-actions">
              <div className="modal-actions-row">
                <button
                  className="button button-primary"
                  type="button"
                  style={{ width: "100%" }}
                  disabled={extendBusy || extensionLoading || !selectedExtension}
                  onClick={handleExtend}
                >
                  {extendBusy
                    ? "Оформляем…"
                    : selectedExtension
                      ? `Оплатить ${formatMoney(selectedExtension.amount, selectedExtension.currency)}`
                      : "Оплатить"}
                </button>
              </div>
              <div className="modal-back">
                <button
                  type="button"
                  onClick={() => {
                    setShowExtendDialog(false);
                    setExtensionError("");
                  }}
                >
                  Отмена
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Get PIN confirmation modal — confirms the user is at the locker */}
      {showGetPinDialog ? (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-icon">
              <PackageCheck size={28} />
            </div>
            <h2 className="modal-title">Вы у постамата?</h2>
            <p className="modal-text">
              Нажмите «Да, я у постамата», чтобы получить PIN-код. После этого начнётся аренда.
            </p>
            <div className="modal-actions">
              <div className="modal-actions-row">
                <button
                  className="button button-primary"
                  type="button"
                  style={{ width: "100%" }}
                  disabled={busy}
                  onClick={async () => {
                    setShowGetPinDialog(false);
                    if (order?.data?.id) {
                      await handleConfirmPickup(order.data.id);
                    }
                  }}
                >
                  {busy ? "Получаем PIN" : "Да, я у постамата"}
                </button>
              </div>
              <div className="modal-back">
                <button
                  type="button"
                  onClick={() => setShowGetPinDialog(false)}
                >
                  Отмена
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Cancel rental before pickup modal (starts tomorrow+) */}
      {showCancelRentalDialog ? (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-icon">
              <XCircle size={28} />
            </div>
            <h2 className="modal-title">Отменить аренду?</h2>
            <p className="modal-text">
              Вы точно хотите отменить? Средства вернутся на карту тем же способом оплаты.
            </p>
            <div className="modal-actions">
              <div className="modal-actions-row">
                <button
                  className="button button-primary"
                  type="button"
                  style={{ width: "100%" }}
                  disabled={busy}
                  onClick={async () => {
                    setShowCancelRentalDialog(false);
                    if (order?.data?.id) {
                      await handleCancelRentalBeforePickup(order.data.id);
                    }
                  }}
                >
                  {busy ? "Отменяем…" : "Да, отменить"}
                </button>
              </div>
              <div className="modal-back">
                <button
                  type="button"
                  onClick={() => setShowCancelRentalDialog(false)}
                >
                  Назад
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Refund confirmation modal (for payment_authorized reservations) */}
      {showRefundDialog ? (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-icon">
              <XCircle size={28} />
            </div>
            <h2 className="modal-title">Отменить бронь?</h2>
            <p className="modal-text">
              Вы уверены, что хотите отменить? Средства вернутся на карту. Вы можете перенести запись на другое время.
            </p>
            <div className="modal-actions">
              <div className="modal-actions-row">
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={handleReschedule}
                >
                  <ArrowLeftRight size={16} />
                  Перенести запись
                </button>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={busy}
                  onClick={handleRefundConfirm}
                >
                  {busy ? "Отменяем" : "Да, отменить"}
                </button>
              </div>
              <div className="modal-back">
                <button
                  type="button"
                  onClick={() => { setShowRefundDialog(false); setPendingCancelId(null); }}
                >
                  Назад
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
