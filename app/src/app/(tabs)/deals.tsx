import { useMemo, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { api, ago, money, shortDate, nights, type Fare } from "@/lib/api";
import { B, Empty, Glass, H2, Muted, Pill, Pills, Row, SaleCard, Screen, Segment, T, Title, useLoad } from "@/lib/glass";
import { useSession } from "@/lib/session";
import { c } from "@/lib/theme";

const REGIONS: [string, string][] = [["all", "All"], ["europe", "Europe"], ["asia", "Asia"], ["caribbean", "Caribbean"], ["latam", "Latin America"], ["canada", "Canada"], ["us", "U.S."]];

// A sale, or (unless best deals only) 15% or more under the typical price
const isDeal = (best: boolean, sale?: boolean, pct?: number | null) => best ? !!sale : !!sale || (pct || 0) >= 15;
// Sales first, then the biggest drop, then the cheapest
const order = (list: Fare[]) => [...list].sort((a, b) => Number(b.sale) - Number(a.sale) || (b.pct_off ?? -999) - (a.pct_off ?? -999) || a.price - b.price);
// "Delta", "Delta or United", "Delta, United and 2 more"
const label = (names: string[]) => names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(" or ");

// A route shown with the best fare on your airlines instead of the cheapest on any airline
function onYours(f: Fare): Fare {
  const o = f.on_your_airlines!;
  return { ...f, price: o.price, depart: o.depart, return: o.return, airlines: o.airlines, typical: o.typical ?? null, range: null,
    pct_off: o.pct_off ?? null, sale: !!o.sale, stops: o.stops ?? null, average: null, dates_checked: null,
    note: f.price < o.price ? `Cheapest on any airline: ${money(f.price)}${f.airlines[0] ? ` (${f.airlines[0]})` : ""}` : null };
}

const AIRLINE_FILTERS: [string, string][] = [["", "Your airlines"], ["any", "Any airline"], ["DL", "Delta"], ["AA", "American"], ["UA", "United"],
  ["WN", "Southwest"], ["B6", "JetBlue"]];

export default function Deals() {
  const { signedIn } = useSession();
  const [view, setView] = useState<"cards" | "list">("cards");
  const [region, setRegion] = useState("all");
  const [anywhere, setAnywhere] = useState(false);
  const [best, setBest] = useState(false);
  // Airline filter (Dec 12, 2026): your airlines by default, any airline, or one airline
  const [airline, setAirline] = useState("");
  const [nonstop, setNonstop] = useState(false);
  // Signed in: start from your home airport (from your routes). Otherwise every airport.
  // The server puts your airlines' fares on each route when you've picked airlines.
  const { data, load } = useLoad(async () => {
    const home = signedIn ? (await api.home().catch(() => null))?.home : undefined;
    const r = await api.deals(!anywhere && home ? home : undefined, airline || undefined, nonstop);
    return { ...r, home };
  }, [signedIn, anywhere, airline, nonstop]);
  const all = useMemo(() => data?.fares || [], [data]);
  const mine = data?.your_airlines?.length ? data.your_airlines : null;
  const routeDeal = (f: Fare) => isDeal(best, f.sale, f.pct_off) || (!!mine && !!f.on_your_airlines && isDeal(best, f.on_your_airlines.sale, f.on_your_airlines.pct_off));
  const fares = all.filter((f) => region === "all" || f.region === region);
  const sales = fares.filter((f) => f.sale), close = fares.filter((f) => !f.sale && (f.pct_off || 0) >= 15);
  const regions = REGIONS.filter(([k]) => k === "all" || all.some((f) => f.region === k && routeDeal(f)));

  // Your airlines first, each route once: in "yours" when its fare on your airlines is a deal
  const yours: Fare[] = [], others: Fare[] = [];
  for (const f of fares) {
    const o = f.on_your_airlines;
    if (mine && o && isDeal(best, o.sale, o.pct_off)) yours.push(onYours(f));
    else if (isDeal(best, f.sale, f.pct_off)) others.push(f);
  }

  const show = (list: Fare[]) => view === "cards" ? list.map((f) => <SaleCard wide key={key(f)} f={f} />)
    : <Glass style={{ paddingVertical: 6 }}>{list.map((f, i) => (
        <Row key={key(f)} first={i === 0} onPress={() => router.push(`/route/${f.origin}-${f.destination}`)}
          left={<View><B>{f.city}</B><Muted style={{ fontSize: 12 }}>{shortDate(f.depart)}, {nights(f.depart, f.return)} nights{f.airlines[0] ? ` · ${f.airlines[0]}` : ""}</Muted></View>}
          right={<View style={{ alignItems: "flex-end" }}><B style={{ color: f.sale ? c.sale : c.ink }}>{money(f.price)}</B><Muted style={{ fontSize: 12 }}>{f.pct_off != null ? `-${f.pct_off}%` : ""}</Muted></View>} />))}
      </Glass>;
  const section = (title: string, sub: string, list: Fare[], empty: string) => (
    <View style={{ gap: 10 }}>
      <View>
        <H2 right={<Muted>{list.length}</Muted>}>{title}</H2>
        <Muted style={{ fontSize: 12 }}>{sub}</Muted>
      </View>
      {list.length ? show(order(list)) : <Empty>{empty}</Empty>}
    </View>
  );

  const name = mine ? label(mine) : "";
  return (
    <Screen load={load}>
      <Title>Deals</Title>
      <Muted style={{ marginTop: -8 }}>{data?.home && !anywhere ? `From ${data.home}` : "From every airport"}{mine ? ` · ${name} first` : ""} · {sales.length} on sale, {close.length} close · updated {ago(data?.checked_at || null)}</Muted>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <View style={{ flex: 1 }}><Segment value={view} options={[["cards", "Cards"], ["list", "List"]]} onChange={setView} /></View>
        <Pill small label="Best deals" on={best} onPress={() => setBest(!best)} />
        {data?.home ? <Pill small label={anywhere ? "Anywhere" : `From ${data.home}`} on={!anywhere} onPress={() => setAnywhere(!anywhere)} /> : null}
      </View>
      <Pills>
        <Pill small label="Nonstop" on={nonstop} onPress={() => setNonstop(!nonstop)} />
        {AIRLINE_FILTERS.filter(([k]) => k || signedIn).map(([k, n]) => <Pill key={k || "mine"} small label={n} on={airline === k} onPress={() => setAirline(k)} />)}
      </Pills>
      <Pills>{regions.map(([k, n]) => <Pill key={k} small label={n} on={region === k} onPress={() => setRegion(k)} />)}</Pills>
      {!data ? <Empty>Loading deals...</Empty>
        : mine ? <>
            {section(`On ${name}`, best ? `Real sales priced on ${name}.` : `Priced on ${name}. Sales first, then 15%+ under typical.`, yours,
              `No ${name} ${best ? "sales" : "deals"} here right now. Sales come and go fast, so check back.`)}
            {section("Other airlines", best ? `Real sales on any airline, for routes without a ${name} sale.` : `Cheapest on any airline, for routes without a ${name} deal.`, others,
              best ? "No other sales here right now." : "None right now.")}
          </>
        : !others.length ? <Empty>Nothing on sale here right now. Sales come and go fast, so check back.</Empty>
        : show(order(others))}
      <T style={{ color: c.muted, fontSize: 12, textAlign: "center" }}>{best ? "Best deals only: real sales, 30% or more under Google's typical price." : "A sale is 30% or more under Google's typical price."}</T>
    </Screen>
  );
}
const key = (f: Fare) => `${f.origin}-${f.destination}`;
