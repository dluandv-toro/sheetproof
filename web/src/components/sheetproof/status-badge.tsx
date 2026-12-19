import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Info,
  Layers,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { SemanticLayerStatus, TrapSeverity } from "@/lib/types";

const SEVERITY_META: Record<
  TrapSeverity,
  {
    label: string;
    className: string;
    Icon: typeof ShieldAlert;
  }
> = {
  high: {
    label: "Cần xử lý",
    className: "border-danger-border bg-danger-bg text-danger",
    Icon: ShieldAlert,
  },
  warning: {
    label: "Cần lưu ý",
    className: "border-warning-border bg-warning-bg text-warning",
    Icon: AlertTriangle,
  },
  info: {
    label: "Thông tin",
    className: "border-info-border bg-info-bg text-info",
    Icon: Info,
  },
};

export function SeverityBadge({ severity }: { severity: TrapSeverity }) {
  const cfg = SEVERITY_META[severity] ?? SEVERITY_META.info;
  const Icon = cfg.Icon;
  return (
    <Badge
      variant="outline"
      className={`gap-1 whitespace-nowrap font-medium ${cfg.className}`}
    >
      <Icon className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {cfg.label}
    </Badge>
  );
}

export function StatusClassificationBadge({
  classification,
}: {
  classification: string;
}) {
  const norm = classification.trim().toLowerCase();
  if (norm === "completed") {
    return (
      <Badge
        variant="outline"
        className="gap-1 whitespace-nowrap border-verified-border bg-verified-bg text-verified"
      >
        <CheckCircle2
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Hoàn thành
      </Badge>
    );
  }
  if (norm === "ambiguous") {
    return (
      <Badge
        variant="outline"
        className="gap-1 whitespace-nowrap border-warning-border bg-warning-bg text-warning"
      >
        <AlertTriangle
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Mơ hồ — đối chiếu
      </Badge>
    );
  }
  if (norm === "cancelled" || norm === "canceled") {
    return (
      <Badge
        variant="outline"
        className="gap-1 whitespace-nowrap border-danger-border bg-danger-bg/60 text-danger"
      >
        <XCircle
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Hủy
      </Badge>
    );
  }
  if (norm === "returned") {
    return (
      <Badge
        variant="outline"
        className="gap-1 whitespace-nowrap border-info-border bg-info-bg text-info"
      >
        <RotateCcw
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Hoàn / trả
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="whitespace-nowrap border-hairline bg-recessed text-ink-muted"
    >
      {classification || "Không rõ"}
    </Badge>
  );
}

export function SemanticLayerBadge({
  semantic,
}: {
  semantic?: SemanticLayerStatus | null;
}) {
  const hasViews = Boolean(semantic?.has_views);
  const hasDebts = Boolean(semantic?.has_debts);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge
        variant="outline"
        className={
          hasViews
            ? "gap-1 whitespace-nowrap border-verified-border bg-verified-bg text-verified"
            : "gap-1 whitespace-nowrap border-hairline bg-recessed text-ink-muted"
        }
      >
        {hasViews ? (
          <Layers
            className="size-3 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ) : (
          <Database
            className="size-3 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        )}
        {hasViews ? "Đã dựng view" : "Bảng gốc (0 LLM)"}
      </Badge>
      {hasDebts && (
        <Badge
          variant="outline"
          className="gap-1 whitespace-nowrap border-info-border bg-info-bg text-info"
        >
          Có công nợ
        </Badge>
      )}
    </div>
  );
}
