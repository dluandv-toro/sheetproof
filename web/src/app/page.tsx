import { FileSpreadsheet, Lock } from "lucide-react";
import { HealthBanner } from "@/components/sheetproof/health-banner";
import { Badge } from "@/components/ui/badge";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet
              className="size-5 text-verified shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="text-base font-semibold tracking-tight text-ink">
              SheetProof
            </span>
            <span className="hidden text-sm text-ink-muted sm:inline">
              Sổ kiểm toán &amp; bằng chứng SQL
            </span>
          </div>
          <Badge
            variant="outline"
            className="border-hairline bg-recessed/60 text-ink-muted whitespace-nowrap"
          >
            <Lock
              className="size-3 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Read-only DuckDB 2.0
          </Badge>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Nền tảng giao diện SheetProof (Pass 2)
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            Khung Next.js App Router, Tailwind CSS v4, shadcn/ui, Biome,
            CodeMirror 6 modular và proxy `/api/*` tới FastAPI đã sẵn sàng. Bước
            tiếp theo sẽ dựng màn Kiểm tra dữ liệu &amp; Bẫy (Pass 3) và màn Hỏi
            đáp &amp; SQL Playground (Pass 4).
          </p>
        </div>

        <HealthBanner />
      </main>
    </div>
  );
}
