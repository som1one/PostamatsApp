import { requestEnvelope, requestJson, requestWithAuth } from "./client";
import type {
  AppUser,
  BonusAccount,
  CaptchaChallenge,
  City,
  ConfirmCodeResponse,
  FeaturedProduct,
  Locker,
  LockerAvailabilityItem,
  PaymentSummary,
  PreauthResponse,
  PresignUploadResponse,
  PricingQuote,
  ProductDetail,
  ProductListItem,
  RentalDetail,
  RentalExtensionOptions,
  RentalExtensionStart,
  RentalListItem,
  RequestCodeResponse,
  ReservationQuote,
  ReservationSummary,
  ReturnReport,
  UpcomingReservation,
  VerificationState,
  VisitorGeo,
} from "./types";

export async function requestCode(phone: string) {
  return requestJson<RequestCodeResponse>("/auth/request-code", {
    method: "POST",
    body: { phone },
  });
}

export async function confirmCode(verificationSessionId: string, code: string) {
  return requestJson<ConfirmCodeResponse>("/auth/confirm-code", {
    method: "POST",
    body: { verificationSessionId, code },
  });
}

// DEV: Instant login without SMS
export async function devLogin(phone: string) {
  return requestJson<ConfirmCodeResponse>("/auth/dev-login", {
    method: "POST",
    body: { phone },
  });
}

export async function logoutSession() {
  return requestWithAuth<{ message: string }>("/auth/logout", {
    method: "POST",
  });
}

export async function fetchMe() {
  const payload = await requestWithAuth<{ user: AppUser }>("/me");
  return payload.user;
}

export async function updateMe(payload: Partial<AppUser>) {
  const data = await requestWithAuth<{ user: AppUser }>("/me", {
    method: "PATCH",
    body: payload,
  });
  return data.user;
}

export async function fetchVerification() {
  const payload = await requestWithAuth<{ verification: VerificationState }>(
    "/me/verification",
  );
  return payload.verification;
}

export async function createVerification(payload: {
  firstName: string;
  lastName: string;
  birthDate: string;
  documentType: string;
  documentName?: string;
  documentNumber: string;
  documentIssueDate?: string;
  documentExpiryDate?: string;
  files: Array<{ fileKey: string; kind: "document_front" | "document_back" | "selfie" }>;
}) {
  const data = await requestWithAuth<{ verification: VerificationState }>(
    "/me/verification",
    {
      method: "POST",
      body: payload,
    },
  );
  return data.verification;
}

export async function deleteVerification(documentNumber: string) {
  const data = await requestWithAuth<{ verification: VerificationState }>(
    "/me/verification",
    {
      method: "DELETE",
      body: { documentNumber },
    },
  );
  return data.verification;
}

export async function presignUpload(payload: {
  fileName: string;
  mimeType: string;
  fileSize: number;
  kind: string;
}) {
  return requestWithAuth<PresignUploadResponse>("/uploads/presign", {
    method: "POST",
    body: payload,
  });
}

export async function presignPublicUpload(payload: {
  fileName: string;
  mimeType: string;
  fileSize: number;
  kind: string;
}) {
  return requestJson<PresignUploadResponse>("/uploads/presign", {
    method: "POST",
    body: payload,
  });
}

/** Картинка-капча для формы обратной связи (одна картинка — одна отправка). */
export async function fetchCaptcha() {
  return requestJson<CaptchaChallenge>("/api/captcha");
}

/**
 * Обращения с сайта и из приложения складываются в один раздел админки
 * «Обратная связь», и в карточке видно, откуда пришло. Источник проставляем
 * здесь, чтобы ни одна форма не забыла его передать.
 */
const FEEDBACK_SOURCE = "web";

export async function submitFeedback(payload: {
  name: string;
  email: string;
  message: string;
  referenceUrl?: string | null;
  photoId?: string | null;
  captchaToken: string;
  captchaAnswer: string;
}) {
  return requestJson<{ id: string }>("/api/feedback", {
    method: "POST",
    body: { ...payload, source: FEEDBACK_SOURCE },
  });
}

export async function submitFranchiseLead(payload: {
  name: string;
  phone: string;
  city?: string | null;
  comment?: string | null;
}) {
  return requestJson<{ delivered: number; id: string }>("/api/franchise/leads", {
    method: "POST",
    body: { ...payload, source: FEEDBACK_SOURCE },
  });
}

export async function fetchCities() {
  const payload = await requestJson<{ cities: City[] }>("/cities/");
  return payload.cities;
}

export async function fetchPublicStats() {
  const payload = await requestJson<{ stats: { users: number } }>("/public/stats");
  return payload.stats;
}

export async function fetchLockers(cityId?: string) {
  const params = new URLSearchParams();
  if (cityId) {
    params.set("cityId", cityId);
  }
  const query = params.toString() ? `?${params.toString()}` : "";
  const payload = await requestJson<{ lockers: Locker[] }>(`/lockers/${query}`);
  return payload.lockers;
}

async function fetchLockersPage(params?: {
  cityId?: string;
  page?: number;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (params?.cityId) {
    query.set("cityId", params.cityId);
  }
  if (params?.page) {
    query.set("page", String(params.page));
  }
  if (params?.limit) {
    query.set("limit", String(params.limit));
  }
  const qs = query.toString() ? `?${query.toString()}` : "";
  const payload = await requestEnvelope<{ lockers: Locker[] }>(`/lockers/${qs}`);
  return {
    lockers: payload.data.lockers,
    total: payload.meta?.total ?? payload.data.lockers.length,
  };
}

export async function fetchAllLockers(cityId?: string) {
  const pageSize = 100;
  const items: Locker[] = [];
  let page = 1;
  let total = 0;

  do {
    const response = await fetchLockersPage({ cityId, page, limit: pageSize });
    items.push(...response.lockers);
    total = response.total;
    if (!response.lockers.length) {
      break;
    }
    page += 1;
  } while (items.length < total);

  return items;
}

export async function fetchLockerAvailability(lockerId: string) {
  const payload = await requestJson<{
    lockerId: string;
    status: string;
    items: LockerAvailabilityItem[];
  }>(`/lockers/${lockerId}/availability`);
  return payload.items;
}

export async function fetchProducts(params?: {
  cityId?: string;
  lockerId?: string;
  categoryId?: string;
  search?: string;
  availableOnly?: boolean;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (params?.cityId) {
    query.set("cityId", params.cityId);
  }
  if (params?.lockerId) {
    query.set("lockerId", params.lockerId);
  }
  if (params?.categoryId) {
    query.set("categoryId", params.categoryId);
  }
  if (params?.search) {
    query.set("search", params.search);
  }
  if (params?.limit) {
    query.set("limit", String(params.limit));
  }
  query.set("availableOnly", params?.availableOnly === false ? "false" : "true");
  const qs = query.toString() ? `?${query.toString()}` : "";
  const payload = await requestJson<{ products: ProductListItem[] }>(`/products${qs}`);
  return payload.products;
}

export async function fetchFeaturedProduct(cityId?: string) {
  const query = cityId ? `?cityId=${encodeURIComponent(cityId)}` : "";
  return requestJson<FeaturedProduct>(`/products/featured${query}`);
}

export async function fetchProduct(productId: string, cityId?: string, reservationId?: string) {
  const params = new URLSearchParams();
  if (cityId) {
    params.set("cityId", cityId);
  }
  if (reservationId) {
    params.set("reservationId", reservationId);
  }
  const query = params.toString() ? `?${params.toString()}` : "";
  const request = reservationId ? requestWithAuth : requestJson;
  const payload = await request<{ product: ProductDetail }>(
    `/products/${productId}${query}`,
  );
  return payload.product;
}

export async function resolveProductBySlugOrId(
  productRef: string,
  cityId?: string,
  reservationId?: string,
) {
  try {
    return await fetchProduct(productRef, cityId, reservationId);
  } catch (error) {
    if (productRef.length > 20 && /^[0-9a-f-]+$/i.test(productRef)) {
      throw error;
    }
  }

  const products = await fetchProducts({
    cityId,
    search: productRef,
    availableOnly: false,
    limit: 100,
  });
  const item =
    products.find((product) => product.slug === productRef) ??
    products.find((product) => product.id === productRef) ??
    products[0];

  if (!item) {
    return fetchProduct(productRef, cityId, reservationId);
  }

  return fetchProduct(item.id, cityId, reservationId);
}

export async function fetchProductPricing(
  productId: string,
  lockerId: string,
  durationType = "day",
  durationValue = 1,
  reservationId?: string,
  startDate?: string,
) {
  const params = new URLSearchParams({
    lockerId,
    durationType,
    durationValue: String(durationValue),
  });
  if (reservationId) {
    params.set("reservationId", reservationId);
  }
  // Дата выдачи YYYY-MM-DD: от неё бэк считает наценку по дням недели.
  if (startDate) {
    params.set("startDate", startDate);
  }
  const request = reservationId ? requestWithAuth : requestJson;
  return request<PricingQuote>(
    `/products/${productId}/pricing?${params.toString()}`,
  );
}

export async function fetchProductBusyDates(
  productId: string,
  lockerId?: string,
  reservationId?: string,
): Promise<{ busyDates: string[]; maxRentalDaysByStartDate: Record<string, number> }> {
  const params = new URLSearchParams();
  if (lockerId) {
    params.set("lockerId", lockerId);
  }
  if (reservationId) {
    params.set("reservationId", reservationId);
  }
  const qs = params.toString();
  const data = await requestJson<{ busyDates: string[]; maxRentalDaysByStartDate?: Record<string, number> }>(
    `/products/${productId}/busy-dates${qs ? `?${qs}` : ""}`,
  );
  return { busyDates: data.busyDates, maxRentalDaysByStartDate: data.maxRentalDaysByStartDate ?? {} };
}

export async function createReservationQuote(payload: {
  productId: string;
  lockerId: string;
  durationType: string;
  durationValue: number;
}) {
  const data = await requestWithAuth<{ quote: ReservationQuote }>("/reservations/quote", {
    method: "POST",
    body: payload,
  });
  return data.quote;
}

export async function createReservation(payload: {
  productId: string;
  lockerId: string;
  durationType: string;
  durationValue: number;
  sourceReservationId?: string;
  startAt?: string;
}) {
  const data = await requestWithAuth<{ reservation: ReservationSummary }>(
    "/reservations",
    {
      method: "POST",
      body: payload,
    },
  );
  return data.reservation;
}

export async function fetchReservation(reservationId: string) {
  const data = await requestWithAuth<{ reservation: ReservationSummary }>(
    `/reservations/${reservationId}`,
  );
  return data.reservation;
}

export async function createPaymentPreauth(payload: {
  reservationId: string;
  returnUrl?: string;
  /** Сколько бонусов списать в счёт заказа, в минорных единицах. */
  bonusAmount?: number;
}) {
  return requestWithAuth<PreauthResponse>("/payments/preauth", {
    method: "POST",
    body: payload,
  });
}

export async function fetchBonusAccount() {
  return requestWithAuth<BonusAccount>("/me/bonuses");
}

export async function fetchPayment(paymentId: string) {
  const data = await requestWithAuth<{ payment: PaymentSummary }>(
    `/payments/${paymentId}`,
  );
  return data.payment;
}

export async function authorizePaymentDevStub(paymentId: string) {
  const data = await requestWithAuth<{ payment: PaymentSummary }>(
    `/payments/${paymentId}/authorize-dev-stub`,
    {
      method: "POST",
    },
  );
  return data.payment;
}

/**
 * Превращает оплаченную бронь в аренду. Возвращает `null`, если вещь ещё
 * занята (на руках у другого клиента или на проверке после возврата): бронь
 * остаётся оплаченной, а аренду с PIN бэкенд создаст сам, когда вещь
 * освободится.
 */
export async function confirmReservation(
  reservationId: string,
  paymentId?: string,
  startAt?: string,
) {
  const body: Record<string, unknown> = {};
  if (paymentId) body.paymentId = paymentId;
  if (startAt) body.startAt = startAt;
  const data = await requestWithAuth<{
    rental: {
      id: string;
      status: string;
      pickupPin: string;
      pickupLockerId: string;
      plannedEndAt: string;
    } | null;
  }>(`/reservations/${reservationId}/confirm`, {
    method: "POST",
    body,
  });
  return data.rental;
}

export async function fetchRentals(status?: string) {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const data = await requestWithAuth<{ rentals: RentalListItem[] }>(
    `/me/rentals${query}`,
  );
  return data.rentals;
}

export async function fetchRental(rentalId: string) {
  const data = await requestWithAuth<{ rental: RentalDetail }>(
    `/me/rentals/${rentalId}`,
  );
  return data.rental;
}

export async function fetchMyReservations() {
  const data = await requestWithAuth<{ reservations: UpcomingReservation[] }>("/me/reservations");
  return data.reservations;
}

export async function cancelReservation(reservationId: string) {
  return requestWithAuth<{
    reservation: {
      id: string;
      status: string;
      cancelledAt?: string | null;
    };
  }>(`/me/reservations/${reservationId}/cancel`, {
    method: "POST",
  });
}

export async function requestRentalReturn(rentalId: string, lockerId?: string) {
  return requestWithAuth<{
    return: {
      rentalId: string;
      status: string;
      lockerId: string;
      cellLabel?: string;
      pin?: string;
      instructions?: string;
    };
  }>(`/me/rentals/${rentalId}/return-request`, {
    method: "POST",
    body: lockerId ? { lockerId } : {},
  });
}

export async function fetchRentalExtensionOptions(rentalId: string) {
  const data = await requestWithAuth<{ extension: RentalExtensionOptions }>(
    `/me/rentals/${rentalId}/extension-options`,
  );
  return data.extension;
}

export async function extendRental(
  rentalId: string,
  payload: { durationType: string; durationValue: number; returnUrl?: string },
) {
  return requestWithAuth<RentalExtensionStart>(`/me/rentals/${rentalId}/extend`, {
    method: "POST",
    body: payload,
  });
}

export async function cancelRentalBeforePickup(rentalId: string) {
  return requestWithAuth<{
    rental: {
      id: string;
      status: string;
      actualEndAt?: string | null;
      completedAt?: string | null;
    };
  }>(`/me/rentals/${rentalId}/cancel-before-pickup`, {
    method: "POST",
  });
}

export async function openRentalCell(rentalId: string) {
  return requestWithAuth<{ rental: { id: string; status: string } }>(
    `/me/rentals/${rentalId}/open-cell`,
    { method: "POST" },
  );
}

export async function confirmRentalPickup(rentalId: string) {
  return requestWithAuth<{ rental: { id: string; status: string } }>(
    `/me/rentals/${rentalId}/confirm-pickup`,
    { method: "POST" },
  );
}

/** kind для /uploads/presign: фото вещи в ячейке при возврате. */
export const RETURN_PHOTO_UPLOAD_KIND = "condition_photo_after";

export type ConfirmRentalReturnPayload = {
  /** fileId из presign с kind RETURN_PHOTO_UPLOAD_KIND, уже залитые PUT-ом. */
  photoFileIds?: string[];
  note?: string;
};

/**
 * Подтверждает возврат вместе с фото. Если дверца уже завершила возврат,
 * тот же вызов досылает фото к завершённой аренде, пока canAttachPhotos.
 */
export async function confirmRentalReturn(
  rentalId: string,
  payload: ConfirmRentalReturnPayload = {},
) {
  return requestWithAuth<{
    rental: { id: string; status: string };
    returnReport?: ReturnReport | null;
  }>(`/me/rentals/${rentalId}/confirm-return`, {
    method: "POST",
    body: payload,
  });
}

export async function fetchVisitorGeo() {
  return requestJson<VisitorGeo>("/api/geo/visitor");
}
