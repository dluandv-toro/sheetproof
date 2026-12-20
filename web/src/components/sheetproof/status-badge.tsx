import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  Scale,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type {
  ResponseStatus,
  SemanticLayerStatus,
  TrapSeverity,
} from "@/lib/types";

const SEVERITY_META: Record<
  TrapSeverity,
  {
    label: string;
    dotClass: string;
    textClass: string;
    Icon: typeof ShieldAlert;
  }
> = {
  high: {
    label: "Cần xử lý",
    dotClass: "bg-danger",
    textClass: "text-danger",
    Icon: ShieldAlert,
  },
  warning: {
    label: "Cần lưu ý",
    dotClass: "bg-warning",
    textClass: "text-warning",
    Icon: AlertTriangle,
  },
  info: {
    label: "Thông tin",
    dotClass: "bg-info",
    textClass: "text-info",
    Icon: Info,
  },
};

export function SeverityBadge({ severity }: { severity: TrapSeverity }) {
  const cfg = SEVERITY_META[severity] ?? SEVERITY_META.info;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${cfg.textClass}`}
    >
      <span
        className={`size-1.5 shrink-0 rounded-full ${cfg.dotClass}`}
        aria-hidden="true"
      />
      {cfg.label}
    </span>
  );
}

/** Quiet dot + Be Vietnam Pro indicator for STATUS_FINGERPRINTS (no pill soup). */
export function StatusClassificationBadge({
  classification,
}: {
  classification: string;
}) {
  const norm = classification.trim().toLowerCase();
  if (norm === "completed") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink">
        <span
          className="size-1.5 shrink-0 rounded-full bg-verified"
          aria-hidden="true"
        />
        Hoàn thành
      </span>
    );
  }
  if (norm === "ambiguous") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-warning">
        <span
          className="size-1.5 shrink-0 rounded-full bg-warning"
          aria-hidden="true"
        />
        Mơ hồ — đối chiếu
      </span>
    );
  }
  if (norm === "cancelled" || norm === "canceled") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-muted">
        <span
          className="size-1.5 shrink-0 rounded-full bg-danger/70"
          aria-hidden="true"
        />
        Hủy
      </span>
    );
  }
  if (norm === "returned") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-muted">
        <span
          className="size-1.5 shrink-0 rounded-full bg-info/70"
          aria-hidden="true"
        />
        Hoàn / trả
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-muted">
      <span
        className="size-1.5 shrink-0 rounded-full bg-ink-muted/50"
        aria-hidden="true"
      />
      {classification || "Không rõ"}
    </span>
  );
}

export function SemanticLayerBadge({
  semantic,
}: {
  semantic?: SemanticLayerStatus | null;
}) {
  const hasViews = Boolean(semantic?.has_views);
  const hasDebts = Boolean(semantic?.has_debts);

  // Hide technical "Bảng gốc (0 LLM)" badge when no semantic layer has been built.
  if (!hasViews && !hasDebts) return null;

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-ink-muted">
      {hasViews && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span
            className="size-1.5 shrink-0 rounded-full bg-verified"
            aria-hidden="true"
          />
          Đã tối ưu truy vấn
        </span>
      )}
      {hasDebts && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-info">
          <span
            className="size-1.5 shrink-0 rounded-full bg-info"
            aria-hidden="true"
          />
          Có công nợ
        </span>
      )}
    </span>
  );
}

const RESPONSE_STATUS_META: Record<
  ResponseStatus,
  {
    label: string;
    dotClass: string;
    textClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  answered: {
    label: "Đã kiểm chứng",
    dotClass: "bg-verified",
    textClass: "text-verified",
    Icon: CheckCircle2,
  },
  abstain: {
    label: "Chưa đủ đồng thuận",
    dotClass: "bg-warning",
    textClass: "text-warning",
    Icon: Scale,
  },
  unanswerable: {
    label: "Chưa đủ dữ liệu để trả lời",
    dotClass: "bg-info",
    textClass: "text-info",
    Icon: HelpCircle,
  },
  error: {
    label: "Không thể hoàn tất truy vấn",
    dotClass: "bg-danger",
    textClass: "text-danger",
    Icon: XCircle,
  },
};

export function ResponseStatusBadge({ status }: { status: ResponseStatus }) {
  const cfg = RESPONSE_STATUS_META[status] ?? RESPONSE_STATUS_META.error;
  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${cfg.textClass}`}
    >
      <Icon
        className="size-3.5 shrink-0"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      {cfg.label}
    </span>
  );
}
