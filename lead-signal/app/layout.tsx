import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: "LeadSignal — Service business opportunity scanner",
  description:
    "A local-first scanner that turns public website evidence into focused service offers and reviewable outreach drafts.",
  openGraph: {
    title: "LeadSignal",
    description: "Evidence-led prospecting for service businesses.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "LeadSignal opportunity scanner" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "LeadSignal",
    description: "Evidence-led prospecting for service businesses.",
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
