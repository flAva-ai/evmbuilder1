import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Flava Analytics",
  description: "Visitor and blockchain activity analytics for Flava",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#090b12", color: "#f5f5f7", fontFamily: "Arial, sans-serif" }}>
        {children}
      </body>
    </html>
  );
}
