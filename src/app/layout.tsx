import type { Metadata } from "next";
import "./globals.css";
import { PageviewTracker } from "@/components/PageviewTracker";
import { SiteBanner } from "@/components/SiteBanner";
import { FeedbackDialog } from "@/components/FeedbackDialog";
<<<<<<< HEAD
<<<<<<< HEAD
import { AdInterstitial } from "@/components/ads/AdInterstitial";
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480

export const metadata: Metadata = {
  title: "Avalanche AI Flow Builder",
  description:
    "Build, audit, and preview Avalanche smart contracts with a visual node editor.",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* Sets the theme before the first paint so a light-theme visitor never sees a dark flash. */}
        <script dangerouslySetInnerHTML={{ __html: `var l=false;try{var c=localStorage.getItem("afb.theme");l=c==="light"||(c==="system"&&matchMedia("(prefers-color-scheme: light)").matches)}catch(e){}document.documentElement.dataset.theme=l?"light":"dark"` }} />
      </head>
      <body className="min-h-full flex flex-col bg-[var(--bg-void)] text-[var(--text-primary)]">
        <PageviewTracker />
        <SiteBanner />
        <FeedbackDialog />
<<<<<<< HEAD
<<<<<<< HEAD
        <AdInterstitial />
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
=======
>>>>>>> 66b9f39e34ce4b5be52ec7789c5db82ee2211480
        {children}
      </body>
    </html>
  );
}
