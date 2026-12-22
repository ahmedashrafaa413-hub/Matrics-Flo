import Link from "next/link";
import styles from "../marketing.module.css";

export const metadata = {
  title: "Terms of Service — MetricsFlo",
  description: "Terms governing access to and use of the MetricsFlo marketing intelligence platform."
};

export default function TermsPage() {
  return (
    <div className={styles.site} dir="ltr">
      <article className={styles.legal}>
        <header className={styles.legalHeader}>
          <Link href="/" className={styles.brand}>Metrics<span>Flo</span></Link>
          <Link href="/" className={styles.textLink}>Back to home</Link>
        </header>
        <p className={styles.legalMeta}>Effective December 21, 2026</p>
        <h1>Terms of Service</h1>
        <p>These Terms govern use of MetricsFlo, a marketing analytics and campaign management platform. By accessing the service, you agree to these Terms.</p>

        <h2>Authorized use</h2>
        <p>You may connect only advertising, analytics, commerce, or other accounts that you own or are authorized to manage. You are responsible for maintaining valid permissions and complying with each connected platform&apos;s terms and policies.</p>

        <h2>Connected platforms</h2>
        <p>MetricsFlo may connect to services including TikTok Ads, Meta Ads, Snapchat Ads, Google Ads, Google Analytics, Salla, and Shopify. Availability depends on third-party APIs, permissions, and service status. MetricsFlo is not affiliated with or endorsed by those platforms unless expressly stated.</p>

        <h2>Campaign actions</h2>
        <p>Where write access is enabled, MetricsFlo may create or update campaigns, ad groups, ads, creatives, audiences, pixels, budgets, bids, schedules, statuses, or automated rules at the direction of an authorized user. You remain responsible for reviewing actions, account settings, advertising content, spend, and results.</p>

        <h2>Acceptable use</h2>
        <p>You may not use MetricsFlo to access accounts without permission, violate platform policies, distribute malicious code, interfere with service operation, attempt to bypass security controls, or conduct unlawful advertising activity.</p>

        <h2>Data and credentials</h2>
        <p>You retain ownership of your business data. You grant MetricsFlo the limited right to process it to provide, secure, and improve the service. OAuth tokens and connected credentials are handled as described in our Privacy Policy.</p>

        <h2>Availability and recommendations</h2>
        <p>Analytics, forecasts, AI outputs, and optimization recommendations are decision-support tools and may contain errors or depend on incomplete third-party data. MetricsFlo does not guarantee a particular advertising outcome, revenue level, ROAS, or uninterrupted availability.</p>

        <h2>Suspension and termination</h2>
        <p>Access may be suspended where necessary to protect users, connected accounts, or the service; address a policy violation; or comply with law. Users may stop using the service and disconnect their accounts at any time.</p>

        <h2>Changes</h2>
        <p>We may update these Terms as MetricsFlo evolves. Continued use after updated Terms are published constitutes acceptance of the revised Terms.</p>

        <h2>Contact</h2>
        <p>Questions about these Terms or the service may be submitted by email to <a href="mailto:ahmed.ashraf.aa413@gmail.com">ahmed.ashraf.aa413@gmail.com</a>.</p>
      </article>
    </div>
  );
}
