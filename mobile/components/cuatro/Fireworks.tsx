// New Year (2026-12-14, the owner's pick): fireworks over the bottom bar while Cuatro, in his party hat, blows a noisemaker and counts
// down to midnight (Dec 31) or cheers the new year. Three rockets go up near him and burst in rings of sparks that fall and fade. Only
// transforms and opacity move, so it all runs on the native thread.
import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

const N = { useNativeDriver: true } as const;
const COLORS = ['#FFC533', '#F472B6', '#22D3EE', '#4ADE80', '#A78BFA', '#F87171'];
const RING = 14, INNER = 9;
const ROCKET_MS = 520, BURST_MS = 1150;
const STEPS = [0, 0.25, 0.5, 0.75, 1];
const out = (t: number) => 1 - (1 - t) ** 3;

type Shot = { x: number; y: number; delay: number; reach: number; color: string; color2: string };

/** `cx`: his middle; `floor`: where the rockets start (about his chest); `w`: the layer's width. Ends with onDone. */
export default function Fireworks({ cx, floor, w, onDone }: { cx: number; floor: number; w: number; onDone: () => void }) {
  const shots = useMemo<Shot[]>(() => [
    { at: 0.2, up: 200, delay: 0, reach: 66, c: 0 },
    { at: 0.8, up: 285, delay: 480, reach: 80, c: 1 },
    { at: 0.5, up: 350, delay: 960, reach: 72, c: 2 },
  ].map((s) => ({
    // spread over the screen, pulled a little toward him
    x: Math.max(60, Math.min(w - 60, s.at * w * 0.7 + cx * 0.3)),
    y: Math.max(70, floor - s.up),
    delay: s.delay, reach: s.reach, color: COLORS[s.c], color2: COLORS[(s.c + 3) % COLORS.length],
  })), [cx, floor, w]);
  const rockets = useRef(shots.map(() => new Animated.Value(0))).current;
  const bursts = useRef(shots.map(() => new Animated.Value(0))).current;
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const all = Animated.parallel(shots.map((s, i) => Animated.sequence([
      Animated.delay(s.delay),
      Animated.timing(rockets[i], { toValue: 1, duration: ROCKET_MS, easing: Easing.out(Easing.quad), ...N }),
      Animated.timing(bursts[i], { toValue: 1, duration: BURST_MS, easing: Easing.linear, ...N }),
    ])));
    all.start(() => done.current());
    return () => all.stop();
  }, [shots, rockets, bursts]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {shots.map((s, i) => {
        const r = rockets[i], b = bursts[i];
        const sparks = (count: number, reach: number, color: string, size: number, turn: number) => Array.from({ length: count }, (_, k) => {
          const a = (k / count) * Math.PI * 2 + turn;
          const dx = Math.cos(a) * reach, dy = Math.sin(a) * reach;
          return (
            <Animated.View key={`${count}-${k}`} style={[st.spark, {
              left: s.x - size / 2, top: s.y - size / 2, width: size, height: size, borderRadius: size / 2, backgroundColor: color,
              opacity: b.interpolate({ inputRange: [0, 0.06, 0.65, 1], outputRange: [0, 1, 0.9, 0] }),
              transform: [
                { translateX: b.interpolate({ inputRange: STEPS, outputRange: STEPS.map((t) => dx * out(t)) }) },
                // out with the burst, then they drop a little as they fade
                { translateY: b.interpolate({ inputRange: STEPS, outputRange: STEPS.map((t) => dy * out(t) + 22 * t * t) }) },
                { scale: b.interpolate({ inputRange: [0, 1], outputRange: [1.2, 0.5] }) },
              ],
            }]} />
          );
        });
        return (
          <View key={i} style={StyleSheet.absoluteFill}>
            {/* the rocket and its trail, up from the bar */}
            <Animated.View style={[st.rocket, {
              left: s.x - 2.5, top: s.y,
              opacity: r.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [0, 1, 1, 0] }),
              transform: [{ translateY: r.interpolate({ inputRange: [0, 1], outputRange: [floor - s.y, 0] }) }],
            }]} />
            {/* the flash where it bursts */}
            <Animated.View style={[st.flash, {
              left: s.x - 18, top: s.y - 18, backgroundColor: s.color,
              opacity: b.interpolate({ inputRange: [0, 0.05, 0.35, 1], outputRange: [0, 0.75, 0, 0] }),
              transform: [{ scale: b.interpolate({ inputRange: [0, 0.35], outputRange: [0.3, 1.8], extrapolate: 'clamp' }) }],
            }]} />
            {sparks(RING, s.reach, s.color, 9, 0)}
            {sparks(INNER, s.reach * 0.55, s.color2, 6, Math.PI / INNER)}
          </View>
        );
      })}
    </View>
  );
}

const HORN_W = 100, HORN_H = 26;
/** The noisemaker: it unrolls out of his mouth twice ("toot toot") and is put away. Drawn inside his own box, so it moves with him;
 *  `size` and `h` are his box. */
export function PartyHorn({ size, h, onDone }: { size: number; h: number; onDone: () => void }) {
  const go = useRef(new Animated.Value(0.2)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const done = useRef(onDone);
  done.current = onDone;
  const w = size * 0.62, hh = w * (HORN_H / HORN_W);
  useEffect(() => {
    const blow = (ms: number) => Animated.timing(go, { toValue: 1, duration: ms, easing: Easing.out(Easing.back(1.6)), ...N });
    const back = (ms: number) => Animated.timing(go, { toValue: 0.25, duration: ms, easing: Easing.in(Easing.quad), ...N });
    const a = Animated.sequence([
      blow(150), Animated.delay(140), back(150), blow(150), Animated.delay(500), back(220),
      Animated.timing(fade, { toValue: 0, duration: 180, ...N }),
    ]);
    a.start(() => { go.setValue(0.25); fade.setValue(0); done.current(); });
    return () => a.stop();
  }, [go, fade]);
  return (
    // starts at the middle of his mouth and points out to his left (the viewer's right), a little down
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', left: size * 0.5, top: h * 0.565 - hh / 2, width: w, height: hh, opacity: fade,
      transform: [
        { rotate: '12deg' },
        { translateX: go.interpolate({ inputRange: [0, 1], outputRange: [-w / 2, 0] }) },   // keeps the mouth end in place as it unrolls
        { scaleX: go },
      ],
    }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${HORN_W} ${HORN_H}`}>
        <Path d="M0 9 L16 10 L16 16 L0 17 Z" fill="#FFC533" stroke="#0F2038" strokeWidth={2} />
        <Rect x={15} y={7} width={74} height={12} rx={2} fill="#F472B6" stroke="#0F2038" strokeWidth={2} />
        <Rect x={28} y={8} width={6} height={10} fill="#FFFFFF" />
        <Rect x={46} y={8} width={6} height={10} fill="#FFFFFF" />
        <Rect x={64} y={8} width={6} height={10} fill="#FFFFFF" />
        <Path d="M89 13 L99 3 M89 13 L100 13 M89 13 L99 23" stroke="#22D3EE" strokeWidth={3} strokeLinecap="round" />
      </Svg>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  spark: { position: 'absolute' },
  rocket: { position: 'absolute', width: 5, height: 18, borderRadius: 3, backgroundColor: '#FDE68A' },
  flash: { position: 'absolute', width: 36, height: 36, borderRadius: 18 },
});
