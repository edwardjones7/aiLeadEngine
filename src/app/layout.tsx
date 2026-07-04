import type { Metadata } from "next";
import { Barlow, Fraunces, JetBrains_Mono } from "next/font/google";
import { Toaster } from "react-hot-toast";
import { SessionProvider } from "next-auth/react";
import "./globals.css";

const barlow = Barlow({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-barlow",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-fraunces",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: "Elenos | Lead Engine",
  description: "Elenos outbound lead engine — finding qualified service businesses to build systems for.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${barlow.variable} ${fraunces.variable} ${jetbrainsMono.variable} font-sans antialiased bg-background`}
      >
        <SessionProvider>
          {children}
          <Toaster
            position="top-right"
            toastOptions={{
              duration: 4000,
              style: {
                background: "#0d0916",
                color: "#f5f3fa",
                border: "1px solid #2a2140",
              },
            }}
          />
        </SessionProvider>
      </body>
    </html>
  );
}
