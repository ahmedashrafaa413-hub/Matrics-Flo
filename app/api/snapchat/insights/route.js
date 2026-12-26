import { NextResponse } from "next/server";
import { getPlatformConnection } from "../../../../lib/platformConnections";
import { getSnapchatToken } from "../../../../lib/snapchatToken";
import {
  getDateRange,
  fetchAccountSummaryMetrics,
  fetchEntities,
  fetchEntityStats,
  mapWithConcurrency,
  VALID_SWIPE,
  VALID_VIEW
} from "../../../../lib/snapchatApi";

export const dynamic = "force-dynamic";

const CONCURRENCY = 6;
const CANDIDATE_LIMIT = 300;


const safeNum = v  => { const n=Number(v||0); return Number.isFinite(n)?n:0; };
const div     = (a,b) => { const x=safeNum(a),y=safeNum(b); return y?x/y:0; };
const fix2    = v  => Number(safeNum(v).toFixed(2));


function buildSummaryFromRows(rows) {
  const t=rows.reduce((a,r)=>({
    spend:a.spend+safeNum(r.spend),revenue:a.revenue+safeNum(r.revenue),
    purchases:a.purchases+safeNum(r.purchases),atc:a.atc+safeNum(r.add_to_cart),
    ic:a.ic+safeNum(r.initiate_checkout),
    imp:a.imp+safeNum(r.impressions),sw:a.sw+safeNum(r.swipes),
    q1:a.q1+safeNum(r.quartile_1),q3:a.q3+safeNum(r.quartile_3),
    vcomp:a.vcomp+safeNum(r.view_completion),
  }),{spend:0,revenue:0,purchases:0,atc:0,ic:0,imp:0,sw:0,q1:0,q3:0,vcomp:0});
  return {
    spend:fix2(t.spend),revenue:fix2(t.revenue),purchase_value:fix2(t.revenue),
    purchases:t.purchases,add_to_cart:t.atc,initiate_checkout:t.ic,
    impressions:t.imp,swipes:t.sw,clicks:t.sw,
    quartile_1:t.q1,quartile_3:t.q3,view_completion:t.vcomp,
    roas:fix2(div(t.revenue,t.spend)),cpa:fix2(div(t.spend,t.purchases)),
    cost_per_atc:fix2(div(t.spend,t.atc)),
    ctr:fix2(div(t.sw,t.imp)*100),cpc:fix2(div(t.spend,t.sw)),cpm:fix2(div(t.spend,t.imp)*1000),
    hook_rate:fix2(div(t.q1,t.imp)*100),hold_rate:fix2(div(t.q3,t.q1)*100),
    completion_rate:fix2(div(t.vcomp,t.imp)*100),
  };
}

export async function GET(request) {
  try {
    const {searchParams}=new URL(request.url);
    const accountId  = searchParams.get("account_id");
    const level      = searchParams.get("level")       || "campaign";
    const datePreset = searchParams.get("date_preset") || "last_30d";

    const swRaw=searchParams.get("swipe_window")||"7_DAY";
    const vwRaw=searchParams.get("view_window") ||"1_DAY";
    const swipeWindow=VALID_SWIPE.includes(swRaw)?swRaw:"7_DAY";
    const viewWindow =VALID_VIEW.includes(vwRaw) ?vwRaw :"1_DAY";

    if (!accountId) return NextResponse.json({success:false,error:"account_id is required"},{status:400});

    if (!/^[a-f0-9-]{36}$/i.test(accountId) || !["campaign","adsquad","ad"].includes(level)) return NextResponse.json({success:false,error:"Invalid account or level"},{status:400});
    const {connection} = await getPlatformConnection({request,provider:"snapchat",accountId,requireConnected:false});
    if (!connection || connection.metadata?.connection_type !== "snapchat_ad_account") return NextResponse.json({success:false,error:"Account not connected to this workspace"},{status:403});

    // Authenticate before every report; never serve shared in-memory results across sessions.
    const token = await getSnapchatToken(request);
    if (!token) return NextResponse.json({success:false,error:"Not connected to Snapchat"},{status:401});

    const {startTime,endTime}=getDateRange(datePreset);

    const [accountSummary, entitiesResult] = await Promise.all([
      fetchAccountSummaryMetrics({accountId,token,startTime,endTime,swipeWindow,viewWindow}),
      fetchEntities({accountId,level,token}),
    ]);

    if (!entitiesResult.ok) {
      return NextResponse.json({success:false,error:entitiesResult.error},{status:500});
    }

    const allEntities=entitiesResult.entities;
    const scanned = allEntities.slice(0, CANDIDATE_LIMIT);

    // One Snapchat request per entity — the bulk "?breakdown=" endpoint
    // silently returns empty/zero stats for accounts with a large number
    // of campaigns, so per-entity is the only reliable source of numbers.
    const statsResults = await mapWithConcurrency(
      scanned,
      CONCURRENCY,
      async (entity) => {
        const result = await fetchEntityStats({
          level, entityId: entity.id, token, startTime, endTime, swipeWindow, viewWindow
        });

        return {
          ...entity,
          ...(result.ok ? result.metrics : {}),
          stats_available: result.ok === true
        };
      }
    );

    const rows = statsResults
      .filter(r=>r.stats_available && safeNum(r.spend)>0.001)
      .sort((a,b)=>safeNum(b.spend)-safeNum(a.spend));

    const failedCount = statsResults.filter(r=>!r.stats_available).length;
    const partial = failedCount > 0 || scanned.length < allEntities.length;
    if (!accountSummary && partial) return NextResponse.json({success:false,error:"Incomplete Snapchat report; account totals unavailable"},{status:502});
    const summary=accountSummary||buildSummaryFromRows(rows);

    const payload={
      success:true, provider:"Snapchat Ads",
      account_id:accountId, level, date_preset:datePreset,
      start_time:startTime, end_time:endTime,
      attribution:{swipe_window:swipeWindow,view_window:viewWindow},
      total_entities:allEntities.length,
      active_entities:allEntities.filter(e=>e.status==="ACTIVE").length,
      scanned_entities:scanned.length,
      loaded_count:rows.length,
      data_status: partial ? "partial" : "complete", failed_entities: failedCount,
      summary_source: accountSummary ? "account" : "rows",
      summary, data:rows,
    };

    return NextResponse.json(payload,{headers:{"Cache-Control":"private, no-store"}});
  } catch(err) {
    return NextResponse.json({success:false,error:err.message},{status:err.status || 500});
  }
}
