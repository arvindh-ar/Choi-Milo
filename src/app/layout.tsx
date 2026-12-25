import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HearFirst — Audio-First Dating",
  description:
    "Hear the person before you see the person. Connect through voice, storytelling, and communication style.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased selection:bg-violet-500/30 selection:text-violet-100">
        {children}
      </body>
    </html>
  );
}
