import { NextIntlClientProvider } from "next-intl"
import { getMessages } from "next-intl/server"
import { Providers } from "@/app/providers"
import { RootDocument, rootMetadata } from "@/app/root-document"
import { Footer } from "@/components/footer/Footer"
import { Navbar } from "@/components/navbar/Navbar"
import { PartyMode } from "@/components/party/PartyMode"
import {
  activateRequestLocale,
  getLocaleStaticParams,
  resolvePageLocale,
} from "@/lib/app-locale"
import {
  fetchFooter,
  fetchHouseHours,
  fetchSiteLogo,
  fetchUsefulInfoNavigation,
} from "@/lib/sanity/fetch"
import { getVergeordningHref } from "@/lib/sanity/useful-info-navigation"
import { SINGLE_SCREEN } from "@/lib/single-screen"

export const generateMetadata = rootMetadata

export function generateStaticParams() {
  return getLocaleStaticParams()
}

export default async function LocaleLayout({
  children,
  params,
}: LayoutProps<"/[locale]">) {
  const locale = await resolvePageLocale(params)
  activateRequestLocale(locale)

  // Roseball: one screen, no navbar or footer. The page brings its own
  // playground.
  if (SINGLE_SCREEN) {
    const messages = await getMessages()
    return (
      <RootDocument lang={locale}>
        <NextIntlClientProvider messages={messages}>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
      </RootDocument>
    )
  }

  const [messages, footer, houseHours, siteLogo, usefulInfoNavigation] =
    await Promise.all([
      getMessages(),
      fetchFooter(locale),
      fetchHouseHours(locale),
      fetchSiteLogo(),
      fetchUsefulInfoNavigation(),
    ])
  const initialNow = new Date().toISOString()
  const vergeordningHref = getVergeordningHref(
    usefulInfoNavigation?.vergeordningSection,
  )

  return (
    <RootDocument lang={locale}>
      <NextIntlClientProvider messages={messages}>
        <Providers>
          <div className="paper-canvas min-h-full [overflow-x:clip]">
            <div className="paper-surface flex min-h-screen flex-col">
              <Navbar
                houseHours={houseHours}
                initialNow={initialNow}
                logo={siteLogo}
                vergeordningHref={vergeordningHref}
              />
              <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-6 py-10 sm:px-10 lg:px-14">
                {children}
              </main>
              <Footer data={footer} initialNow={initialNow} locale={locale} />
            </div>
          </div>
          <PartyMode />
        </Providers>
      </NextIntlClientProvider>
    </RootDocument>
  )
}
