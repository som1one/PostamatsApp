"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FileCheck2, ShoppingBag } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { PageChrome } from "@/components/PageChrome";
import { PageHeader } from "@/components/PageHeader";
import { RequireAuth } from "@/components/RequireAuth";
import { Surface } from "@/components/Surface";
import {
  createPaymentPreauth,
  createReservation,
  fetchBonusAccount,
  fetchMe,
  fetchMyReservations,
  fetchProduct,
  fetchProductPricing,
  fetchReservation,
} from "@/shared/api/endpoints";
import { writePendingCheckout } from "@/shared/checkout/pending";
import { ApiError } from "@/shared/api/client";
import type {
  AppUser,
  BonusAccount,
  PricingQuote,
  ProductDetail,
  ReservationSummary,
} from "@/shared/api/types";
import {
  BONUS_MINOR_STEP,
  clampBonusInput,
  estimateBonusAccrual,
  maxBonusSpend,
} from "@/shared/bonuses";
import { formatDate, formatMoney, pluralizeRu } from "@/shared/format";

export function CheckoutClient() {
  return (
    <PageChrome>
      <RequireAuth>
        <CheckoutContent />
      </RequireAuth>
    </PageChrome>
  );
}

function CheckoutContent() {
  const params = useSearchParams();
  const router = useRouter();
  const productId = params.get("productId") || "";
  const lockerId = params.get("lockerId") || "";
  const durationType = params.get("durationType") || "day";
  const durationValue = Number(params.get("durationValue") || 1);
  const startAt = params.get("startAt") || "";
  const sourceReservationId = params.get("reservationId") || "";

  const [user, setUser] = useState<AppUser | null>(null);
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [pricing, setPricing] = useState<PricingQuote | null>(null);
  const [reservation, setReservation] = useState<ReservationSummary | null>(null);
  const [bonus, setBonus] = useState<BonusAccount | null>(null);
  const [useBonus, setUseBonus] = useState(false);
  const [bonusInput, setBonusInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [error, setError] = useState("");

  const selectedLocker = useMemo(
    () => product?.availableLockers.find((locker) => locker.lockerId === lockerId),
    [lockerId, product],
  );

  const bonusLimit = useMemo(() => {
    if (!bonus || !pricing) {
      return 0;
    }
    return maxBonusSpend(bonus.balance, pricing.totalAmount, bonus.maxOrderSharePercent);
  }, [bonus, pricing]);

  // Сколько бонусов уйдёт в оплату. Обрезаем по потолку прямо здесь, чтобы
  // итог в карточке всегда совпадал с тем, что примет бэкенд.
  const bonusToSpend = useBonus ? clampBonusInput(Number(bonusInput), bonusLimit) : 0;
  const cardAmount = Math.max((pricing?.totalAmount ?? 0) - bonusToSpend, 0);
  // Возврат считаем от суммы, которая уйдёт картой, — как и на бэкенде.
  const bonusAccrual = bonus ? estimateBonusAccrual(cardAmount, bonus.accrualPercent) : 0;

  const durationLabel = useMemo(() => {
    const forms =
      durationType === "hour"
        ? (["час", "часа", "часов"] as [string, string, string])
        : (["день", "дня", "дней"] as [string, string, string]);
    return `${durationValue} ${pluralizeRu(durationValue, forms)}`;
  }, [durationType, durationValue]);

  useEffect(() => {
    if (!productId || !lockerId) {
      setLoading(false);
      setError("Не выбран товар или постамат.");
      return;
    }

    let active = true;

    Promise.all([
      fetchMe(),
      fetchProduct(productId),
      // С датой выдачи: у товара с ценой по дням недели сумма от неё
      // зависит, и без даты здесь была бы одна цена, а в оплате — другая.
      fetchProductPricing(
        productId,
        lockerId,
        durationType,
        durationValue,
        sourceReservationId || undefined,
        startAt || undefined,
      ),
      // Бонусы не должны блокировать оформление: если счёт не загрузился,
      // клиент просто платит полную сумму картой.
      fetchBonusAccount().catch(() => null),
    ])
      .then(([me, item, price, bonusAccount]) => {
        if (!active) {
          return;
        }
        setUser(me);
        setProduct(item);
        setPricing(price);
        setBonus(bonusAccount);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Не удалось подготовить бронь");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [durationType, durationValue, lockerId, productId, sourceReservationId, startAt]);

  async function handleCheckout() {
    if (!pricing) {
      setError("Не удалось загрузить сумму для оплаты.");
      return;
    }

    setBusy(true);
    setBusyLabel("Оформляем аренду");
    setError("");

    try {
      let currentReservation = reservation;

      // Начало дня выдачи совпадает с московской датой в календаре сервиса.
      const startAtISO = startAt ? new Date(`${startAt}T00:00:00+03:00`).toISOString() : undefined;

      if (!currentReservation) {
        try {
          const created = await createReservation({
            productId,
            lockerId,
            durationType,
            durationValue,
            sourceReservationId: sourceReservationId || undefined,
            startAt: startAtISO,
          });
          currentReservation = await fetchReservation(created.id);
        } catch (err) {
          // У пользователя уже есть активная бронь — переиспользуем её, чтобы
          // не блокировать кнопку "Оплатить" повторным кликом.
          if (err instanceof ApiError && err.code === "ACTIVE_RESERVATION_EXISTS") {
            const existing = await fetchMyReservations();
            const reusable = existing.find((r) =>
              ["created", "awaiting_payment", "payment_authorized"].includes(r.status),
            );
            if (!reusable) {
              throw err;
            }
            currentReservation = await fetchReservation(reusable.id);
          } else {
            throw err;
          }
        }
        setReservation(currentReservation);
      }

      // Создаём платёж в YooKassa и перенаправляем пользователя на оплату.
      setBusyLabel("Переходим к оплате");
      const preauth = await createPaymentPreauth({
        reservationId: currentReservation.id,
        bonusAmount: bonusToSpend || undefined,
      });

      // Сохраняем данные для проверки статуса оплаты при возврате
      writePendingCheckout({
        reservationId: currentReservation.id,
        paymentId: preauth.payment.id,
        userId: user?.id || "",
        createdAt: new Date().toISOString(),
      });

      const confirmationUrl = preauth.confirmation?.confirmationUrl;
      if (confirmationUrl) {
        window.location.assign(confirmationUrl);
      } else {
        // Если URL подтверждения не пришёл — переходим на страницу ожидания
        router.push("/payment/return");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "PAYMENT_ALREADY_EXISTS") {
          // Оплата по этой брони уже прошла — переходим к заказам.
          router.push("/profile/orders");
          return;
        } else if (err.code === "BONUS_AMOUNT_INVALID") {
          // Баланс изменился между загрузкой страницы и оплатой — перечитываем
          // счёт, чтобы клиент увидел актуальный потолок списания.
          setError(
            "Бонусный счёт изменился. Проверьте сумму списания и попробуйте ещё раз.",
          );
          fetchBonusAccount()
            .then(setBonus)
            .catch(() => undefined);
        } else if (err.code === "LOCKER_OFFLINE") {
          setError(
            "Постамат сейчас офлайн. Попробуйте чуть позже — в ночные часы устройство может уходить в режим обслуживания.",
          );
        } else if (err.code === "LOCKER_NOT_BOOKABLE") {
          setError("Аренда недоступна в этом постамате. Выберите другую точку выдачи.");
        } else if (err.code === "LOCKER_NOT_CONFIGURED") {
          setError("Постамат пока не привязан к серверу. Обратитесь в поддержку.");
        } else if (err.code === "ESI_RESERVE_FAILED" || err.code === "ESI_HTTP_ERROR") {
          setError("Не удалось зарезервировать ячейку. Попробуйте ещё раз через минуту.");
        } else {
          setError(err.message || "Не удалось оформить аренду");
        }
      } else {
        setError(err instanceof Error ? err.message : "Не удалось оформить аренду");
      }
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }

  if (loading) {
    return <div className="loader">Готовим бронь</div>;
  }

  if (!productId || !lockerId) {
    return (
      <>
        <PageHeader
          eyebrow="Оформление"
          title="Бронь не собрана"
          subtitle={error || "Откройте товар и выберите постамат перед оформлением."}
        />
        <EmptyState
          icon={<ShoppingBag size={34} />}
          title="Нужен товар и постамат"
          action={
            <Link className="button button-primary" href="/catalog">
              В каталог
            </Link>
          }
        />
      </>
    );
  }

  if (!user && !error) {
    return (
      <>
        <PageHeader
          eyebrow="Оформление"
          title="Не удалось загрузить профиль"
          subtitle="Обновите страницу и попробуйте еще раз."
        />
        <Surface className="detail-panel checkout-verify-panel">
          <div className="alert alert-danger checkout-verify-alert">
            <div>
              <strong>Статус аккаунта пока недоступен</strong>
              <span>Мы не смогли проверить профиль, поэтому бронь пока не продолжаем.</span>
            </div>
          </div>
          <button
            className="button button-secondary checkout-primary-button"
            type="button"
            onClick={() => window.location.reload()}
          >
            Обновить страницу
          </button>
        </Surface>
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHeader
          eyebrow="Оформление"
          title="Оформление недоступно"
          subtitle={error === "PRODUCT_NOT_AVAILABLE" ? "К сожалению, этот товар сейчас недоступен в выбранном постамате." : error}
        />
        <EmptyState
          icon={<ShoppingBag size={34} />}
          title={error === "PRODUCT_NOT_AVAILABLE" ? "Товар закончился" : "Ошибка оформления"}
          action={
            <Link className="button button-primary" href="/catalog">
              Выбрать другой товар
            </Link>
          }
        />
      </>
    );
  }

  if (!user || user.verificationStatus !== "approved") {
    return (
      <>
        <PageHeader
          eyebrow="Бронь"
          title="Подтвердите профиль"
          subtitle="Проверка документов нужна один раз перед первой арендой."
        />
        <Surface className="detail-panel checkout-verify-panel">
          <div className="alert alert-warn checkout-verify-alert">
            <FileCheck2 size={22} />
            <div>
              <strong>Без проверки бронь не выпустить</strong>
              <span>
                Выбранный товар сохранится. После одобрения можно будет сразу вернуться к
                оплате.
              </span>
            </div>
          </div>
          <Link className="button button-primary checkout-primary-button" href="/verification">
            Перейти к проверке
          </Link>
        </Surface>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Оформление"
        title="Подтверждение"
        subtitle={product?.name || "Проверьте детали и переходите к оплате"}
      />

      {error ? <div className="alert alert-danger">{error}</div> : null}

      <div className="checkout-flow">
        <aside className="surface detail-panel checkout-payment-card">
          <div className="checkout-payment-header">
            <p className="eyebrow">К оплате</p>
            <h2 className="section-title">{formatMoney(cardAmount, pricing?.currency)}</h2>
            <p className="checkout-caption">
              Оплата картой. Ячейка на этом шаге не откроется.
            </p>
          </div>

          <div className="summary-list">
            <div className="summary-line">
              <span className="muted">Аренда</span>
              <strong>{formatMoney(pricing?.totalAmount, pricing?.currency)}</strong>
            </div>
            {bonusToSpend > 0 ? (
              <div className="summary-line">
                <span className="muted">Оплата бонусами</span>
                <strong>−{formatMoney(bonusToSpend, pricing?.currency)}</strong>
              </div>
            ) : null}
            <div className="summary-line">
              <span className="muted">К оплате картой</span>
              <strong>{formatMoney(cardAmount, pricing?.currency)}</strong>
            </div>
          </div>

          {/* Блок показываем и при нулевом балансе: списывать нечего, но
              именно здесь клиент решает платить — и должен узнать, что
              часть суммы вернётся бонусами на следующую аренду. */}
          {bonus ? (
            <div className="checkout-bonus">
              {bonusLimit > 0 ? (
                <>
                  <label className="checkout-bonus-toggle">
                    <input
                      type="checkbox"
                      checked={useBonus}
                      onChange={(event) => {
                        const next = event.target.checked;
                        setUseBonus(next);
                        // По умолчанию списываем максимум — за этим сюда и приходят.
                        setBonusInput(next ? String(bonusLimit / BONUS_MINOR_STEP) : "");
                      }}
                    />
                    <span>Списать бонусы</span>
                  </label>
                  {useBonus ? (
                    <label className="field">
                      <span>Сколько списать, ₽</span>
                      <input
                        className="input"
                        type="number"
                        min={0}
                        max={bonusLimit / BONUS_MINOR_STEP}
                        step={1}
                        value={bonusInput}
                        onChange={(event) => setBonusInput(event.target.value)}
                      />
                    </label>
                  ) : null}
                  <p className="checkout-caption">
                    Доступно {formatMoney(bonus.balance, pricing?.currency)}. По этому заказу
                    можно списать до {formatMoney(bonusLimit, pricing?.currency)} —
                    бонусами оплачивается не более {bonus.maxOrderSharePercent}% суммы.
                  </p>
                </>
              ) : (
                <p className="checkout-caption checkout-bonus-empty">
                  <span className="checkout-bonus-title">Оплата бонусами</span>
                  Бонусов на счету пока нет — этот заказ оплачивается картой. Следующий
                  можно будет оплатить бонусами до {bonus.maxOrderSharePercent}% суммы.
                </p>
              )}
              {bonusAccrual > 0 ? (
                <p className="checkout-caption checkout-bonus-accrual">
                  Вернём {formatMoney(bonusAccrual, pricing?.currency)} бонусами после
                  того, как вы вернёте вещь.
                </p>
              ) : null}
            </div>
          ) : null}

          <button
            className="button button-primary checkout-primary-button"
            type="button"
            onClick={handleCheckout}
            disabled={busy}
          >
            {busy
              ? busyLabel || "Подтверждаем"
              : `Оплатить ${formatMoney(cardAmount, pricing?.currency)}`}
          </button>
        </aside>

        <Surface className="detail-panel checkout-summary-card">
          <div className="checkout-summary-header">
            <p className="eyebrow">Проверьте детали</p>
            <h2 className="section-title">{product?.name}</h2>
            <p className="checkout-caption">
              Бронь подтвердим автоматически и сразу переведём вас на оплату.
            </p>
          </div>

          <div className="meta-list checkout-meta-list">
            <div className="meta-line">
              <span>Товар</span>
              <strong>{product?.name}</strong>
            </div>
            <div className="meta-line">
              <span>Постамат</span>
              <strong>{selectedLocker?.name || lockerId}</strong>
            </div>
            <div className="meta-line">
              <span>Адрес</span>
              <strong>{selectedLocker?.address || "Адрес уточняется"}</strong>
            </div>
            <div className="meta-line">
              <span>Срок</span>
              <strong>{durationLabel}</strong>
            </div>
            <div className="meta-line">
              <span>Дата получения</span>
              <strong>{startAt ? formatDate(startAt) : "Как можно скорее"}</strong>
            </div>
          </div>

          <div className="checkout-note">
            {pricing?.pickupBeforeMidnight
              ? "На комплект есть следующая бронь. Заберите его до конца выбранного дня по Москве. Учитывайте часы работы постамата и срок выдачи в заказе."
              : "После оплаты мы закрепим комплект за вами в выбранном постамате и подготовим выдачу."}
          </div>
        </Surface>
      </div>
    </>
  );
}
