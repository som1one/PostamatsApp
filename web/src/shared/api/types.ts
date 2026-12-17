export type ApiEnvelope<T> = {
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    [key: string]: unknown;
  };
};

export type City = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  isActive: boolean;
  sortOrder: number;
};

export type Locker = {
  id: string;
  cityId: string;
  name: string;
  address: string;
  lat?: number | null;
  lon?: number | null;
  status: "online" | "offline" | "maintenance" | "degraded";
  workingHours?: {
    mode?: string;
    from?: string;
    to?: string;
  } | null;
  availableProductCount: number;
  availableUnitCount?: number;
};

export type LockerAvailabilityItem = {
  productId: string;
  productName: string;
  availableUnits: number;
  minDurationType?: string;
  minDurationValue?: number;
  priceFrom: number;
  currency: string;
};

export type ProductListItem = {
  id: string;
  categoryId: string;
  categoryName?: string | null;
  name: string;
  slug: string;
  coverUrl?: string | null;
  shortDescription?: string | null;
  brand?: string | null;
  priceFrom: number;
  currency: string;
  available: boolean;
  availableLockerCount: number;
  availableUnitCount?: number;
  nextAvailableDate?: string | null;
};

export type FeaturedProduct = {
  product: ProductListItem;
  activeDate: string;
};

export type PricePlan = {
  id: string;
  name: string;
  durationType: string;
  durationValue: number;
  baseAmount: number;
  currency: string;
};

export type ProductDetail = {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  shortDescription?: string | null;
  fullDescription?: string | null;
  brand?: string | null;
  specs?: Record<string, string> | null;
  rulesText?: string | null;
  kitDescription?: string | null;
  coverUrl?: string | null;
  images: Array<{
    id: string;
    url: string;
    sortOrder: number;
  }>;
  pricePlans: PricePlan[];
  /** Наценки в процентах с пн по вс, если цена товара зависит от дня
   * недели; null — не зависит. */
  weekdayMarkups?: number[] | null;
  availableLockers: Array<{
    lockerId: string;
    name: string;
    address: string;
    status: string;
    /** Свободно в ячейках прямо сейчас. */
    availableUnits: number;
    /** Закреплено за постаматом, включая занятые сейчас (бронь, на руках):
     * их можно бронировать на свободные даты. */
    bookableUnits?: number;
    nextAvailableDate?: string | null;
  }>;
};

export type PricingQuote = {
  productId: string;
  lockerId: string;
  durationType: string;
  durationValue: number;
  /** Дата выдачи YYYY-MM-DD, от которой посчитана цена по дням недели. */
  startDate?: string;
  pickupBeforeMidnight?: boolean;
  currency: string;
  baseAmount: number;
  discountAmount: number;
  depositAmount: number;
  preauthAmount: number;
  totalAmount: number;
  available: boolean;
};

export type AppUser = {
  id: string;
  phone: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  middleName?: string;
  birthDate?: string;
  preferredCityId?: string;
  verificationStatus: string;
  isBlocked?: boolean;
  blockedReason?: string;
  lastLoginAt?: string;
};

export type RequestCodeResponse = {
  verificationSessionId: string;
  ttlSeconds: number;
  /** Канал доставки кода: "sms" — пришёл SMS, "call" — звонок-сброс,
   * последние 4 цифры исходящего номера и есть код. По умолчанию "sms". */
  channel?: "sms" | "call";
};

export type ConfirmCodeResponse = {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    phone: string;
    verificationStatus: string;
  };
};

export type VerificationState = {
  id?: string;
  status: string;
  documentType?: string;
  documentName?: string;
  documentNumber?: string;
  documentIssueDate?: string;
  documentExpiryDate?: string;
  rejectReason?: string;
};

export type ReservationQuote = {
  productId: string;
  lockerId: string;
  durationType: string;
  durationValue: number;
  currency: string;
  quotedAmount: number;
  preauthAmount: number;
  expiresIn: number;
};

export type ReservationSummary = {
  id: string;
  status: string;
  /** Бронь оплачена, но вещь ещё занята: PIN появится, когда она освободится. */
  waitingForUnit?: boolean;
  productId?: string;
  inventoryUnitId?: string;
  lockerId?: string;
  durationType?: string;
  durationValue?: number;
  quotedAmount?: number;
  preauthAmount?: number;
  expiresAt: string;
  pickupAt?: string | null;
  product?: {
    id: string;
    name?: string | null;
    coverUrl?: string | null;
  };
  locker?: {
    id: string;
    name?: string | null;
    address?: string | null;
  };
  pricing?: {
    quotedAmount: number;
    preauthAmount: number;
    currency: string;
  };
};

export type UpcomingReservation = {
  id: string;
  status: string;
  /** Бронь оплачена, но вещь ещё занята: PIN появится, когда она освободится. */
  waitingForUnit?: boolean;
  expiresAt: string;
  pickupAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  product: {
    id: string;
    name?: string | null;
    coverUrl?: string | null;
  };
  locker: {
    id: string;
    name?: string | null;
    address?: string | null;
  };
};

export type PaymentSummary = {
  id: string;
  type: string;
  status: string;
  amount: number;
  currency: string;
  failureCode?: string | null;
  failureMessage?: string | null;
  processedAt?: string | null;
};

export type PreauthResponse = {
  payment: PaymentSummary;
  /** Сколько бонусов реально списали в счёт заказа, в минорных единицах. */
  bonusApplied?: number;
  confirmation?: {
    type?: string;
    confirmationUrl?: string | null;
  };
};

/** Операция бонусного счёта. `amount` знаковый: «−» — списание. */
export type BonusTransaction = {
  id: string;
  type:
    | "order_accrual"
    | "order_spend"
    | "order_spend_refund"
    | "admin_accrual"
    | "admin_withdrawal";
  amount: number;
  comment?: string | null;
  rentalId?: string | null;
  reservationId?: string | null;
  createdAt?: string | null;
};

export type BonusAccount = {
  balance: number;
  currency: string;
  accrualPercent: number;
  maxOrderSharePercent: number;
  transactions: BonusTransaction[];
};

export type PresignUploadResponse = {
  fileId: string;
  fileKey: string;
  uploadUrl: string;
  method: "PUT" | "POST";
  headers: Record<string, string>;
  expiresIn: number;
};

/** Активная заявка на возврат: PIN и ячейка живут на бэке, а не в состоянии экрана. */
export type ActiveReturnRequest = {
  id: string;
  rentalId: string;
  status: string;
  lockerId: string;
  lockerName?: string | null;
  cellId: string;
  cellLabel?: string | null;
  pin?: string | null;
  instructions?: string | null;
  expiresAt?: string | null;
};

/** Фото вещи в ячейке, которое клиент сделал при возврате. */
export type ReturnPhoto = {
  id: string;
  url: string | null;
};

/**
 * Фотоотчёт о возврате. null — аренда ни разу не возвращалась через постамат.
 * Дверца ячейки может завершить возврат раньше кнопки клиента, поэтому фото
 * принимаются и какое-то время после завершения — пока canAttachPhotos.
 */
export type ReturnReport = {
  photos: ReturnPhoto[];
  note?: string | null;
  /** Когда клиент отправил отчёт; null — ещё не отправлял. */
  submittedAt?: string | null;
  /** Сервер ещё примет фото к этому возврату. */
  canAttachPhotos: boolean;
  /** До какого момента можно дослать фото, если возврат уже завершила дверца. */
  attachPhotosUntil?: string | null;
  maxPhotos: number;
  /** Постамат и ячейка, куда вернули вещь, и когда возврат завершился — для квитанции. */
  lockerName?: string | null;
  cellLabel?: string | null;
  returnedAt?: string | null;
};

export type RentalListItem = {
  id: string;
  status: string;
  pickupPin?: string | null;
  returnRequest?: ActiveReturnRequest | null;
  returnReport?: ReturnReport | null;
  cancelReason?: string | null;
  startsAt?: string | null;
  /** Дедлайн забора: после него аренда отменяется, деньги возвращаются. */
  pickupExpiresAt?: string | null;
  plannedEndAt?: string | null;
  actualEndAt?: string | null;
  product: {
    id: string;
    name?: string | null;
    coverUrl?: string | null;
  };
  locker: {
    id: string;
    name?: string | null;
  };
};

export type RentalDetail = {
  id: string;
  status: string;
  cancelReason?: string | null;
  pickupPin?: string | null;
  startsAt?: string | null;
  pickupExpiresAt?: string | null;
  plannedEndAt?: string | null;
  actualEndAt?: string | null;
  product: {
    id: string;
    name?: string | null;
    coverUrl?: string | null;
  };
  pickupLocker: {
    id: string;
    name?: string | null;
    address?: string | null;
  };
  pickupCell?: { id: string; label: string | null; status: string } | null;
  paymentSummary: {
    preauthAmount: number;
    capturedAmount: number;
    /** Списано бонусами по этому заказу, в минорных единицах. */
    bonusSpent: number;
    /** Начислено бонусами за завершённую аренду, в минорных единицах. */
    bonusAccrued: number;
    currency: string;
  };
  events: Array<{
    id: string;
    eventType: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    source: string;
    createdAt: string;
  }>;
  reservationId?: string | null;
  returnRequest?: ActiveReturnRequest | null;
  returnReport?: ReturnReport | null;
};

/** Один вариант продления аренды: тариф товара + новый срок окончания. */
export type RentalExtensionOption = {
  durationType: string;
  durationValue: number;
  name?: string | null;
  /** Стоимость продления в минорных единицах. */
  amount: number;
  currency: string;
  /** Каким станет плановое окончание после продления. */
  newEndAt: string;
  /** false — не влезает до начала следующей брони на эту вещь. */
  available: boolean;
};

export type RentalExtensionOptions = {
  rentalId: string;
  status: string;
  currentEndAt: string | null;
  /** Начало следующей брони: продлить можно только до этого момента. */
  maxEndAt?: string | null;
  options: RentalExtensionOption[];
};

/** Ответ POST /me/rentals/{id}/extend: платёж создан, срок сдвинется после оплаты. */
export type RentalExtensionStart = {
  extension: {
    rentalId: string;
    newEndAt: string;
  };
  payment: PaymentSummary;
  confirmation?: {
    type?: string;
    confirmationUrl?: string | null;
  };
};

/** Ответ `/api/geo/visitor` — на нём держится плашка «выключите VPN». */
export type VisitorGeo = {
  /** Двухбуквенный код страны или null, если определить не удалось. */
  country: string | null;
  isCis: boolean;
  shouldSuggestVpnOff: boolean;
};

/** Ответ `/api/captcha`: картинка с цифрами для формы обратной связи. */
export type CaptchaChallenge = {
  /** Одноразовый: после любой отправки формы нужен новый. */
  token: string;
  /** PNG как data:-URL — одинаково показывается на сайте и в приложении. */
  image: string;
  expiresIn: number;
};
