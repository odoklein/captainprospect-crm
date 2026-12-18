import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "./globals.css";
import "./workspace-interactions.css";
import Providers from "@/components/providers/Providers";
import { Analytics } from "@vercel/analytics/next";
import { getBrand } from "@/lib/brand/server";
import { BrandProvider } from "@/lib/brand/client";
import { brandFontVariables } from "@/brand/fonts";
import { BrandStyle } from "@/components/brand/BrandStyle";
import { RuntimeConfigScript } from "@/components/runtime/RuntimeConfigScript";
import { getPublicRuntimeConfig } from "@/lib/runtime-config/server";
import { LicenseFeaturesProvider } from "@/lib/runtime-config/license";
import { getInitialSession } from "@/lib/initial-session";
import { getLicense } from "@/lib/license/server";
import { isSuspended } from "@/lib/license/resolve";
import { SuspendedBanner } from "@/components/license/SuspendedBanner";

// The brand is this instance's BrandSettings row (cached 60 s in lib/brand/server),
// so every page renders per request: no build-time snapshot of the default brand.
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const brand = await getBrand();
  return {
    title: {
      default: brand.productName,
      template: `%s | ${brand.name}`,
    },
    description: `${brand.tagline} — ${brand.productName}`,
    applicationName: brand.productName,
    icons: {
      icon: [
        { url: brand.logos.favicon, type: brand.logos.favicon.startsWith("/api/") ? undefined : "image/png" },
        { url: "/favicon.ico", sizes: "any" },
      ],
      apple: brand.logos.appleTouchIcon,
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  await connection();
  const brand = await getBrand();
  return { themeColor: brand.palette.primarySeed };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const [brand, license, session] = await Promise.all([getBrand(), getLicense(), getInitialSession()]);
  // The license features go to the browser twice: in the runtime config (any client module) and
  // through a provider, so menus filtered by them render the same on the server and the client.
  const runtimeConfig = getPublicRuntimeConfig(brand.appUrl, license.features);
  return (
    <html lang={brand.locale.lang} className={brandFontVariables} suppressHydrationWarning>
      <head>
        <BrandStyle brand={brand} />
        <RuntimeConfigScript config={runtimeConfig} />
      </head>
      <body className="antialiased bg-canvas text-ink" suppressHydrationWarning>
        <BrandProvider brand={brand}>
          <LicenseFeaturesProvider features={runtimeConfig.licenseFeatures}>
            <Providers session={session}>{children}</Providers>
          </LicenseFeaturesProvider>
        </BrandProvider>
        {isSuspended(license) && <SuspendedBanner reason={license.suspendedReason} />}
        {process.env.VERCEL === "1" && <Analytics />}
      </body>
    </html>
  );
}
