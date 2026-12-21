import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bot,
  Check,
  Gauge,
  Layers3,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Zap
} from "lucide-react";
import styles from "./marketing.module.css";

const platforms = ["TikTok Ads", "Meta Ads", "Snapchat Ads", "Google Ads", "GA4", "Salla", "Shopify"];

const features = [
  {
    icon: BarChart3,
    title: "Unified performance intelligence",
    text: "Bring campaign, commerce, and web analytics into one decision-ready view."
  },
  {
    icon: Sparkles,
    title: "AI-powered recommendations",
    text: "Surface anomalies, wasted spend, scaling opportunities, and the next best action."
  },
  {
    icon: Gauge,
    title: "Campaign control",
    text: "Review performance and, with explicit approval, manage budgets, bids, and statuses."
  },
  {
    icon: Layers3,
    title: "Creative intelligence",
    text: "Compare hooks, formats, audiences, and conversion outcomes across every creative."
  },
  {
    icon: TrendingUp,
    title: "Full-funnel measurement",
    text: "Connect ad spend to sessions, conversions, orders, revenue, CPA, and ROAS."
  },
  {
    icon: ShieldCheck,
    title: "Secure by design",
    text: "Workspace-scoped access, encrypted credentials, OAuth authorization, and user control."
  }
];

export const metadata = {
  title: "MetricsFlo — Marketing Intelligence That Moves",
  description:
    "Unify advertising, analytics, and commerce data. Turn performance signals into clear decisions and controlled actions."
};

function BrandMark() {
  return (
    <span className={styles.brandMark} aria-hidden="true">
      <span />
      <span />
      <i />
    </span>
  );
}

export default function HomePage() {
  return (
    <div className={styles.site} dir="ltr">
      <header className={styles.header}>
        <Link href="/" className={styles.brand} aria-label="MetricsFlo home">
          <BrandMark />
          <span>Metrics<span>Flo</span></span>
        </Link>
        <nav className={styles.nav} aria-label="Main navigation">
          <a href="#platform">Platform</a>
          <a href="#security">Security</a>
          <a href="#integrations">Integrations</a>
        </nav>
        <div className={styles.headerActions}>
          <Link href="/login" className={styles.textLink}>Sign in</Link>
          <Link href="/signup" className={styles.smallCta}>Get started <ArrowRight size={15} /></Link>
        </div>
      </header>

      <main>
        <section className={styles.hero}>
          <div className={styles.heroGlow} />
          <div className={styles.heroCopy}>
            <div className={styles.eyebrow}><Zap size={14} /> Marketing intelligence, in motion</div>
            <h1>See every signal.<br /><span>Make the right move.</span></h1>
            <p>
              MetricsFlo unifies advertising, analytics, and commerce data—then turns it into
              clear insights, confident decisions, and controlled campaign actions.
            </p>
            <div className={styles.heroActions}>
              <Link href="/signup" className={styles.primaryCta}>Start with MetricsFlo <ArrowRight size={18} /></Link>
              <a href="#platform" className={styles.secondaryCta}>Explore the platform</a>
            </div>
            <div className={styles.trustRow}>
              <span><Check size={14} /> OAuth-secured</span>
              <span><Check size={14} /> Workspace isolated</span>
              <span><Check size={14} /> User-approved actions</span>
            </div>
          </div>

          <div className={styles.productVisual} aria-label="MetricsFlo dashboard preview">
            <div className={styles.visualTop}>
              <div className={styles.visualBrand}><BrandMark /> MetricsFlo</div>
              <span>Live intelligence</span>
            </div>
            <div className={styles.visualBody}>
              <aside>
                <i className={styles.activeRail} />
                <i /><i /><i /><i />
              </aside>
              <div className={styles.dashboard}>
                <div className={styles.dashboardHeading}>
                  <div><small>PERFORMANCE OVERVIEW</small><strong>Growth command center</strong></div>
                  <span>Last 30 days</span>
                </div>
                <div className={styles.kpis}>
                  <article><small>Revenue</small><strong>SAR 1.24M</strong><em>+18.4%</em></article>
                  <article><small>ROAS</small><strong>4.12×</strong><em>+0.46</em></article>
                  <article><small>Spend</small><strong>SAR 301K</strong><em className={styles.neutral}>On plan</em></article>
                </div>
                <div className={styles.chartCard}>
                  <div className={styles.chartMeta}><span>Revenue & spend</span><small>Daily trend</small></div>
                  <svg viewBox="0 0 620 190" role="img" aria-label="Performance trend chart">
                    <defs>
                      <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#31d7be" stopOpacity=".38" />
                        <stop offset="100%" stopColor="#31d7be" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path className={styles.gridLine} d="M0 35H620M0 90H620M0 145H620" />
                    <path className={styles.area} d="M0 153 C55 142 72 120 116 127 S180 98 226 105 S290 65 340 76 S415 48 465 58 S548 24 620 31 L620 190 L0 190Z" />
                    <path className={styles.line} d="M0 153 C55 142 72 120 116 127 S180 98 226 105 S290 65 340 76 S415 48 465 58 S548 24 620 31" />
                  </svg>
                </div>
                <div className={styles.insightBar}>
                  <span><Bot size={17} /> AI insight</span>
                  <p>TikTok prospecting efficiency improved 21%. Scale winning creatives while CPA remains below target.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.platformStrip} id="integrations">
          <p>One intelligence layer across your growth stack</p>
          <div>{platforms.map((platform) => <span key={platform}>{platform}</span>)}</div>
        </section>

        <section className={styles.section} id="platform">
          <div className={styles.sectionIntro}>
            <span>BUILT FOR PERFORMANCE TEAMS</span>
            <h2>From scattered data to a single growth system.</h2>
            <p>MetricsFlo helps teams understand what happened, why it happened, and what to do next.</p>
          </div>
          <div className={styles.featureGrid}>
            {features.map(({ icon: Icon, title, text }) => (
              <article key={title}>
                <div><Icon size={21} /></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.securitySection} id="security">
          <div>
            <span className={styles.sectionKicker}>CONTROLLED & SECURE</span>
            <h2>Your data. Your accounts. Your approval.</h2>
            <p>
              MetricsFlo only accesses accounts you explicitly authorize. Connections are scoped to
              your workspace, credentials are encrypted, and access can be revoked at any time.
            </p>
            <ul>
              <li><LockKeyhole size={17} /> Secure OAuth connections</li>
              <li><ShieldCheck size={17} /> Encrypted credential storage</li>
              <li><Check size={17} /> Explicit approval before sensitive actions</li>
            </ul>
          </div>
          <div className={styles.securityCard}>
            <div className={styles.shield}><ShieldCheck size={42} /></div>
            <strong>Built for responsible activation</strong>
            <p>Analysis can run continuously. Campaign changes stay controlled by the authorized account owner.</p>
            <span>Workspace security active</span>
          </div>
        </section>

        <section className={styles.finalCta}>
          <div>
            <span>READY TO MOVE WITH CLARITY?</span>
            <h2>Turn your marketing data into your next growth decision.</h2>
          </div>
          <Link href="/signup" className={styles.primaryCta}>Get started <ArrowRight size={18} /></Link>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.brand}><BrandMark /><span>Metrics<span>Flo</span></span></div>
        <p>Marketing intelligence for modern growth teams.</p>
        <div>
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/login">Sign in</Link>
        </div>
        <small>© {new Date().getFullYear()} MetricsFlo. All rights reserved.</small>
      </footer>
    </div>
  );
}
