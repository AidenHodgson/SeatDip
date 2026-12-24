// The glass look: blurred airport photo, frosted cards, pills and small building blocks.
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ImageBackground, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type TextStyle, type ViewStyle } from "react-native";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { c, font } from "./theme";
import { money, shortDate, type Fare } from "./api";

export const ICONS = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  deals: "M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01",
  calendar: "M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  alerts: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  you: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  back: "M15 18l-6-6 6-6",
  chev: "M9 18l6-6-6-6",
  x: "M18 6L6 18M6 6l12 12",
  plus: "M12 5v14M5 12h14",
};
export function Icon({ name, size = 20, color = c.ink }: { name: keyof typeof ICONS; size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><Path d={ICONS[name]} /></Svg>;
}

export const tap = () => Haptics.selectionAsync().catch(() => {});

// Full-screen background used by every screen
export function Backdrop({ children }: { children: ReactNode }) {
  return (
    <ImageBackground source={require("../../assets/bg.jpg")} blurRadius={18} resizeMode="cover" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(9,15,21,0.74)" }]} />
      {children}
    </ImageBackground>
  );
}

// A scrolling screen with pull to refresh. load() runs on open and on pull.
export function Screen({ children, load, back, tabs = true }: { children: ReactNode; load?: () => Promise<unknown>; back?: string; tabs?: boolean }) {
  const ins = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => { if (!load) return; setBusy(true); try { await load(); } finally { setBusy(false); } }, [load]);
  return (
    <Backdrop>
      <ScrollView contentContainerStyle={{ paddingTop: ins.top + 10, paddingHorizontal: 16, paddingBottom: tabs ? 120 : ins.bottom + 30, gap: 12 }}
        refreshControl={load ? <RefreshControl refreshing={busy} onRefresh={refresh} tintColor={c.muted} /> : undefined} keyboardShouldPersistTaps="handled">
        {back ? <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} hitSlop={12} style={{ flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-start" }}>
          <Icon name="back" size={18} color={c.muted} /><T style={{ color: c.muted, fontSize: 15 }}>{back}</T></Pressable> : null}
        {children}
      </ScrollView>
    </Backdrop>
  );
}

// Loads data once with a spinner and error, for screens that need it
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  const load = useCallback(async () => {
    try { setData(await fnRef.current()); setError(""); } catch (e) { setError((e as Error).message); }
  }, []);
  const key = JSON.stringify(deps);
  useEffect(() => { load(); }, [load, key]);
  return { data, error, load, setData };
}

export function Glass({ children, style, onPress, pad = true }: { children: ReactNode; style?: ViewStyle; onPress?: () => void; pad?: boolean }) {
  const inner = (
    <View style={[st.glass, pad && st.pad, style]}>
      <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.glass }]} />
      {children}
    </View>
  );
  return onPress ? <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>{inner}</Pressable> : inner;
}

export function T({ children, style, numberOfLines, onPress }: { children: ReactNode; style?: TextStyle | TextStyle[]; numberOfLines?: number; onPress?: () => void }) {
  return <Text onPress={onPress} suppressHighlighting numberOfLines={numberOfLines} style={[{ color: c.ink, fontFamily: font.regular, fontSize: 15 }, style as TextStyle]}>{children}</Text>;
}
export const B = ({ children, style }: { children: ReactNode; style?: TextStyle }) => <T style={[{ fontFamily: font.bold }, style || {}]}>{children}</T>;
export const Muted = ({ children, style, onPress }: { children: ReactNode; style?: TextStyle; onPress?: () => void }) => <T onPress={onPress} style={[{ color: c.muted, fontSize: 13 }, style || {}]}>{children}</T>;
export const Title = ({ children, style }: { children: ReactNode; style?: TextStyle }) => <T style={[{ fontFamily: font.display, fontSize: 28, lineHeight: 34 }, style || {}]}>{children}</T>;
export const H2 = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}><B style={{ fontSize: 16 }}>{children}</B>{right}</View>
);

export function Row({ left, right, onPress, first }: { left: ReactNode; right?: ReactNode; onPress?: () => void; first?: boolean }) {
  const body = (
    <View style={[st.row, first && { borderTopWidth: 0 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>{typeof left === "string" ? <T>{left}</T> : left}</View>
      {right != null ? <View style={{ alignItems: "flex-end" }}>{typeof right === "string" ? <B>{right}</B> : right}</View> : null}
    </View>
  );
  return onPress ? <Pressable onPress={() => { tap(); onPress(); }}>{body}</Pressable> : body;
}

export function Pill({ label, on, onPress, small }: { label: string; on?: boolean; onPress?: () => void; small?: boolean }) {
  return (
    <Pressable onPress={() => { tap(); onPress?.(); }} style={[st.pill, small && { paddingVertical: 6, paddingHorizontal: 11 }, on && { backgroundColor: c.btn, borderColor: c.btn }]}>
      <T style={{ fontFamily: font.semi, fontSize: small ? 12 : 13, color: on ? c.btnInk : "#dfe8ec" }}>{label}</T>
    </Pressable>
  );
}
export const Pills = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{children}</View>;

export function Segment<K extends string>({ value, options, onChange }: { value: K; options: [K, string][]; onChange: (k: K) => void }) {
  return (
    <View style={st.seg}>
      {options.map(([k, label]) => (
        <Pressable key={k} onPress={() => { tap(); onChange(k); }} style={[st.segItem, value === k && { backgroundColor: c.btn }]}>
          <T style={{ fontFamily: font.bold, fontSize: 13, color: value === k ? c.btnInk : "#dfe8ec" }}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}

export function Btn({ title, onPress, ghost, small, busy, style }: { title: string; onPress: () => void; ghost?: boolean; small?: boolean; busy?: boolean; style?: ViewStyle }) {
  return (
    <Pressable disabled={busy} onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.btn, small && { paddingVertical: 8, paddingHorizontal: 14 },
      ghost ? { backgroundColor: "transparent", borderColor: "rgba(255,255,255,0.22)" } : null, { opacity: pressed || busy ? 0.7 : 1 }, style]}>
      {busy ? <ActivityIndicator color={ghost ? c.ink : c.btnInk} /> : <T style={{ fontFamily: font.heavy, fontSize: small ? 13 : 15, color: ghost ? c.ink : c.btnInk }}>{title}</T>}
    </Pressable>
  );
}

export function Toggle({ on, onPress }: { on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={[st.sw, on && { backgroundColor: c.sale }]} accessibilityRole="switch" accessibilityState={{ checked: on }}>
      <View style={[st.knob, on ? { left: 21, backgroundColor: c.btnInk } : null]} />
    </Pressable>
  );
}

export function Field({ label, value, onChangeText, placeholder, keyboardType, autoCapitalize, style }: { label?: string; value: string; onChangeText: (s: string) => void; placeholder?: string;
  keyboardType?: "default" | "email-address" | "number-pad"; autoCapitalize?: "none" | "characters" | "words"; style?: ViewStyle }) {
  return (
    <View style={[{ flex: 1, minWidth: 0, gap: 5 }, style]}>
      {label ? <Muted>{label}</Muted> : null}
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#7f8f98" keyboardType={keyboardType} autoCapitalize={autoCapitalize}
        autoCorrect={false} style={st.input} />
    </View>
  );
}

export function SaleCard({ f, wide }: { f: Fare; wide?: boolean }) {
  return (
    <Glass onPress={() => router.push(`/route/${f.origin}-${f.destination}`)} style={wide ? undefined : { width: 220 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Muted style={{ fontSize: 12 }}>{f.origin} → {f.destination}</Muted>
        {f.pct_off != null && f.pct_off > 0 ? <B style={{ fontSize: 12, color: c.sale }}>{f.pct_off}% under</B> : null}
      </View>
      <B style={{ fontSize: 19, marginTop: 2 }}>{f.city}</B>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
        <T style={{ fontFamily: font.heavy, fontSize: 26, color: f.sale ? c.sale : c.ink }}>{money(f.price)}</T>
        {f.typical && f.typical > f.price ? <T style={{ color: c.muted, fontSize: 13, textDecorationLine: "line-through" }}>{money(f.typical)}</T> : null}
      </View>
      <T style={{ fontSize: 12, color: c.soft }}>{shortDate(f.depart)} to {shortDate(f.return)}{f.airlines[0] ? ` · ${f.airlines[0]}` : ""}</T>
      {f.note ? <T style={{ fontSize: 12, color: "#9fd4ff", marginTop: 2 }}>{f.note}</T> : null}
    </Glass>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <Glass><Muted style={{ fontSize: 14 }}>{children}</Muted></Glass>;
}

export function Toast({ text }: { text: string }) {
  if (!text) return null;
  return <View pointerEvents="none" style={st.toast}><T style={{ fontFamily: font.semi, fontSize: 14 }}>{text}</T></View>;
}
export function useToast() {
  const [text, setText] = useState("");
  const show = useCallback((t: string) => { setText(t); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); setTimeout(() => setText(""), 2800); }, []);
  return { text, show };
}

const st = StyleSheet.create({
  glass: { borderRadius: 22, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: c.edge },
  pad: { padding: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  pill: { paddingVertical: 8, paddingHorizontal: 13, borderRadius: 99, borderWidth: 1, borderColor: "rgba(255,255,255,0.14)", backgroundColor: "rgba(255,255,255,0.05)" },
  seg: { flexDirection: "row", padding: 3, borderRadius: 99, backgroundColor: "rgba(255,255,255,0.07)" },
  segItem: { flex: 1, alignItems: "center", paddingVertical: 8, paddingHorizontal: 12, borderRadius: 99 },
  btn: { alignItems: "center", justifyContent: "center", paddingVertical: 13, paddingHorizontal: 18, borderRadius: 99, backgroundColor: c.btn, borderWidth: 1, borderColor: c.btn },
  sw: { width: 44, height: 26, borderRadius: 99, backgroundColor: "rgba(255,255,255,0.16)" },
  knob: { position: "absolute", top: 3, left: 3, width: 20, height: 20, borderRadius: 99, backgroundColor: c.soft },
  input: { paddingVertical: 12, paddingHorizontal: 13, borderRadius: 13, backgroundColor: c.fill, borderWidth: 1, borderColor: "rgba(255,255,255,0.12)", color: c.ink, fontFamily: font.regular, fontSize: 15 },
  toast: { position: "absolute", alignSelf: "center", bottom: 110, paddingVertical: 11, paddingHorizontal: 18, borderRadius: 99, backgroundColor: "rgba(14,21,28,0.96)", borderWidth: 1, borderColor: "rgba(159,227,196,0.4)" },
});
