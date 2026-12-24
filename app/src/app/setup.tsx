import { useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { api, signUp } from "@/lib/api";
import { B, Btn, Field, Glass, Muted, Pill, Pills, Screen, T, Title } from "@/lib/glass";
import { c } from "@/lib/theme";

// Same questions as the site's /start (Dec 12, 2026): home, places, when, airlines, how often, email.
const HOMES: [string, string][] = [["ATL", "Atlanta"], ["CLT", "Charlotte"], ["BNA", "Nashville"], ["SAV", "Savannah"], ["JFK", "New York"], ["ORD", "Chicago"],
  ["DFW", "Dallas"], ["DEN", "Denver"], ["LAX", "Los Angeles"], ["MCO", "Orlando"], ["MIA", "Miami"], ["BOS", "Boston"], ["SFO", "San Francisco"], ["SEA", "Seattle"]];
const PLACES: [string, [string, string][]][] = [
  ["U.S. cities", [["JFK", "New York"], ["LAX", "Los Angeles"], ["LAS", "Las Vegas"], ["MIA", "Miami"], ["MCO", "Orlando"], ["DEN", "Denver"],
    ["ORD", "Chicago"], ["BOS", "Boston"], ["MSY", "New Orleans"], ["SFO", "San Francisco"], ["SEA", "Seattle"], ["SAN", "San Diego"]]],
  ["Beaches", [["CUN", "Cancún"], ["SJU", "San Juan"], ["PUJ", "Punta Cana"], ["MBJ", "Montego Bay"], ["NAS", "Nassau"], ["HNL", "Honolulu"]]],
  ["Europe", [["LHR", "London"], ["CDG", "Paris"], ["FCO", "Rome"], ["BCN", "Barcelona"], ["LIS", "Lisbon"], ["DUB", "Dublin"], ["AMS", "Amsterdam"], ["ATH", "Athens"]]],
  ["Canada and Mexico", [["YYZ", "Toronto"], ["YVR", "Vancouver"], ["MEX", "Mexico City"]]],
  ["Central and South America", [["GUA", "Guatemala"], ["PTY", "Panama"], ["SJO", "Costa Rica"], ["BOG", "Bogotá"], ["MDE", "Medellín"], ["CTG", "Cartagena"],
    ["LIM", "Lima"], ["UIO", "Quito"], ["SCL", "Santiago"], ["GIG", "Rio"], ["EZE", "Buenos Aires"]]],
  ["Farther", [["HND", "Tokyo"], ["ICN", "Seoul"], ["BKK", "Bangkok"], ["SYD", "Sydney"]]],
];
const WINDOWS: [string, string][] = [["summer", "Summer"], ["winter", "Winter break"], ["spring", "Spring break"], ["weekends", "Long weekends"], ["any", "Any time"]];
const SCHOOLS: [string, string][] = [["", "Not in school"], ["uga", "UGA"], ["georgia-southern", "Georgia Southern"], ["ksu", "Kennesaw State"], ["samford", "Samford"], ["vt", "Virginia Tech"]];
const AIRLINES: [string, string][] = [["DL", "Delta"], ["AA", "American"], ["UA", "United"], ["WN", "Southwest"], ["B6", "JetBlue"], ["AS", "Alaska"],
  ["NK", "Spirit"], ["F9", "Frontier"]];
const MODES: ["all" | "big" | "weekly", string, string][] = [
  ["all", "Every sale right away", "Any fare 30%+ off on your places and dates, the moment we see it."],
  ["big", "Only the biggest sales", "Just fares 40%+ off, right away. Quieter."],
  ["weekly", "One Sunday roundup", "Every sale from the week in one email, nothing in between."],
];

export default function Setup() {
  const [step, setStep] = useState(0);
  const [home, setHome] = useState("ATL");
  const [dests, setDests] = useState<string[]>([]);
  const [windows, setWindows] = useState<string[]>(["any"]);
  const [school, setSchool] = useState("");
  const [airlines, setAirlines] = useState<string[]>([]);
  const [other, setOther] = useState<number | null>(40);
  const [nonstop, setNonstop] = useState(false);
  const [mode, setMode] = useState<"all" | "big" | "weekly">("all");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const pickWindow = (v: string) => {
    if (v === "any") return setWindows(["any"]);
    const next = flip(windows.filter((x) => x !== "any"), v);
    setWindows(next.length ? next : ["any"]);
  };
  const steps = [
    { q: "Where do you fly from?", sub: "Your home airport. Seatdip also checks airports a short drive away." },
    { q: "Where would you actually go?", sub: "Pick the places you'd book. We only alert you about these. Skip for a starter mix." },
    { q: "When can you travel?", sub: "We only alert you about trips in these windows. Everything else still shows in the app." },
    { q: "Which airlines do you fly?", sub: "Pick yours and Seatdip only shows and sends sales on them. Skip for any airline." },
    { q: "How often should we tell you?", sub: "By email, and as phone notifications once you turn them on." },
    { q: "Where should alerts go?", sub: "No password. We email you a code to sign in." },
  ];
  const last = steps.length - 1;
  const finish = async () => {
    if (!name.trim() || !email.includes("@")) return setNote("Add your first name and email.");
    setBusy(true); setNote("");
    try {
      const r = await signUp({ flow: "start", name: name.trim(), email: email.trim(), origin: home, nearby_on: "1", school,
        dest: dests.filter((d) => d !== home), window: windows, airline: airlines, alert_mode: mode,
        ...(airlines.length && other ? { others_on: "1", others_pct: String(other) } : {}), ...(nonstop ? { nonstop: "1" } : {}) });
      if (!r.ok) { setNote(r.message); setBusy(false); return; }
      await api.sendCode(email.trim()).catch(() => null);
      router.replace({ pathname: "/signin", params: { email: email.trim(), sent: "1" } });
    } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };
  return (
    <Screen back={step ? undefined : "Back"} tabs={false}>
      <View style={{ flexDirection: "row", gap: 6, marginTop: 10 }}>{steps.map((_, i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: 99, backgroundColor: i <= step ? c.sale : "rgba(255,255,255,0.12)" }} />)}</View>
      <Muted>Step {step + 1} of {steps.length}</Muted>
      <Title style={{ fontSize: 30, lineHeight: 36 }}>{steps[step].q}</Title>
      <T style={{ color: c.soft }}>{steps[step].sub}</T>
      {step === 0 ? <Pills>{HOMES.map(([k, n]) => <Pill key={k} label={n} on={home === k} onPress={() => setHome(k)} />)}</Pills> : null}
      {step === 1 ? <View style={{ gap: 12 }}>
        <Muted>{dests.length} picked</Muted>
        {PLACES.map(([g, xs]) => <View key={g} style={{ gap: 6 }}>
          <Muted style={{ textTransform: "uppercase", letterSpacing: 1, fontSize: 12 }}>{g}</Muted>
          <Pills>{xs.filter(([k]) => k !== home).map(([k, n]) => <Pill key={k} small label={n} on={dests.includes(k)} onPress={() => setDests(flip(dests, k))} />)}</Pills>
        </View>)}
      </View> : null}
      {step === 2 ? <View style={{ gap: 12 }}>
        <Pills>{WINDOWS.map(([k, n]) => <Pill key={k} label={n} on={windows.includes(k)} onPress={() => pickWindow(k)} />)}</Pills>
        <Muted>In school? Use your exact break dates (optional)</Muted>
        <Pills>{SCHOOLS.map(([k, n]) => <Pill key={k} small label={n} on={school === k} onPress={() => setSchool(k)} />)}</Pills>
      </View> : null}
      {step === 3 ? <View style={{ gap: 12 }}>
        <Pills>{AIRLINES.map(([k, n]) => <Pill key={k} label={n} on={airlines.includes(k)} onPress={() => setAirlines(flip(airlines, k))} />)}</Pills>
        {airlines.length ? <>
          <Muted>{"Also tell me about other airlines' sales when they're at least"}</Muted>
          <Pills>
            <Pill small label="Never" on={!other} onPress={() => setOther(null)} />
            {[30, 40, 50, 60].map((n) => <Pill key={n} small label={`${n}% off`} on={other === n} onPress={() => setOther(n)} />)}
          </Pills>
        </> : null}
        <Pills><Pill small label="Nonstop flights only" on={nonstop} onPress={() => setNonstop(!nonstop)} /></Pills>
      </View> : null}
      {step === 4 ? <View style={{ gap: 8 }}>{MODES.map(([k, n, sub]) => <Pressable key={k} onPress={() => setMode(k)}
        style={{ padding: 14, borderRadius: 14, borderWidth: 1, borderColor: mode === k ? c.sale : "rgba(255,255,255,0.12)", backgroundColor: mode === k ? "rgba(159,227,196,0.10)" : "transparent" }}>
        <B>{n}{k === "all" ? "  (recommended)" : ""}</B><Muted>{sub}</Muted></Pressable>)}</View> : null}
      {step === last ? <Glass style={{ gap: 10 }}>
        <Field label="First name" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" placeholder="you@example.com" />
      </Glass> : null}
      {note ? <Muted>{note}</Muted> : null}
      <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
        {step ? <Btn ghost title="Back" onPress={() => setStep(step - 1)} /> : null}
        <Btn style={{ flex: 1 }} busy={busy} title={step === last ? "Start my alerts" : (step === 1 && !dests.length) || (step === 3 && !airlines.length) ? "Skip" : "Continue"}
          onPress={() => (step < last ? setStep(step + 1) : finish())} />
      </View>
      <Muted style={{ textAlign: "center" }} onPress={() => router.replace("/signin")}>Already have an account? Sign in</Muted>
    </Screen>
  );
}
