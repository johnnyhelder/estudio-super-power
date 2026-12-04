import type { Metadata, Viewport } from "next";
import { projeto } from "@/lib/config";
import "./globals.css";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  let nome = "Estúdio";
  try { nome = `${projeto().nome} · Estúdio`; } catch { /* sem estudio.toml ainda */ }
  return { title: nome, robots: { index: false, follow: false } };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0c0c0e" };

export default function Raiz({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh bg-fundo antialiased">{children}</body>
    </html>
  );
}
