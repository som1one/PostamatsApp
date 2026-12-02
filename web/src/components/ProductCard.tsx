import Link from "next/link";
import { ArrowRight, ImageIcon, MapPinned, PackageCheck } from "lucide-react";
import type { ProductListItem } from "@/shared/api/types";
import { formatCountRu, formatDate, formatMoney } from "@/shared/format";
import { resolvePublicAssetUrl } from "@/shared/media";

export function ProductCard({ product }: { product: ProductListItem }) {
  const nextDate = product.nextAvailableDate;
  const href = `/catalog/${product.slug || product.id}${nextDate ? `?startDate=${encodeURIComponent(nextDate)}` : ""}`;
  const coverUrl = resolvePublicAssetUrl(product.coverUrl);
  const unitCount = product.availableUnitCount ?? 0;
  const availableToday = unitCount > 0 && product.availableLockerCount > 0;

  return (
    <article className="card product-card" data-product-slug={product.slug || product.id}>
      <Link className="product-cover" href={href} aria-label={`Открыть ${product.name}`}>
        {coverUrl ? (
          <img src={coverUrl} alt={product.name} />
        ) : (
          <div className="product-placeholder">
            <ImageIcon size={44} />
          </div>
        )}
        <span className={`availability-badge ${availableToday ? "is-available" : ""}`}>
          {availableToday ? "В наличии сегодня" : "Сегодня недоступно"}
        </span>
      </Link>
      <div className="product-body">
        <div className="product-copy">
          <p className="eyebrow">{product.brand || "Аренда на время"}</p>
          <h3>{product.name}</h3>
          {product.shortDescription ? (
            <p className="product-description">{product.shortDescription}</p>
          ) : null}
        </div>
        {availableToday ? (
          <div className="product-facts">
            <span>
              <MapPinned size={15} />
              {formatCountRu(product.availableLockerCount, [
                "постамат",
                "постамата",
                "постаматов",
              ])}
            </span>
            <span>
              <PackageCheck size={15} />
              {unitCount} шт.
            </span>
          </div>
        ) : nextDate ? (
          <div className="product-facts">
            <span>Ближайшая аренда — {formatDate(nextDate)}</span>
          </div>
        ) : null}
        <div className="product-meta">
          <strong className="product-price">от {formatMoney(product.priceFrom, product.currency)}</strong>
          <Link className="button button-dark product-action" href={href}>
            Выбрать
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </article>
  );
}
