import Link from "next/link";
import styles from "../marketing.module.css";

export const metadata = {
  title: "Privacy Policy — MetricsFlo",
  description: "How MetricsFlo collects, uses, secures, and deletes connected marketing data."
};

export default function PrivacyPage() {
  return (
    <div className={styles.site} dir="ltr">
      <article className={styles.legal}>
        <header className={styles.legalHeader}>
          <Link href="/" className={styles.brand}>Metrics<span>Flo</span></Link>
          <Link href="/" className={styles.textLink}>Back to home</Link>
        </header>
        <p className={styles.legalMeta}>Effective December 21, 2026</p>
        <h1>Privacy Policy</h1>
        <p>MetricsFlo is a marketing analytics and campaign management platform. This policy explains how we handle information when an authorized user connects advertising, analytics, or commerce accounts.</p>

        <h2>Information we process</h2>
        <p>We may process account identifiers, campaign structures, budgets, bids, ads, creatives, audiences, pixels, performance reports, web analytics, orders, revenue, and related metadata provided through authorized platform APIs. We also process basic account and workspace information needed to operate the service.</p>

        <h2>How we use information</h2>
        <ul>
          <li>Display unified dashboards and performance reports.</li>
          <li>Calculate marketing metrics such as spend, conversions, CPA, revenue, and ROAS.</li>
          <li>Identify trends, anomalies, risks, and optimization opportunities.</li>
          <li>Perform campaign actions requested or explicitly approved by an authorized user.</li>
          <li>Protect the platform, troubleshoot issues, and maintain service reliability.</li>
        </ul>

        <h2>TikTok data and APIs</h2>
        <p>MetricsFlo accesses TikTok data only after the TikTok account holder or advertiser completes OAuth authorization. Depending on the permissions granted, MetricsFlo may read advertiser, campaign, ad group, ad, audience, creative, pixel, conversion, and reporting data. Where write permissions are granted, MetricsFlo may perform campaign management actions only for authorized accounts and within the controls presented to the user.</p>

        <h2>Security and access control</h2>
        <p>Connected credentials are encrypted. Data access is scoped to the user&apos;s active workspace and authorized accounts. We apply access controls and do not sell connected advertising data. We do not share it with unauthorized third parties.</p>

        <h2>Retention and deletion</h2>
        <p>We retain data only as needed to provide the service, meet legal obligations, resolve disputes, and protect the platform. Users may disconnect a provider to stop future API access. Requests to delete an account or connected data can be submitted by email to our privacy contact. We will verify the requester&apos;s authority before deleting workspace or connected-platform data.</p>

        <h2>User choices</h2>
        <p>Users can review connected accounts, revoke provider authorization, disconnect integrations, and stop future collection. Revoking access on TikTok or another provider also prevents MetricsFlo from making new API requests with that authorization.</p>

        <h2>Service providers and legal requirements</h2>
        <p>We may use infrastructure and security providers to host and operate MetricsFlo. These providers process information only to deliver their services. We may disclose information where required by law or necessary to protect users, the public, or the integrity of the service.</p>

        <h2>Changes to this policy</h2>
        <p>We may update this policy as the platform evolves. The effective date above will be updated when material changes are published.</p>

        <h2>Contact</h2>
        <p>For privacy questions, access requests, or deletion requests, email <a href="mailto:ahmed.ashraf.aa413@gmail.com">ahmed.ashraf.aa413@gmail.com</a>.</p>
      </article>
    </div>
  );
}
