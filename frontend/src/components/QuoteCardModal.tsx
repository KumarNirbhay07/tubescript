"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Sparkles, X } from "lucide-react";
import { formatTimestamp } from "@/lib/api";

export type QuoteThemeId = "midnight" | "paper" | "neon";

export interface QuoteCardData {
  quote: string;
  startSeconds: number;
  videoTitle: string;
  channelName: string;
  videoId: string;
}

interface QuoteCardModalProps {
  card: QuoteCardData;
  onClose: () => void;
}

const THEMES: {
  id: QuoteThemeId;
  label: string;
  swatch: string;
}[] = [
  {
    id: "midnight",
    label: "Midnight Glass",
    swatch: "from-slate-950 via-indigo-950 to-slate-900",
  },
  {
    id: "paper",
    label: "Minimal Paper",
    swatch: "from-stone-100 via-white to-stone-200",
  },
  {
    id: "neon",
    label: "Cyber Neon",
    swatch: "from-zinc-950 via-cyan-950 to-fuchsia-950",
  },
];

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = word;
    } else {
      lines.push(word);
      current = "";
    }

    if (lines.length === maxLines) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length > 3 ? `${last.slice(0, last.length - 1)}…` : `${last}…`;
      return lines;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function renderQuoteCardCanvas(
  canvas: HTMLCanvasElement,
  card: QuoteCardData,
  theme: QuoteThemeId
) {
  const width = 1200;
  const height = 675;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);

  const isPaper = theme === "paper";
  const isNeon = theme === "neon";

  // 1. Background canvas
  if (theme === "midnight") {
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, "#050714");
    bg.addColorStop(0.5, "#0f172a");
    bg.addColorStop(1, "#1e1b4b");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const glow1 = ctx.createRadialGradient(220, 120, 20, 220, 120, 420);
    glow1.addColorStop(0, "rgba(99, 102, 241, 0.35)");
    glow1.addColorStop(1, "rgba(99, 102, 241, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, width, height);

    const glow2 = ctx.createRadialGradient(980, 560, 20, 980, 560, 420);
    glow2.addColorStop(0, "rgba(56, 189, 248, 0.25)");
    glow2.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, width, height);
  } else if (theme === "paper") {
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, "#f5f5f4");
    bg.addColorStop(1, "#e7e5e4");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.fillStyle = "#04060e";
    ctx.fillRect(0, 0, width, height);

    // Subtle cyber grid
    ctx.strokeStyle = "rgba(34, 211, 238, 0.08)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= width; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const neonGlow = ctx.createRadialGradient(950, 140, 20, 950, 140, 460);
    neonGlow.addColorStop(0, "rgba(217, 70, 239, 0.28)");
    neonGlow.addColorStop(1, "rgba(217, 70, 239, 0)");
    ctx.fillStyle = neonGlow;
    ctx.fillRect(0, 0, width, height);

    const cyanGlow = ctx.createRadialGradient(200, 560, 20, 200, 560, 460);
    cyanGlow.addColorStop(0, "rgba(6, 182, 212, 0.28)");
    cyanGlow.addColorStop(1, "rgba(6, 182, 212, 0)");
    ctx.fillStyle = cyanGlow;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Inner glass / paper card
  const pad = 56;
  const cardX = pad;
  const cardY = pad;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  if (theme === "midnight") {
    ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (theme === "paper") {
    ctx.shadowColor = "rgba(15, 23, 42, 0.08)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = "#d6d3d1";
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.fillStyle = "rgba(8, 12, 26, 0.86)";
    ctx.fill();
    const borderGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    borderGrad.addColorStop(0, "#22d3ee");
    borderGrad.addColorStop(0.5, "#6366f1");
    borderGrad.addColorStop(1, "#e879f9");
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // 3. Top row: Timestamp badge + decorative eyebrow
  const innerX = cardX + 52;
  const topY = cardY + 48;
  const timeText = formatTimestamp(card.startSeconds);
  const badgeText = `TIMESTAMP  ${timeText}`;
  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  const badgeMetrics = ctx.measureText(badgeText);
  const badgeW = badgeMetrics.width + 32;
  const badgeH = 38;

  drawRoundedRect(ctx, innerX, topY, badgeW, badgeH, 10);
  if (isPaper) {
    ctx.fillStyle = "#eef2ff";
    ctx.fill();
    ctx.strokeStyle = "#c7d2fe";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#4338ca";
  } else if (isNeon) {
    ctx.fillStyle = "rgba(34, 211, 238, 0.14)";
    ctx.fill();
    ctx.strokeStyle = "rgba(34, 211, 238, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#67e8f9";
  } else {
    ctx.fillStyle = "rgba(99, 102, 241, 0.22)";
    ctx.fill();
    ctx.strokeStyle = "rgba(129, 140, 248, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#c7d2fe";
  }
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, innerX + 16, topY + badgeH / 2 + 1);

  // Subtle accent quote bar on left
  const quoteBoxY = topY + 72;
  const quoteMaxW = cardW - 120;
  const quoteTrimmed = card.quote.trim();
  const fontSize =
    quoteTrimmed.length > 210 ? 30 : quoteTrimmed.length > 130 ? 36 : 42;
  const lineHeight = Math.round(fontSize * 1.38);

  ctx.font = `600 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const lines = wrapTextLines(ctx, `“${quoteTrimmed}”`, quoteMaxW - 28, 6);

  const barH = Math.max(96, lines.length * lineHeight);
  drawRoundedRect(ctx, innerX, quoteBoxY, 5, Math.min(barH, 300), 3);
  if (isPaper) {
    ctx.fillStyle = "#4f46e5";
  } else if (isNeon) {
    const barGrad = ctx.createLinearGradient(0, quoteBoxY, 0, quoteBoxY + barH);
    barGrad.addColorStop(0, "#22d3ee");
    barGrad.addColorStop(1, "#e879f9");
    ctx.fillStyle = barGrad;
  } else {
    const barGrad = ctx.createLinearGradient(0, quoteBoxY, 0, quoteBoxY + barH);
    barGrad.addColorStop(0, "#818cf8");
    barGrad.addColorStop(1, "#38bdf8");
    ctx.fillStyle = barGrad;
  }
  ctx.fill();

  // Render quote lines
  ctx.fillStyle = isPaper ? "#18181b" : "#f8fafc";
  ctx.textBaseline = "top";
  lines.forEach((line, idx) => {
    ctx.fillText(line, innerX + 28, quoteBoxY + idx * lineHeight);
  });

  // 4. Footer divider + metadata + TubeScript watermark
  const footerLineY = cardY + cardH - 108;
  ctx.strokeStyle = isPaper
    ? "#e7e5e4"
    : isNeon
    ? "rgba(34, 211, 238, 0.2)"
    : "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, footerLineY);
  ctx.lineTo(cardX + cardW - 52, footerLineY);
  ctx.stroke();

  // Video Title + Channel Name
  const metaY = footerLineY + 22;
  ctx.font = '700 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = isPaper ? "#18181b" : "#f1f5f9";
  const maxTitleW = cardW - 340;
  let titleText = card.videoTitle || "YouTube Lecture";
  while (ctx.measureText(titleText).width > maxTitleW && titleText.length > 10) {
    titleText = `${titleText.slice(0, -4)}…`;
  }
  ctx.fillText(titleText, innerX, metaY);

  ctx.font = '500 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = isPaper ? "#57534e" : isNeon ? "#94a3b8" : "#94a3b8";
  ctx.fillText(card.channelName || "TubeScript", innerX, metaY + 32);

  // TubeScript Watermark right-aligned
  const watermarkText = "TubeScript";
  ctx.font = '800 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const wmW = ctx.measureText(watermarkText).width;
  const rightX = cardX + cardW - 52;

  ctx.fillStyle = isPaper ? "#4f46e5" : isNeon ? "#22d3ee" : "#818cf8";
  ctx.fillText(watermarkText, rightX - wmW, metaY + 6);

  ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  const subWm = "tubescript.app";
  const subWmW = ctx.measureText(subWm).width;
  ctx.fillStyle = isPaper ? "#78716c" : "#64748b";
  ctx.fillText(subWm, rightX - subWmW, metaY + 36);
}

export default function QuoteCardModal({ card, onClose }: QuoteCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [theme, setTheme] = useState<QuoteThemeId>("midnight");
  const [copiedImg, setCopiedImg] = useState(false);
  const [copyErr, setCopyErr] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderQuoteCardCanvas(canvas, card, theme);
  }, [card, theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    const tsSlug = formatTimestamp(card.startSeconds).replace(/:/g, "-");
    link.href = dataUrl;
    link.download = `tubescript-quote-${card.videoId}-${tsSlug}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleCopyImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setCopyErr(null);

    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png")
      );
      if (!blob) throw new Error("Failed to render PNG image.");
      if (
        typeof ClipboardItem === "undefined" ||
        !navigator.clipboard?.write
      ) {
        throw new Error(
          "Clipboard image copy is not supported in this browser; please use Download PNG."
        );
      }
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      setCopiedImg(true);
      setTimeout(() => setCopiedImg(false), 2000);
    } catch (err) {
      setCopyErr(
        err instanceof Error
          ? err.message
          : "Could not copy image to clipboard."
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Visual Quote Card Generator"
    >
      <div
        className="w-full max-w-3xl rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              <Sparkles className="h-4 w-4 text-indigo-500" />
              Visual Quote Card Generator
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              High-resolution 1200×675 PNG card ready to share on X, LinkedIn, or Notion.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quote Card Generator"
            className="rounded-lg border border-zinc-200 p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Theme Selector */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Theme:
            </span>
            {THEMES.map((item) => {
              const active = theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  <span
                    className={`h-3 w-3 rounded-full bg-gradient-to-br ${item.swatch} ring-1 ring-black/15 dark:ring-white/20`}
                  />
                  {item.label}
                </button>
              );
            })}
          </div>
          <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            @{formatTimestamp(card.startSeconds)}
          </span>
        </div>

        {/* Canvas Preview */}
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 shadow-inner dark:border-zinc-800">
          <canvas
            ref={canvasRef}
            className="block h-auto w-full"
            aria-label="Generated quote card preview"
          />
        </div>

        {copyErr && (
          <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
            {copyErr}
          </p>
        )}

        {/* Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCopyImage}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {copiedImg ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedImg ? "Copied Image!" : "Copy Image"}
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </button>
        </div>
      </div>
    </div>
  );
}
