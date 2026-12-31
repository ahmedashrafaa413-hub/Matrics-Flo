"use client";

import PlatformLogo from "../../components/PlatformLogo";
import GoogleAdsConnection from "../../components/GoogleAdsConnection";
import GtmConnection from "../../components/GtmConnection";
import CrmConnection from "../../components/CrmConnection";
import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle, AlertTriangle, RefreshCw, Circle } from "lucide-react";
import { apiGet } from "../../lib/api";
import { getSetting, saveSetting, removeSetting } from "../../lib/storage";

const COMING_SOON = [
  { name: "Shopify",     iconBg: "#96BF48", desc: "Revenue, orders, products",          platform: "shopify"    },
];

const MetaIcon = () => <PlatformLogo platform="meta" size={26}/>;
const GA4Icon = () => <PlatformLogo platform="ga4" size={26}/>;
const SnapchatIcon = () => <PlatformLogo platform="snapchat" size={26}/>;
const TikTokIcon = () => <PlatformLogo platform="tiktok" size={26}/>;
const GoogleAdsIcon = () => <PlatformLogo platform="google-ads" size={26}/>;
const ShopifyIcon = () => <PlatformLogo platform="shopify" size={26}/>;

function ConnectionsPageInner() {
  const searchParams = useSearchParams();

  const [accounts,        setAccounts]        = useState([]);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [metaStatus,      setMetaStatus]      = useState("");
  const [metaLoading,     setMetaLoading]     = useState(false);
  const [metaConnected,   setMetaConnected]   = useState(false);

  const [gaStatus,        setGaStatus]        = useState("");
  const [gaConnected,     setGaConnected]     = useState(false);
  const [gaProperty,      setGaProperty]      = useState("");

  const [sallaConnected,  setSallaConnected]  = useState(false);
  const [snapConnected,   setSnapConnected]   = useState(false);
  const [snapAccount,     setSnapAccount]     = useState("");
  const [snapStatus,      setSnapStatus]      = useState("");
  const [tiktokConnected, setTiktokConnected] = useState(false);
  const [tiktokAccounts,  setTiktokAccounts]  = useState([]);
  const [tiktokAccount,   setTiktokAccount]   = useState("");
  const [selectedTiktok,  setSelectedTiktok]  = useState("");
  const [tiktokStatus,    setTiktokStatus]    = useState("");

  useEffect(() => {
    // Show success/error from OAuth callback URL params
    const snapError   = searchParams.get("snapchat_error");
    const snapSuccess = searchParams.get("snapchat");
    const tiktokError = searchParams.get("tiktok_error");
    const tiktokSuccess = searchParams.get("tiktok");
    if (snapError) {
      setSnapStatus("error:" + snapError);
    } else if (snapSuccess === "connected") {
      setSnapStatus("success:Connected successfully");
    }
    if (tiktokError) setTiktokStatus("error:" + tiktokError);
    else if (tiktokSuccess === "connected") setTiktokStatus("success:Connected successfully");
    loadConnectionStatus();
  }, []);

  async function loadConnectionStatus() {
    setMetaLoading(true);
    try {
      const data = await apiGet("/api/connections/status");
      const providers = data.providers || {};
      const list = providers.meta?.accounts || [];
      setAccounts(list);
      const saved = getSetting("primary_meta_account", "");
      const savedExists = list.some((account) => account.id === saved);
      const def = (savedExists && saved) || list?.[0]?.id || "";
      setSelectedAccount(def);
      if (def) saveSetting("primary_meta_account", def);
      setMetaConnected(Boolean(providers.meta?.connected));
      setMetaStatus(
        providers.meta?.connected ? "Connected successfully" : "Not connected"
      );

      setGaConnected(Boolean(providers.ga4?.connected));
      setGaProperty(providers.ga4?.property_name || "");
      setGaStatus(
        providers.ga4?.connected ? "Connected successfully" : "Not connected"
      );

      setSallaConnected(Boolean(providers.salla?.connected));
      setSnapConnected(Boolean(providers.snapchat?.connected));
      setSnapAccount(providers.snapchat?.account_name || "");
      setTiktokConnected(Boolean(providers.tiktok?.connected));
      const tiktokList = providers.tiktok?.accounts || [];
      setTiktokAccounts(tiktokList);
      setTiktokAccount(providers.tiktok?.account_name || "");
      const savedTiktok = getSetting("primary_tiktok_account", "");
      const tiktokDefault = tiktokList.some((account) => account.id === savedTiktok)
        ? savedTiktok
        : tiktokList?.[0]?.id || "";
      setSelectedTiktok(tiktokDefault);
      if (tiktokDefault) saveSetting("primary_tiktok_account", tiktokDefault);
    } catch (e) {
      setMetaConnected(false);
      setMetaStatus(e.message || "Not connected");
      setGaConnected(false);
      setGaStatus("Not connected");
      setSallaConnected(false);
      setSnapConnected(false);
      setSnapAccount("");
      setTiktokConnected(false);
      setTiktokAccounts([]);
      setTiktokAccount("");
      setSelectedTiktok("");
    } finally {
      setMetaLoading(false);
    }
  }

  function handleSelect(value) {
    setSelectedAccount(value);
    saveSetting("primary_meta_account", value);
    setMetaStatus("Primary account saved");
  }

  return (
    <div className="page-shell" dir="ltr">

      {/* ── Header ── */}
      <div style={{ marginBottom: 32 }}>
        <span style={{
          display: "inline-flex", alignItems: "center", gap: 6,
          fontSize: 11, fontWeight: 700, textTransform: "uppercase",
          letterSpacing: "0.8px", color: "var(--accent)",
          background: "rgba(6,214,160,0.08)", border: "1px solid rgba(6,214,160,0.2)",
          padding: "5px 12px", borderRadius: 999, marginBottom: 12
        }}>
          <span style={{ width: 6, height: 6, background: "var(--accent)", borderRadius: "50%" }} />
          Integrations
        </span>
        <h1 style={{
          fontFamily: "'Space Grotesk', sans-serif", fontSize: 30,
          fontWeight: 700, letterSpacing: "-0.5px", color: "var(--text)", marginBottom: 8
        }}>
          Platform Connections
        </h1>
        <p style={{ color: "var(--muted)", fontSize: 14 }}>
          Connect your marketing platforms and data sources to unlock full analytics.
        </p>
      </div>

      <CrmConnection />
      <GoogleAdsConnection />
      <GtmConnection />

      {/* ── Active Platforms ── */}
      <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 24 }}>

        {/* META */}
        <div className={`platform-card platform-meta${metaConnected ? " connected" : ""}`} style={{
          background: "var(--card)",
          border: metaConnected ? "1px solid rgba(24,119,242,0.25)" : "1px solid var(--border)",
          borderRadius: "var(--radius-xl)", overflow: "hidden", position: "relative"
        }}>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "22px 24px", borderBottom: metaConnected ? "1px solid var(--border)" : "none"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div className="platform-icon platform-meta" style={{
                width: 44, height: 44, borderRadius: 12, background: "rgba(24,119,242,0.12)",
                border: "1px solid rgba(24,119,242,0.3)",
                display: "flex", alignItems: "center", justifyContent: "center",
                flexShrink: 0, boxShadow: "0 0 16px rgba(24,119,242,0.2)"
              }}><MetaIcon /></div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h2 style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 17, fontWeight: 700, color: "var(--text)" }}>
                    Meta Ads
                  </h2>
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999,
                    background: metaConnected ? "rgba(6,214,160,0.1)" : "rgba(244,63,94,0.1)",
                    border: metaConnected ? "1px solid rgba(6,214,160,0.25)" : "1px solid rgba(244,63,94,0.25)",
                    color: metaConnected ? "var(--accent)" : "var(--red)"
                  }}>
                    {metaConnected
                      ? <><CheckCircle2 size={10} style={{ verticalAlign:"middle" }} /> Connected</>
                      : <><Circle size={10} style={{ verticalAlign:"middle" }} /> Not Connected</>}
                  </span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>
                  Facebook & Instagram — campaigns, ad sets, ads, insights
                </p>
              </div>
            </div>
            <a href="/api/meta/auth" style={{
              background: "linear-gradient(135deg, #1877F2, #0d5bb5)",
              color: "white", border: "none", padding: "10px 18px",
              borderRadius: "var(--radius-md)", fontWeight: 700, fontSize: 13,
              cursor: "pointer", textDecoration: "none", whiteSpace: "nowrap",
              boxShadow: "0 0 16px rgba(24,119,242,0.25)"
            }}>
              {metaConnected ? "Reconnect" : "Connect Meta"}
            </a>
          </div>

          {metaConnected && (
            <div style={{ padding: "20px 24px" }}>
              <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <label style={{
                    display: "block", fontSize: 11, fontWeight: 700,
                    color: "var(--muted)", textTransform: "uppercase",
                    letterSpacing: "1px", marginBottom: 8
                  }}>Primary Ad Account</label>
                  <select
                    value={selectedAccount}
                    onChange={(e) => handleSelect(e.target.value)}
                    style={{
                      width: "100%", background: "rgba(255,255,255,0.04)",
                      color: "var(--text)", border: "1px solid var(--border-2)",
                      borderRadius: "var(--radius-md)", padding: "11px 14px",
                      fontSize: 14, fontWeight: 500, fontFamily: "inherit",
                      outline: "none", cursor: "pointer"
                    }}
                  >
                    <option value="">Select account</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name} — {a.currency}</option>
                    ))}
                  </select>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={loadConnectionStatus} disabled={metaLoading} style={{
                    background: "var(--glass-2)", color: "var(--text)",
                    border: "1px solid var(--border-2)", padding: "11px 16px",
                    borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 600,
                    cursor: "pointer", fontFamily: "inherit"
                  }}>
                    <RefreshCw size={13} style={{ marginInlineEnd: 5, verticalAlign:"middle" }} />
                    {metaLoading ? "Loading..." : "Refresh"}
                  </button>
                  <button onClick={() => { removeSetting("primary_meta_account"); setSelectedAccount(""); }} style={{
                    background: "transparent", color: "var(--muted)",
                    border: "1px solid var(--border)", padding: "11px 16px",
                    borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 600,
                    cursor: "pointer", fontFamily: "inherit"
                  }}>
                    Clear
                  </button>
                </div>
              </div>
              {metaStatus && (
                <p style={{ marginTop: 12, fontSize: 13, fontWeight: 600, color: metaConnected ? "var(--accent)" : "var(--red)", display:"flex", alignItems:"center", gap:5 }}>
                  {metaConnected ? <CheckCircle2 size={13} /> : <XCircle size={13} />} {metaStatus}
                </p>
              )}
            </div>
          )}
        </div>

        {/* GA4 */}
        <div className={`platform-card platform-ga4${gaConnected ? " connected" : ""}`} style={{
          background: "var(--card)",
          border: gaConnected ? "1px solid rgba(249,171,0,0.25)" : "1px solid var(--border)",
          borderRadius: "var(--radius-xl)", overflow: "hidden", position: "relative"
        }}>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "22px 24px", borderBottom: gaConnected ? "1px solid var(--border)" : "none"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div className="platform-icon platform-ga4" style={{
                width: 44, height: 44, borderRadius: 12,
                background: "linear-gradient(135deg, rgba(249,171,0,0.15), rgba(227,116,0,0.15))",
                border: "1px solid rgba(249,171,0,0.3)",
                display: "flex", alignItems: "center", justifyContent: "center",
                flexShrink: 0, boxShadow: "0 0 16px rgba(249,171,0,0.2)"
              }}><GA4Icon /></div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h2 style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 17, fontWeight: 700, color: "var(--text)" }}>
                    Google Analytics 4
                  </h2>
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999,
                    background: gaConnected ? "rgba(6,214,160,0.1)" : "rgba(244,63,94,0.1)",
                    border: gaConnected ? "1px solid rgba(6,214,160,0.25)" : "1px solid rgba(244,63,94,0.25)",
                    color: gaConnected ? "var(--accent)" : "var(--red)"
                  }}>
                    {gaConnected
                      ? <><CheckCircle2 size={10} style={{ verticalAlign:"middle" }} /> Connected</>
                      : <><Circle size={10} style={{ verticalAlign:"middle" }} /> Not Connected</>}
                  </span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>
                  {gaConnected && gaProperty ? `Active: ${gaProperty}` : "Sessions, conversions, traffic sources, realtime"}
                </p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {gaConnected && (
                <a href="/ga" style={{
                  background: "var(--glass-2)", color: "var(--text)",
                  border: "1px solid var(--border-2)", padding: "10px 16px",
                  borderRadius: "var(--radius-md)", fontWeight: 600, fontSize: 13,
                  cursor: "pointer", textDecoration: "none"
                }}>
                  Open Dashboard
                </a>
              )}
              <a href="/api/ga/auth" style={{
                background: "linear-gradient(135deg, #E37400, #b85c00)",
                color: "white", border: "none", padding: "10px 18px",
                borderRadius: "var(--radius-md)", fontWeight: 700, fontSize: 13,
                cursor: "pointer", textDecoration: "none", whiteSpace: "nowrap",
                boxShadow: "0 0 16px rgba(227,116,0,0.25)"
              }}>
                {gaConnected ? "Reconnect" : "Connect GA4"}
              </a>
            </div>
          </div>
          {gaConnected && (
            <div style={{ padding: "16px 24px", display: "flex", alignItems: "center", gap: 12 }}>
              <button onClick={loadConnectionStatus} disabled={metaLoading} style={{
                background: "var(--glass-2)", color: "var(--text)",
                border: "1px solid var(--border-2)", padding: "9px 16px",
                borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 600,
                cursor: "pointer", fontFamily: "inherit",
                display:"flex", alignItems:"center", gap:6
              }}>
                <RefreshCw size={13} /> Refresh Status
              </button>
              <span style={{ fontSize: 13, color: "var(--accent)", fontWeight: 600, display:"flex", alignItems:"center", gap:5 }}>
                <CheckCircle2 size={13} /> {gaStatus}
              </span>
            </div>
          )}
        </div>

        {/* SALLA */}
        <div style={{
          background: "var(--card)", 
          border: sallaConnected ? "1px solid rgba(6,214,160,0.25)" : "1px solid var(--border)",
          borderRadius: "var(--radius-xl)", overflow: "hidden"
        }}>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "22px 24px"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div style={{
                width: 44, height: 44, borderRadius: 12,
                background: "linear-gradient(135deg,#7C3AED,#5B21B6)",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 16, fontWeight: 900, color: "white", flexShrink: 0,
                boxShadow: "0 0 16px rgba(124,58,237,0.3)"
              }}><PlatformLogo platform="salla" size={26}/></div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h2 style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 17, fontWeight: 700, color: "var(--text)" }}>
                    Salla Store
                  </h2>
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999,
                    background: sallaConnected ? "rgba(6,214,160,0.1)" : "rgba(99,102,241,0.1)",
                    border: sallaConnected ? "1px solid rgba(6,214,160,0.25)" : "1px solid rgba(99,102,241,0.25)",
                    color: sallaConnected ? "var(--accent)" : "#a5b4fc"
                  }}>
                    {sallaConnected
                      ? <><CheckCircle2 size={10} style={{ verticalAlign:"middle" }} /> Connected</>
                      : <><Circle size={10} style={{ verticalAlign:"middle" }} /> Ready to Connect</>}
                  </span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>
                  Orders, revenue, customers — enables real ROAS calculation
                </p>
              </div>
            </div>
            <a href="/api/salla/auth" style={{
              background: "linear-gradient(135deg, #7C3AED, #5B21B6)",
              color: "white", border: "none", padding: "10px 18px",
              borderRadius: "var(--radius-md)", fontWeight: 700, fontSize: 13,
              cursor: "pointer", textDecoration: "none", whiteSpace: "nowrap",
              boxShadow: "0 0 16px rgba(124,58,237,0.25)"
            }}>
              {sallaConnected ? "Reconnect" : "Connect Salla"}
            </a>
          </div>
        </div>
      </div>

      {/* ── Snapchat Ads ── */}
      <div style={{ marginBottom: 24 }}>
        <div className={`platform-card platform-snapchat${snapConnected ? " connected" : ""}`} style={{
          background: "var(--card)",
          border: snapConnected ? "1px solid rgba(255,252,0,0.3)" : "1px solid var(--border)",
          borderRadius: "var(--radius-xl)", overflow: "hidden", position: "relative"
        }}>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "22px 24px"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div className="platform-icon platform-snapchat" style={{
                width: 44, height: 44, borderRadius: 12, background: "#FFFC00",
                display: "flex", alignItems: "center", justifyContent: "center",
                flexShrink: 0, boxShadow: "0 0 16px rgba(255,252,0,0.3)"
              }}><SnapchatIcon /></div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h2 style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 17, fontWeight: 700, color: "var(--text)" }}>
                    Snapchat Ads
                  </h2>
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999,
                    background: snapConnected ? "rgba(255,252,0,0.08)" : "rgba(99,102,241,0.1)",
                    border: snapConnected ? "1px solid rgba(255,252,0,0.3)" : "1px solid rgba(99,102,241,0.25)",
                    color: snapConnected ? "#E6E300" : "#a5b4fc"
                  }}>
                    {snapConnected
                      ? <><CheckCircle2 size={10} style={{ verticalAlign:"middle" }} /> Connected</>
                      : <><Circle size={10} style={{ verticalAlign:"middle" }} /> Ready to Connect</>}
                  </span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>
                  {snapConnected && snapAccount
                    ? `Active: ${snapAccount}`
                    : "Campaigns, ad squads, ads — hook rate, hold rate, completion"}
                </p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {snapConnected && (
                <a href="/snapchat" style={{
                  background: "var(--glass-2)", color: "var(--text)",
                  border: "1px solid var(--border-2)", padding: "10px 16px",
                  borderRadius: "var(--radius-md)", fontWeight: 600, fontSize: 13,
                  cursor: "pointer", textDecoration: "none"
                }}>
                  Open Dashboard
                </a>
              )}
              <a href="/api/snapchat/auth" style={{
                background: "linear-gradient(135deg, #E6E300, #b8b500)",
                color: "#000", border: "none", padding: "10px 18px",
                borderRadius: "var(--radius-md)", fontWeight: 700, fontSize: 13,
                cursor: "pointer", textDecoration: "none", whiteSpace: "nowrap",
                boxShadow: "0 0 16px rgba(255,252,0,0.2)"
              }}>
                {snapConnected ? "Reconnect" : "Connect Snapchat"}
              </a>
            </div>
          </div>
        </div>

        {/* OAuth callback status */}
        {snapStatus && (
          <div style={{
            marginTop: 10, padding: "10px 16px", borderRadius: "var(--radius-md)",
            fontSize: 13, fontWeight: 500,
            background: snapStatus.startsWith("error:")
              ? "rgba(239,68,68,0.08)" : "rgba(6,214,160,0.08)",
            border: snapStatus.startsWith("error:")
              ? "1px solid rgba(239,68,68,0.3)" : "1px solid rgba(6,214,160,0.3)",
            color: snapStatus.startsWith("error:") ? "#f87171" : "#06d6a0"
          }}>
            {snapStatus.startsWith("error:")
              ? <><AlertTriangle size={13} style={{ verticalAlign:"middle" }} /> {snapStatus.slice(6)}</>
              : <><CheckCircle2 size={13} style={{ verticalAlign:"middle" }} /> {snapStatus.slice(8)}</>}
          </div>
        )}
      </div>

      {/* ── TikTok Ads ── */}
      <div style={{ marginBottom: 24 }}>
        <div className={`platform-card${tiktokConnected ? " connected" : ""}`} style={{
          background: "var(--card)",
          border: tiktokConnected ? "1px solid rgba(37,244,238,0.3)" : "1px solid var(--border)",
          borderRadius: "var(--radius-xl)", overflow: "hidden"
        }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "22px 24px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: "#010101", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 16px rgba(37,244,238,0.18)" }}>
                <TikTokIcon />
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h2 style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 17, fontWeight: 700, color: "var(--text)" }}>TikTok Ads</h2>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: tiktokConnected ? "rgba(6,214,160,0.1)" : "rgba(244,63,94,0.1)", border: tiktokConnected ? "1px solid rgba(6,214,160,0.25)" : "1px solid rgba(244,63,94,0.25)", color: tiktokConnected ? "var(--accent)" : "var(--red)" }}>
                    {tiktokConnected ? <><CheckCircle2 size={10} style={{ verticalAlign:"middle" }} /> Connected</> : <><Circle size={10} style={{ verticalAlign:"middle" }} /> Not Connected</>}
                  </span>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>
                  {tiktokConnected && tiktokAccount ? `Active: ${tiktokAccount}` : "Campaigns, ad groups, ads, audiences, creatives and reporting"}
                </p>
              </div>
            </div>
            <a href="/api/tiktok/auth" style={{ background: "linear-gradient(135deg, #25F4EE, #FE2C55)", color: "#fff", padding: "10px 18px", borderRadius: "var(--radius-md)", fontWeight: 700, fontSize: 13, textDecoration: "none", whiteSpace: "nowrap" }}>
              {tiktokConnected ? "Reconnect" : "Connect TikTok"}
            </a>
          </div>
          {tiktokConnected && tiktokAccounts.length > 0 && (
            <div style={{ padding: "18px 24px", borderTop: "1px solid var(--border)" }}>
              <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "1px", marginBottom: 8 }}>
                TikTok Ad Account ({tiktokAccounts.length})
              </label>
              <select
                value={selectedTiktok}
                onChange={(event) => {
                  setSelectedTiktok(event.target.value);
                  saveSetting("primary_tiktok_account", event.target.value);
                }}
                style={{ width: "100%", background: "rgba(255,255,255,0.04)", color: "var(--text)", border: "1px solid var(--border-2)", borderRadius: "var(--radius-md)", padding: "11px 14px", fontSize: 14, fontWeight: 500, fontFamily: "inherit", outline: "none" }}
              >
                {tiktokAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} — {account.currency || "USD"}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {tiktokStatus && (
          <div style={{ marginTop: 10, padding: "10px 16px", borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 500, background: tiktokStatus.startsWith("error:") ? "rgba(239,68,68,0.08)" : "rgba(6,214,160,0.08)", border: tiktokStatus.startsWith("error:") ? "1px solid rgba(239,68,68,0.3)" : "1px solid rgba(6,214,160,0.3)", color: tiktokStatus.startsWith("error:") ? "#f87171" : "#06d6a0" }}>
            {tiktokStatus.startsWith("error:") ? <><AlertTriangle size={13} style={{ verticalAlign:"middle" }} /> {tiktokStatus.slice(6)}</> : <><CheckCircle2 size={13} style={{ verticalAlign:"middle" }} /> {tiktokStatus.slice(8)}</>}
          </div>
        )}
      </div>

      {/* ── Coming Soon ── */}
      <div>
        <p style={{
          fontSize: 11, fontWeight: 700, color: "var(--muted-2)",
          textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: 14
        }}>Coming Soon</p>
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(200px,1fr))",
          gap: 12
        }}>
          {COMING_SOON.map((p) => (
            <div key={p.name} style={{
              background: "var(--card)",
              border: "1px solid var(--border)", borderRadius: "var(--radius-lg)",
              padding: "20px", display: "flex", flexDirection: "column",
              gap: 10, opacity: 0.6
            }}>
              <div style={{
                width: 40, height: 40, borderRadius: 10, background: p.iconBg,
                display: "flex", alignItems: "center", justifyContent: "center",
              }}>
                {p.platform === "google-ads" && <GoogleAdsIcon />}
                {p.platform === "tiktok" && <TikTokIcon />}
                {p.platform === "shopify" && <ShopifyIcon />}
              </div>
              <div>
                <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>{p.name}</h3>
                <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>{p.desc}</p>
              </div>
              <span style={{
                fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999,
                background: "var(--glass-2)", border: "1px solid var(--border)",
                color: "var(--muted)", width: "fit-content"
              }}>Coming Soon</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ConnectionsPage() {
  return (
    <Suspense>
      <ConnectionsPageInner />
    </Suspense>
  );
}
