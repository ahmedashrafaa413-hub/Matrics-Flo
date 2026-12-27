const platforms = new Set(["meta","snapchat","tiktok","ga4","salla","shopify","google-ads"]);
export default function PlatformLogo({platform,size=24}) {
 if (!platforms.has(platform)) return null;
 return <span className={"platform-logo platform-logo-"+platform} style={{width:size+8,height:size+8,display:"inline-flex",alignItems:"center",justifyContent:"center",flexShrink:0,background:platform==="snapchat"?"#FFFC00":"#fff",borderRadius:6}}><img src={"/platforms/"+platform+".svg"} alt="" aria-hidden="true" width={size} height={size} style={{objectFit:"contain",display:"block"}}/></span>;
}
