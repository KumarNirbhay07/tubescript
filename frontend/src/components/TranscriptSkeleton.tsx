"use client";

export function TranscriptSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 animate-pulse">
      {/* Left Column Skeleton */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-900/70">
          <div className="h-5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="mt-2 h-3.5 w-1/3 rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
        <div className="aspect-video w-full rounded-xl bg-zinc-200 dark:bg-zinc-800/80" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800/80 dark:bg-zinc-900/70"
            >
              <div className="h-3 w-14 rounded bg-zinc-200 dark:bg-zinc-800" />
              <div className="mt-2.5 h-5 w-20 rounded bg-zinc-200 dark:bg-zinc-800" />
            </div>
          ))}
        </div>
      </div>

      {/* Right Column Skeleton */}
      <div className="lg:col-span-7 space-y-4">
        <div className="h-28 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-zinc-900/60" />
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800/80 dark:bg-zinc-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
            <div className="h-9 w-48 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-9 w-36 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <div className="h-9 flex-1 min-w-[200px] rounded-lg bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-9 w-24 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-9 w-36 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
          </div>
          <div className="mt-5 space-y-3">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div key={idx} className="flex items-start gap-3">
                <div className="h-6 w-14 shrink-0 rounded-md bg-zinc-200 dark:bg-zinc-800" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-4 w-full rounded bg-zinc-200 dark:bg-zinc-800" />
                  {idx % 2 === 0 && (
                    <div className="h-4 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
