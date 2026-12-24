import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { router } from "expo-router";
import { api, money, type MapData } from "@/lib/api";
import { B, Btn, Empty, Field, Glass, H2, Icon, Muted, Pill, Pills, Row, Screen, Segment, T, Title, Toast, Toggle, useLoad, useToast } from "@/lib/glass";
import { pushIsOn, turnOnPush } from "@/lib/push";
import { useSession } from "@/lib/session";
import { c, font } from "@/lib/theme";

export default function Alerts() {
  const { signedIn, ready } = useSession();
  const [tab, setTab] = useState<"list" | "map">("list");
  if (ready && !signedIn) return <Screen><Title>Alerts</Title><Empty>Sign in to pick your routes and get sale alerts.</Empty><Btn title="Sign in" onPress={() => router.push("/signin")} /></Screen>;
  return tab === "map" ? <MapTab onList={() => setTab("list")} /> : <ListTab onMap={() => setTab("map")} />;
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const NIGHTS: Record<string, [number, number]> = { us: [3, 5], canada: [3, 7], caribbean: [4, 7], latam: [5, 10], europe: [5, 10] };
const nightsFor = (region: string) => { const [min_nights, max_nights] = NIGHTS[region] || [7, 14]; return { min_nights, max_nights }; };

function Fold({ title, note, open, onPress }: { title: string; note: string; open: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10 }}>
    <B>{title}</B><View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Muted>{note}</Muted><View style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}><Icon name="chev" size={16} color={c.muted} /></View></View>
  </Pressable>;
}

function ListTab({ onMap }: { onMap: () => void }) {
  const toast = useToast();
  const me = useLoad(() => api.me());
  const set = useLoad(() => api.settings());
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [push, setPush] = useState(false);
  useEffect(() => { pushIsOn().then(setPush); }, []);
  const low = useMemo(() => Object.fromEntries((me.data?.fares || []).map((f) => [`${f.origin}-${f.destination}`, f])), [me.data]);
  const routes = [...(me.data?.routes || [])].sort((a, b) => (low[`${a.origin}-${a.destination}`]?.city || a.destination).localeCompare(low[`${b.origin}-${b.destination}`]?.city || b.destination));
  const [openList, setOpenList] = useState(true);
  const [openOthers, setOpenOthers] = useState(false);
  const home = set.data?.home || "ATL";
  const info = useMemo(() => Object.fromEntries((set.data?.airports || []).map((a) => [a.code, a])), [set.data]);
  const q = plain(add.split(",").pop() || "");
  const matches = (code: string) => !q || ` ${info[code]?.search || code.toLowerCase()}`.includes(` ${q}`);
  const mine = routes.filter((r) => matches(r.destination));
  const have = new Set(routes.filter((r) => r.origin === home).map((r) => r.destination));
  const others = (set.data?.airports || []).filter((a) => a.code !== home && !have.has(a.code) && matches(a.code)).sort((a, b) => a.city.localeCompare(b.city));
  const packs = (set.data?.packs || []).map((p) => ({ ...p, missing: p.dests ? p.dests.filter((d) => d !== home && !have.has(d)).length : p.count }))
    .sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0));
  const act = async (action: string, body: object = {}) => {
    try { const r = await api.act(action, body); toast.show(r.message); await Promise.all([me.load(), set.load()]); } catch (e) { toast.show((e as Error).message); }
  };
  return (
    <View style={{ flex: 1 }}>
      <Screen load={async () => { await Promise.all([me.load(), set.load()]); }}>
        <Title>Alerts</Title>
        <Muted style={{ marginTop: -8 }}>Watching {routes.filter((r) => r.active).length} routes{set.data ? ` from ${set.data.home}` : ""}</Muted>
        <Segment value="list" options={[["list", "Your routes"], ["map", "Route map"]]} onChange={(k) => k === "map" && onMap()} />
        {packs.length ? <View style={{ gap: 8 }}>
          <H2>Route packs</H2>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}>
            {packs.map((p) => <Glass key={p.key} style={{ width: 200, gap: 6 }}><B>{p.name}</B><Muted style={{ fontSize: 12, flex: 1 }}>{p.blurb}</Muted>
              {p.missing ? <Btn small title={`Add ${p.missing}`} onPress={() => act(`pack/${p.key}`, { origin: home })} /> : <Muted>All added</Muted>}</Glass>)}
          </ScrollView></View> : null}
        <Glass style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
          <Field value={add} onChangeText={setAdd} placeholder="City or code, like Lisbon or LIS" autoCapitalize="none" />
          <Btn small title="Add" busy={busy} onPress={async () => { if (!add.trim()) return; setBusy(true); await act("add", { origin: home, destinations: add.trim() }); setAdd(""); setBusy(false); }} />
        </Glass>
        <Glass style={{ paddingVertical: 6 }}>
          <Fold title="Your routes" note={`${mine.length}`} open={q ? true : openList} onPress={() => setOpenList(!openList)} />
          {!me.data ? <Muted>Loading...</Muted> : !(q || openList) ? null : mine.map((r) => {
            const f = low[`${r.origin}-${r.destination}`];
            const city = f?.city || info[r.destination]?.city || r.destination;
            return <Row key={r.id} onPress={() => router.push(`/route/${r.origin}-${r.destination}`)}
              left={<View><B style={{ opacity: r.active ? 1 : 0.5 }}>{city}</B><Muted style={{ fontSize: 12 }}>{r.destination} · {r.nights[0]} to {r.nights[1]} nights{r.active ? "" : " · paused"}</Muted></View>}
              right={<View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                {f ? <B style={{ color: f.sale ? c.sale : c.ink }}>{money(f.price)}</B> : null}
                <Pressable hitSlop={10} onPress={() => Alert.alert(`Stop watching ${city}?`, "", [{ text: "Cancel" }, { text: "Stop watching", style: "destructive", onPress: () => act(`watch/${r.id}/delete`) }])}>
                  <Icon name="x" size={16} color={c.muted} /></Pressable></View>} />;
          })}
        </Glass>
        {others.length ? <Glass style={{ paddingVertical: 6 }}>
          <Fold title="Other airports we watch" note={`${others.length}`} open={q ? true : openOthers} onPress={() => setOpenOthers(!openOthers)} />
          {q || openOthers ? others.map((a) => <Row key={a.code} left={<View><B>{a.city}</B><Muted style={{ fontSize: 12 }}>{a.code}</Muted></View>}
            right={<Pressable accessibilityLabel={`Watch ${a.city}`} hitSlop={10} onPress={() => act("add", { origin: home, destinations: a.code, ...nightsFor(a.region) })}><Icon name="plus" size={22} color={c.sale} /></Pressable>} />) : null}
        </Glass> : null}
        {set.data ? <Glass>
          <H2>What to send</H2>
          <Row first left={<View><B>Sale emails</B><Muted style={{ fontSize: 12 }}>30% or more under typical</Muted></View>} right={<Toggle on={set.data.alerts_on} onPress={() => act("alerts")} />} />
          <Row left={<View><B>Phone notifications</B><Muted style={{ fontSize: 12 }}>The moment a sale is found</Muted></View>}
            right={<Toggle on={push} onPress={async () => { const m = await turnOnPush(); setPush(await pushIsOn()); toast.show(m); }} />} />
          <Row left={<View><B>Check-in emails</B><Muted style={{ fontSize: 12 }}>Sun and Wed, 10 AM</Muted></View>} right={<Toggle on={set.data.digest} onPress={() => act("digest")} />} />
        </Glass> : null}
      </Screen>
      <Toast text={toast.text} />
    </View>
  );
}

function MapTab({ onList }: { onList: () => void }) {
  const toast = useToast();
  const { data, load } = useLoad(() => api.map());
  const [selCode, setSelCode] = useState<string | null>(null);
  const sel = (data?.airports || []).find((a) => a.code === selCode) || null;
  const setSel = (a: MapData["airports"][number] | null) => setSelCode(a ? a.code : null);
  const [busy, setBusy] = useState(false);
  const watched = (data?.airports || []).filter((a) => a.watch_id && a.active);
  const act = async (action: string, body: object = {}) => {
    setBusy(true);
    try { const r = await api.act(action, body); toast.show(r.message); await load(); } catch (e) { toast.show((e as Error).message); }
    setBusy(false);
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <MapView style={StyleSheet.absoluteFill} userInterfaceStyle="dark" initialRegion={{ latitude: 30, longitude: -40, latitudeDelta: 110, longitudeDelta: 160 }}
        showsPointsOfInterests={false} showsBuildings={false} rotateEnabled={false} pitchEnabled={false} onPress={() => setSel(null)}>
        {data ? watched.map((a) => <Polyline key={`l${a.code}`} coordinates={[{ latitude: data.home.lat, longitude: data.home.lon }, { latitude: a.lat, longitude: a.lon }]}
          geodesic strokeColor="rgba(159,227,196,0.55)" strokeWidth={1.4} lineDashPattern={[4, 4]} />) : null}
        {data ? <Marker coordinate={{ latitude: data.home.lat, longitude: data.home.lon }} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}>
          <View style={{ width: 16, height: 16, borderRadius: 99, backgroundColor: c.home, borderWidth: 3, borderColor: "rgba(246,164,107,0.35)" }} /></Marker> : null}
        {(data?.airports || []).map((a) => (
          <Marker key={a.code} coordinate={{ latitude: a.lat, longitude: a.lon }} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }} onPress={(e) => { e.stopPropagation(); setSel(a); }}>
            <View style={{ padding: 6 }}><View style={{ width: a.watch_id ? 10 : 8, height: a.watch_id ? 10 : 8, borderRadius: 99, backgroundColor: a.watch_id ? c.sale : c.soft,
              borderWidth: a.code === sel?.code ? 2 : 1, borderColor: a.code === sel?.code ? "#fff" : c.bg }} /></View>
          </Marker>
        ))}
      </MapView>
      <View style={{ position: "absolute", top: 60, left: 16, right: 16, gap: 8 }}>
        <Segment value="map" options={[["list", "Your routes"], ["map", "Route map"]]} onChange={(k) => k === "list" && onList()} />
        <Pills><Pill small label={`Home ${data?.home.code || ""}`} /><Pill small label={`Watching ${watched.length}`} /></Pills>
      </View>
      {sel ? <View style={{ position: "absolute", left: 16, right: 16, bottom: 110 }}>
        <Glass>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}><B style={{ fontSize: 18 }}>{sel.city}</B><Muted>{sel.code}</Muted></View>
          <T style={{ color: sel.watch_id ? c.sale : c.muted, fontSize: 13, marginVertical: 6 }}>
            {sel.watch_id ? (sel.price ? `Watching. Best round trip now: ${money(sel.price)}` : "Watching. Prices come with the next check.") : "Not watched yet"}</T>
          {sel.watch_id ? <View style={{ flexDirection: "row", gap: 8 }}>
            <Btn small ghost title="Stop watching" busy={busy} style={{ flex: 1 }} onPress={() => act(`watch/${sel.watch_id}/delete`)} />
            <Btn small title="Prices" style={{ flex: 1 }} onPress={() => router.push(`/route/${data?.home.code}-${sel.code}`)} /></View>
            : <Btn title={`Watch from ${data?.home.code || "home"}`} busy={busy} onPress={() => act("add", { origin: data?.home.code, destinations: sel.code })} />}
        </Glass>
      </View> : <View style={{ position: "absolute", left: 16, right: 16, bottom: 110, alignItems: "center" }}>
        <Glass style={{ paddingVertical: 8, paddingHorizontal: 14 }}><T style={{ fontSize: 12, fontFamily: font.semi, color: c.soft }}>Pinch to zoom, tap an airport to add it</T></Glass></View>}
      <Toast text={toast.text} />
    </View>
  );
}
