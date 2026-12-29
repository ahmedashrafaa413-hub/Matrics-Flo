import { NextResponse } from "next/server";
import { requireUser } from "../../../../lib/serverAuth";
import { fetchSallaOrders } from "../../../../lib/sallaLive.mjs";
import { sallaHourly } from "../../../../lib/storePerformance.mjs";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { getCrmConnection } from "../../../../lib/crmConnection";
import { getSallaConnection } from "../../../../lib/sallaToken";
import { getGaConnection } from "../../../../lib/gaToken";
import { fetchCrmStore } from "../../../../lib/crmStore.mjs";
import { getStoreHours } from "../../../../lib/storeHoursData";
import { parseCustomRange } from "../../../../lib/mcpDateRange.mjs";
import { getRiyadhDateRange } from "../../../../lib/riyadhDateRange.mjs";

export const dynamic = "force-dynamic";

const RIYADH_TIMEZONE = "Asia/Riyadh";

function datePart(value) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: RIYADH_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(value));
  const part = (type) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function hourPart(value) {
  return Number(new Intl.DateTimeFormat("en-US", {
    timeZone: RIYADH_TIMEZONE,
    hour: "2-digit",
    hourCycle: "h23"
  }).format(new Date(value)));
}

function emptyHours() {
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    today_sales: null,
    yesterday_sales: null,
    today_orders: null,
    yesterday_orders: null,
    today_sessions: 0,
    yesterday_sessions: 0,
    today_conversions: 0,
    yesterday_conversions: 0
  }));
}

// In every row "today" is the chosen day and "yesterday" the day before it.
async function loadCrm({ workspace, crm }, rows, today, yesterday) {
  let live = null;
  if (today === getRiyadhDateRange("today").from) {
    // Without the CRM only the running hour is missing; the recorded hours still load.
    try {
      const { totals } = await fetchCrmStore({ endpoint: crm.endpoint, since: today, until: today });
      live = { orders: totals.valid_orders, revenue: totals.revenue };
    } catch (error) { console.error(`[store-hours] live: ${error.message}`); }
  }
  const [before, chosen] = await getStoreHours({ workspaceId: workspace.id, since: yesterday, until: today, live });
  for (const row of rows) {
    [row.today_orders, row.today_sales] = chosen.hours[row.hour] || [null, null];
    [row.yesterday_orders, row.yesterday_sales] = before.hours[row.hour] || [null, null];
  }
  const known = chosen.hours.some(Boolean);
  return {
    store_name: crm.store_name, success: known, error: known ? null : "لا توجد ساعات مسجلة لهذا اليوم",
    hours_source: chosen.source, compare_source: before.source, fetched_at: new Date().toISOString()
  };
}

async function loadSalla(request, rows, today, yesterday) {
  const store = await getCrmConnection(request);
  if (store.crm) return loadCrm(store, rows, today, yesterday);
  const { connection } = await getSallaConnection(request);
  if (!connection) return { success: false, error: "NOT_CONNECTED" };

  const result = await fetchSallaOrders({ accessToken: connection.access_token, since: yesterday, until: today, timeBudgetMs: 35000 });
  const hours = sallaHourly(result.orders, { today, yesterday, complete: result.complete });
  for (const row of hours) Object.assign(rows[row.hour], row);
  return { store_name: connection.account_name || "Salla", success: result.complete, complete: result.complete, error: result.complete ? null : "تقرير سلة بالساعة جزئي", fetched_at: new Date().toISOString() };
}

async function loadGa(request, rows, today, yesterday) {
  const { connection, propertyId } = await getGaConnection(request);
  if (!connection || !propertyId) return { success: false, error: "NOT_CONNECTED" };

  const response = await fetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    {
      method: "POST",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${connection.access_token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        dateRanges: [{ startDate: yesterday, endDate: today }],
        dimensions: [{ name: "dateHour" }],
        metrics: [{ name: "sessions" }, { name: "conversions" }],
        limit: 100
      })
    }
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || "GA4 hourly report failed");

  const compactToday = today.replaceAll("-", "");
  const compactYesterday = yesterday.replaceAll("-", "");
  for (const row of data.rows || []) {
    const dateHour = row.dimensionValues?.[0]?.value || "";
    const date = dateHour.slice(0, 8);
    const hour = Number(dateHour.slice(8, 10));
    if (!Number.isInteger(hour) || !rows[hour]) continue;
    if (date === compactToday) {
      rows[hour].today_sessions += Number(row.metricValues?.[0]?.value || 0);
      rows[hour].today_conversions += Number(row.metricValues?.[1]?.value || 0);
    } else if (date === compactYesterday) {
      rows[hour].yesterday_sessions += Number(row.metricValues?.[0]?.value || 0);
      rows[hour].yesterday_conversions += Number(row.metricValues?.[1]?.value || 0);
    }
  }

  return { success: true, fetched_at: new Date().toISOString() };
}

export async function GET(request) {
  try {
    await requireUser(request);
    await getActiveWorkspace(request);
    const rows = emptyHours();
    // ?date=YYYY-MM-DD charts any past day against the day before it.
    const date = new URL(request.url).searchParams.get("date") || getRiyadhDateRange("today").from;
    const valid = parseCustomRange(date, date);
    if (valid.error) return NextResponse.json({ success: false, error: "Invalid date" }, { status: 400 });
    const today = valid.since;
    const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
    const [sallaResult, gaResult] = await Promise.allSettled([
      loadSalla(request, rows, today, yesterday),
      loadGa(request, rows, today, yesterday)
    ]);
    const status = (result) => result.status === "fulfilled"
      ? result.value
      : { success: false, error: result.reason?.message || "LOAD_FAILED" };

    return NextResponse.json({
      success: true,
      timezone: RIYADH_TIMEZONE,
      today,
      yesterday,
      generated_at: new Date().toISOString(),
      sources: { salla: status(sallaResult), ga4: status(gaResult) },
      rows
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load hourly performance" },
      { status: error?.status || 500 }
    );
  }
}
