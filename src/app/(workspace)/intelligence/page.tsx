import Link from "next/link";
import Home from "../page";
import SmartAssistantPage from "../smart-assistant/page";
import { requireWorkspaceUser } from "@/lib/auth-guard";

type SearchParams = Record<string, string | string[] | undefined>;

function tabClass(active: boolean) {
  return [
    "inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
    active
      ? "bg-primary text-primary-foreground shadow-sm"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  ].join(" ");
}

export default async function IntelligenceCenter({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireWorkspaceUser("/intelligence");
  const params = await searchParams;
  const requestedView = typeof params.view === "string" ? params.view : "overview";
  const canUseAssistant = user.role === "OWNER" || user.role === "MANAGER";
  const view = requestedView === "assistant" && canUseAssistant
    ? "assistant"
    : "overview";

  // Preserve existing assistant filters when switching to its workspace.
  const assistantParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "view" || value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) assistantParams.append(key, item);
    } else {
      assistantParams.set(key, value);
    }
  }
  const assistantHref = assistantParams.size
    ? `/intelligence?view=assistant&${assistantParams.toString()}`
    : "/intelligence?view=assistant";

  return (
    <main className="mx-auto w-full min-w-0 max-w-[1600px] space-y-5 px-3 py-4 sm:px-5 lg:px-7">
      <header className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Akıllı Bakkal · Intelligence OS
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Akıllı İşletme Merkezi
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            İşletmenin günlük görünümünü ve derin analizlerini tek çalışma alanından yönetin.
          </p>
        </div>
        <nav aria-label="Akıllı İşletme Merkezi bölümleri" className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Link
            href="/intelligence"
            aria-current={view === "overview" ? "page" : undefined}
            className={tabClass(view === "overview")}
          >
            Genel bakış
          </Link>
          {canUseAssistant ? (
            <Link
              href={assistantHref}
              aria-current={view === "assistant" ? "page" : undefined}
              className={tabClass(view === "assistant")}
            >
              Akıllı analiz
            </Link>
          ) : null}
        </nav>
      </header>

      <section aria-label={view === "overview" ? "İşletme genel bakışı" : "Akıllı analiz çalışma alanı"} className="min-w-0">
        {view === "assistant" ? (
          <SmartAssistantPage searchParams={Promise.resolve(params)} />
        ) : (
          <Home />
        )}
      </section>
    </main>
  );
}
