// The privacy policy and terms, ported from the old site's pages (May 2026). Legal text is held
// whole per locale rather than as one message per sentence: a lawyer reviews it as a document, and
// a sentence-by-sentence split would let one language drift from the other unnoticed.
//
// Changed from the old text: the cookies section, which said "a single session cookie". The
// console now keeps sign-in in several httpOnly cookies (`src/lib/server/session.ts`, `COOKIES`)
// and the language in one more, so the section says that instead.

/** A line of a section: plain text, or a named item followed by what it means. */
export type LegalItem = string | { term: string; text: string };

export interface LegalSection {
  id: string;
  heading: string;
  items: readonly LegalItem[];
}

export interface LegalDoc {
  /** The date the text last changed, as an ISO month (`2026-05`), formatted per locale. */
  updated: string;
  intro: string;
  email: string;
  sections: readonly LegalSection[];
}

type Locale = "en" | "de";

export const PRIVACY: Record<Locale, LegalDoc> = {
  en: {
    updated: "2026-11",
    intro:
      "Calyphant takes your privacy seriously. This policy explains what information we collect, why we collect it, and how we protect it. We try to write it in plain English, not legal boilerplate.",
    email: "privacy@calyphant.com",
    sections: [
      {
        id: "collect",
        heading: "What we collect",
        items: [
          {
            term: "Account information",
            text: "Your email address, name, and password (hashed, never stored in plaintext).",
          },
          {
            term: "Database connection metadata",
            text: "Host, port, database name, and cloud provider. We do not store your raw connection URL or credentials in plaintext after testing.",
          },
          {
            term: "Usage data",
            text: "Query history, schema changes, and backup records associated with your workspace. This is core to the product.",
          },
          {
            term: "Billing data",
            text: "Payment information is handled entirely by Flutterwave. We store your plan tier and billing currency, not card numbers.",
          },
          {
            term: "Logs and diagnostics",
            text: "Error logs, request IDs, and Sentry traces for debugging. These are anonymized where possible and retained for 30 days.",
          },
        ],
      },
      {
        id: "not-collect",
        heading: "What we do not collect",
        items: [
          "We never read or log the actual contents of your database beyond what you explicitly query in the app.",
          "We do not sell your data to anyone.",
          "We do not run ads. Your workspace is not a product we sell to advertisers.",
          "We do not use your data to train AI models.",
        ],
      },
      {
        id: "use",
        heading: "How we use your data",
        items: [
          "To run the product: your data is required to provide the service.",
          "To send transactional emails: verification, password resets, billing receipts.",
          "To improve reliability: aggregated, anonymized usage patterns help us understand what to fix and what to build.",
          "To communicate about the product, only if you've opted in. You can unsubscribe from any email.",
        ],
      },
      {
        id: "security",
        heading: "Data security",
        items: [
          "All data is encrypted at rest (AES-256) and in transit (TLS 1.2+).",
          "Database connection credentials are encrypted before storage and decrypted only on the server when making connections.",
          "We use Sentry for error tracking and Oracle Cloud Infrastructure for hosting.",
          "Access to production systems is restricted and logged.",
        ],
      },
      {
        id: "retention",
        heading: "Data retention",
        items: [
          "Your data is retained as long as your account is active.",
          "If you delete your account, your data is soft-deleted immediately and permanently deleted within 30 days.",
          "Query history is retained for 90 days. You can clear it manually at any time.",
          "Backup files are subject to your plan limits and can be deleted by you at any time.",
        ],
      },
      {
        id: "rights",
        heading: "Your rights",
        items: [
          "You can export your data at any time from the workspace settings.",
          "You can request deletion of your account and all associated data by emailing us.",
          "If you're in the EU or UK, you have rights under GDPR including access, correction, erasure, and portability.",
        ],
      },
      {
        id: "third-parties",
        heading: "Third-party services",
        items: [
          {
            term: "Flutterwave",
            text: "Handles all payment processing. Your payment data goes directly to them.",
          },
          {
            term: "Sentry",
            text: "Error monitoring. We configure Sentry to scrub sensitive data before sending.",
          },
          {
            term: "Oracle Cloud",
            text: "Infrastructure hosting. Data is stored in their data centers.",
          },
          {
            term: "SendPulse",
            text: "Transactional emails (verification, password resets).",
          },
        ],
      },
      {
        id: "cookies",
        heading: "Cookies",
        items: [
          "We use only the cookies the service needs to work: secure, httpOnly cookies that keep you signed in to your account and workspaces, and one that remembers your language.",
          "Your theme and layout preferences are kept in your own browser and never sent to us.",
          "We do not use tracking cookies or third-party analytics scripts.",
          "There is no cookie banner because we have nothing invasive to disclose.",
        ],
      },
      {
        id: "changes",
        heading: "Changes to this policy",
        items: [
          "If we make material changes to this policy, we'll notify you by email at least 14 days before the change takes effect.",
          "Minor clarifications may be made without notice. The date at the top reflects the most recent version.",
        ],
      },
    ],
  },
  de: {
    updated: "2026-11",
    intro:
      "Calyphant nimmt deine Privatsphäre ernst. Diese Erklärung sagt dir, welche Daten wir erheben, warum wir sie erheben und wie wir sie schützen. Wir schreiben sie in klarer Sprache, nicht in Juristendeutsch.",
    email: "privacy@calyphant.com",
    sections: [
      {
        id: "collect",
        heading: "Was wir erheben",
        items: [
          {
            term: "Kontodaten",
            text: "Deine E-Mail-Adresse, dein Name und dein Passwort (gehasht, nie im Klartext gespeichert).",
          },
          {
            term: "Metadaten deiner Datenbankverbindungen",
            text: "Host, Port, Datenbankname und Cloud-Anbieter. Deine vollständige Verbindungs-URL und deine Zugangsdaten speichern wir nach dem Test nicht im Klartext.",
          },
          {
            term: "Nutzungsdaten",
            text: "Abfrageverlauf, Schemaänderungen und Backup-Einträge deines Arbeitsbereichs. Sie gehören zum Kern des Produkts.",
          },
          {
            term: "Zahlungsdaten",
            text: "Zahlungsinformationen verarbeitet ausschließlich Flutterwave. Wir speichern deinen Tarif und deine Abrechnungswährung, keine Kartennummern.",
          },
          {
            term: "Protokolle und Diagnose",
            text: "Fehlerprotokolle, Anfrage-IDs und Sentry-Traces zur Fehlersuche. Sie werden, wo möglich, anonymisiert und 30 Tage aufbewahrt.",
          },
        ],
      },
      {
        id: "not-collect",
        heading: "Was wir nicht erheben",
        items: [
          "Wir lesen oder protokollieren den Inhalt deiner Datenbank nie über das hinaus, was du in der App ausdrücklich abfragst.",
          "Wir verkaufen deine Daten an niemanden.",
          "Wir schalten keine Werbung. Dein Arbeitsbereich ist kein Produkt, das wir an Werbetreibende verkaufen.",
          "Wir trainieren keine KI-Modelle mit deinen Daten.",
        ],
      },
      {
        id: "use",
        heading: "Wofür wir deine Daten nutzen",
        items: [
          "Um das Produkt zu betreiben: Ohne deine Daten können wir den Dienst nicht erbringen.",
          "Für Transaktions-E-Mails: Bestätigung, Zurücksetzen des Passworts, Zahlungsbelege.",
          "Für mehr Zuverlässigkeit: Zusammengefasste, anonymisierte Nutzungsmuster zeigen uns, was wir reparieren und was wir bauen sollten.",
          "Für Neuigkeiten zum Produkt, nur wenn du zugestimmt hast. Du kannst dich von jeder E-Mail abmelden.",
        ],
      },
      {
        id: "security",
        heading: "Datensicherheit",
        items: [
          "Alle Daten sind im Ruhezustand (AES-256) und bei der Übertragung (TLS 1.2+) verschlüsselt.",
          "Zugangsdaten zu Datenbanken werden vor dem Speichern verschlüsselt und nur auf dem Server entschlüsselt, wenn eine Verbindung aufgebaut wird.",
          "Wir nutzen Sentry zur Fehlerüberwachung und Oracle Cloud Infrastructure für das Hosting.",
          "Der Zugang zu Produktivsystemen ist beschränkt und wird protokolliert.",
        ],
      },
      {
        id: "retention",
        heading: "Aufbewahrung",
        items: [
          "Wir bewahren deine Daten auf, solange dein Konto aktiv ist.",
          "Löschst du dein Konto, werden deine Daten sofort als gelöscht markiert und innerhalb von 30 Tagen endgültig gelöscht.",
          "Der Abfrageverlauf wird 90 Tage aufbewahrt. Du kannst ihn jederzeit selbst leeren.",
          "Backup-Dateien unterliegen den Grenzen deines Tarifs, und du kannst sie jederzeit löschen.",
        ],
      },
      {
        id: "rights",
        heading: "Deine Rechte",
        items: [
          "Du kannst deine Daten jederzeit in den Einstellungen des Arbeitsbereichs exportieren.",
          "Du kannst per E-Mail die Löschung deines Kontos und aller zugehörigen Daten verlangen.",
          "In der EU und im Vereinigten Königreich hast du Rechte nach der DSGVO, darunter Auskunft, Berichtigung, Löschung und Datenübertragbarkeit.",
        ],
      },
      {
        id: "third-parties",
        heading: "Dienste Dritter",
        items: [
          {
            term: "Flutterwave",
            text: "Wickelt alle Zahlungen ab. Deine Zahlungsdaten gehen direkt dorthin.",
          },
          {
            term: "Sentry",
            text: "Fehlerüberwachung. Wir richten Sentry so ein, dass sensible Daten vor dem Senden entfernt werden.",
          },
          {
            term: "Oracle Cloud",
            text: "Hosting der Infrastruktur. Die Daten liegen in deren Rechenzentren.",
          },
          {
            term: "SendPulse",
            text: "Transaktions-E-Mails (Bestätigung, Zurücksetzen des Passworts).",
          },
        ],
      },
      {
        id: "cookies",
        heading: "Cookies",
        items: [
          "Wir setzen nur die Cookies, die der Dienst zum Funktionieren braucht: sichere httpOnly-Cookies, die dich in deinem Konto und deinen Arbeitsbereichen angemeldet halten, und eines, das sich deine Sprache merkt.",
          "Deine Einstellungen zu Design und Layout bleiben in deinem Browser und werden nie an uns gesendet.",
          "Wir verwenden keine Tracking-Cookies und keine Analyse-Skripte Dritter.",
          "Es gibt keinen Cookie-Banner, weil wir nichts Aufdringliches offenzulegen haben.",
        ],
      },
      {
        id: "changes",
        heading: "Änderungen dieser Erklärung",
        items: [
          "Ändern wir diese Erklärung wesentlich, informieren wir dich mindestens 14 Tage vorher per E-Mail.",
          "Kleinere Klarstellungen können ohne Ankündigung erfolgen. Das Datum oben zeigt die aktuelle Fassung.",
        ],
      },
    ],
  },
};

export const TERMS: Record<Locale, LegalDoc> = {
  en: {
    updated: "2026-05",
    intro:
      "These terms cover your use of Calyphant. By creating an account, you agree to them. We try to keep them readable; if anything is unclear, email us.",
    email: "hello@calyphant.com",
    sections: [
      {
        id: "service",
        heading: "The service",
        items: [
          "Calyphant is a web-based PostgreSQL database management platform.",
          "We provide tools to browse, edit, and monitor your databases, manage schema migrations, and collaborate with your team.",
          "The service requires an active internet connection and a supported browser (current versions of Chrome, Firefox, Safari, and Edge).",
          "We offer a free plan and paid plans as described on our pricing page.",
        ],
      },
      {
        id: "account",
        heading: "Your account",
        items: [
          "You must be 16 or older to create an account.",
          "You're responsible for keeping your login credentials secure. Use a strong password and enable any 2FA we offer.",
          "You are responsible for everything that happens under your account. If you suspect unauthorized access, contact us immediately.",
          "You may not share accounts between multiple people. Each person should have their own.",
        ],
      },
      {
        id: "use",
        heading: "Acceptable use",
        items: [
          "Use Calyphant for lawful purposes only.",
          "Do not attempt to access databases you do not have permission to access.",
          "Do not use the service to store or process data that violates applicable laws (GDPR, NDPR, etc.).",
          "Do not attempt to reverse-engineer, scrape, or abuse the platform's API beyond normal usage.",
          "Do not use the AI features to generate content that violates our acceptable use policy.",
        ],
      },
      {
        id: "data",
        heading: "Your data",
        items: [
          "You own your data. We do not claim any rights to the data in your databases or workspace.",
          "You grant us a limited license to process your data only as necessary to provide the service.",
          "You are responsible for ensuring you have the right to connect the databases you connect.",
          "You are responsible for compliance with data protection laws governing the data you store.",
        ],
      },
      {
        id: "billing",
        heading: "Payments and billing",
        items: [
          "Paid plans are billed monthly. Payments are processed by Flutterwave.",
          "All prices are displayed on our pricing page. We'll notify you of price changes at least 30 days in advance.",
          "Refunds are handled case by case. Contact us within 7 days of a charge if you have an issue.",
          "If your payment fails, we'll notify you and give you 7 days to update your payment method before downgrading your account.",
        ],
      },
      {
        id: "availability",
        heading: "Service availability",
        items: [
          "We aim for 99.5% uptime but do not provide a formal SLA on non-enterprise plans.",
          "We perform maintenance occasionally, usually announced in advance. Emergency maintenance may happen without notice.",
          "We are not responsible for downtime caused by third-party services (your database provider, Flutterwave, etc.).",
        ],
      },
      {
        id: "termination",
        heading: "Termination",
        items: [
          "You can delete your account at any time from your settings. Your data will be deleted within 30 days.",
          "We reserve the right to suspend or terminate accounts that violate these terms, with notice where practical.",
          "If we shut down the service, we'll give at least 60 days' notice and provide a data export.",
        ],
      },
      {
        id: "liability",
        heading: "Liability",
        items: [
          "Calyphant is provided 'as is'. We are not liable for any data loss, business interruption, or other damages arising from use of the service.",
          "Always maintain your own backups of critical databases, independent of Calyphant's backup feature.",
          "Our total liability to you is limited to the amount you paid us in the last 12 months.",
        ],
      },
      {
        id: "changes",
        heading: "Changes",
        items: [
          "We may update these terms from time to time. Material changes will be communicated by email at least 14 days in advance.",
          "Continued use of the service after that date means you accept the new terms.",
        ],
      },
    ],
  },
  de: {
    updated: "2026-05",
    intro:
      "Diese Bedingungen regeln deine Nutzung von Calyphant. Mit dem Anlegen eines Kontos stimmst du ihnen zu. Wir halten sie so verständlich wie möglich; ist etwas unklar, schreib uns.",
    email: "hello@calyphant.com",
    sections: [
      {
        id: "service",
        heading: "Der Dienst",
        items: [
          "Calyphant ist eine webbasierte Plattform zur Verwaltung von PostgreSQL-Datenbanken.",
          "Wir bieten Werkzeuge, um deine Datenbanken zu durchsuchen, zu bearbeiten und zu überwachen, Schemamigrationen zu verwalten und mit deinem Team zusammenzuarbeiten.",
          "Der Dienst braucht eine aktive Internetverbindung und einen unterstützten Browser (aktuelle Versionen von Chrome, Firefox, Safari und Edge).",
          "Wir bieten einen kostenlosen Tarif und kostenpflichtige Tarife, wie auf unserer Preisseite beschrieben.",
        ],
      },
      {
        id: "account",
        heading: "Dein Konto",
        items: [
          "Du musst mindestens 16 Jahre alt sein, um ein Konto anzulegen.",
          "Du bist dafür verantwortlich, deine Zugangsdaten sicher zu halten. Nutze ein starkes Passwort und aktiviere jede Zwei-Faktor-Anmeldung, die wir anbieten.",
          "Du bist für alles verantwortlich, was über dein Konto geschieht. Vermutest du unbefugten Zugriff, melde dich sofort bei uns.",
          "Konten dürfen nicht von mehreren Personen geteilt werden. Jede Person braucht ein eigenes.",
        ],
      },
      {
        id: "use",
        heading: "Zulässige Nutzung",
        items: [
          "Nutze Calyphant nur für rechtmäßige Zwecke.",
          "Versuche nicht, auf Datenbanken zuzugreifen, für die du keine Berechtigung hast.",
          "Speichere oder verarbeite mit dem Dienst keine Daten, die gegen geltendes Recht verstoßen (DSGVO, NDPR usw.).",
          "Versuche nicht, die Plattform zurückzuentwickeln, auszulesen oder ihre API über die normale Nutzung hinaus zu missbrauchen.",
          "Erzeuge mit den KI-Funktionen keine Inhalte, die gegen unsere Nutzungsrichtlinie verstoßen.",
        ],
      },
      {
        id: "data",
        heading: "Deine Daten",
        items: [
          "Deine Daten gehören dir. Wir beanspruchen keine Rechte an den Daten in deinen Datenbanken oder deinem Arbeitsbereich.",
          "Du räumst uns eine beschränkte Lizenz ein, deine Daten nur so weit zu verarbeiten, wie es für den Dienst nötig ist.",
          "Du stellst sicher, dass du berechtigt bist, die Datenbanken zu verbinden, die du verbindest.",
          "Du bist für die Einhaltung der Datenschutzgesetze verantwortlich, die für deine gespeicherten Daten gelten.",
        ],
      },
      {
        id: "billing",
        heading: "Zahlung und Abrechnung",
        items: [
          "Kostenpflichtige Tarife werden monatlich abgerechnet. Zahlungen wickelt Flutterwave ab.",
          "Alle Preise stehen auf unserer Preisseite. Über Preisänderungen informieren wir dich mindestens 30 Tage im Voraus.",
          "Erstattungen prüfen wir im Einzelfall. Melde dich innerhalb von 7 Tagen nach einer Abbuchung, wenn es ein Problem gibt.",
          "Schlägt eine Zahlung fehl, benachrichtigen wir dich und geben dir 7 Tage, um deine Zahlungsmethode zu aktualisieren, bevor wir dein Konto herabstufen.",
        ],
      },
      {
        id: "availability",
        heading: "Verfügbarkeit",
        items: [
          "Wir streben 99,5 % Verfügbarkeit an, geben außerhalb von Enterprise-Tarifen aber kein formelles SLA.",
          "Wartungen führen wir gelegentlich durch und kündigen sie meist vorher an. Notfallwartungen können ohne Ankündigung erfolgen.",
          "Für Ausfälle durch Dienste Dritter (deinen Datenbankanbieter, Flutterwave usw.) sind wir nicht verantwortlich.",
        ],
      },
      {
        id: "termination",
        heading: "Beendigung",
        items: [
          "Du kannst dein Konto jederzeit in den Einstellungen löschen. Deine Daten werden innerhalb von 30 Tagen gelöscht.",
          "Wir behalten uns vor, Konten zu sperren oder zu kündigen, die gegen diese Bedingungen verstoßen, wo möglich mit Vorankündigung.",
          "Stellen wir den Dienst ein, kündigen wir das mindestens 60 Tage vorher an und stellen einen Datenexport bereit.",
        ],
      },
      {
        id: "liability",
        heading: "Haftung",
        items: [
          "Calyphant wird so bereitgestellt, wie es ist. Wir haften nicht für Datenverlust, Betriebsunterbrechungen oder andere Schäden aus der Nutzung des Dienstes.",
          "Halte für wichtige Datenbanken immer eigene Backups vor, unabhängig von der Backup-Funktion von Calyphant.",
          "Unsere Gesamthaftung dir gegenüber ist auf den Betrag begrenzt, den du uns in den letzten 12 Monaten gezahlt hast.",
        ],
      },
      {
        id: "changes",
        heading: "Änderungen",
        items: [
          "Wir können diese Bedingungen von Zeit zu Zeit anpassen. Wesentliche Änderungen teilen wir mindestens 14 Tage vorher per E-Mail mit.",
          "Nutzt du den Dienst nach diesem Datum weiter, gelten die neuen Bedingungen als angenommen.",
        ],
      },
    ],
  },
};
