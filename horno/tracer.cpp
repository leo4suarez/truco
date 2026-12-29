// El trazador de rayos del horno: calcula una sola vez, en la computadora, cómo se reparte la luz en la casa.
// Cada punto guarda por separado la luz del día y la de la lámpara, así en el juego se puede subir o bajar cada una.
//
//   c++ -O3 -march=native -std=c++20 tracer.cpp -o tracer && ./tracer casa.bin salida.bin [muestras]

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <thread>
#include <vector>

struct V { float x = 0, y = 0, z = 0; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static inline V& operator+=(V& a, V b) { a = a + b; return a; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline float len(V a) { return std::sqrt(dot(a, a)); }
static inline V norm(V a) { float l = len(a); return l > 0 ? a * (1 / l) : V{0, 0, 1}; }
static inline float lum(V c) { return c.x * 0.3f + c.y * 0.59f + c.z * 0.11f; }
static inline V mix(V a, V b, float t) { return a + (b - a) * t; }
static inline float clamp01(float v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
static inline float smooth(float a, float b, float v) { float t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); }
static const float PI = 3.14159265f;

struct Rng {
  uint64_t s;
  explicit Rng(uint64_t seed) : s(seed * 0x9E3779B97F4A7C15ull + 0x1234567) { next(); next(); }
  uint32_t next() { uint64_t o = s; s = o * 6364136223846793005ull + 1442695040888963407ull; uint32_t x = uint32_t(((o >> 18) ^ o) >> 27), r = uint32_t(o >> 59); return (x >> r) | (x << ((-r) & 31)); }
  float f() { return (next() >> 8) * (1.0f / 16777216.0f); }
};

// Los mismos números que `kinds.ts`.
enum Kind { PLASTER, BRICK, STONE, WOOD, LEATHER, CLOTH, METAL, ENAMEL, GLAZE, IRON, HORN, PLUSH, WOOL, PRINT, STAMP, WOVEN, FLOOR, SCREEN, DARK, BOTTLE, HAMMERED, NOTE, SPOT, GLASS, FACADE, LEAF };
static bool two_sided(int k) { return k == LEAF || k == SCREEN || k == WOVEN || k == CLOTH || k == PRINT || k == DARK; }

struct Tri { V a, e1, e2; uint32_t v[3]; uint8_t kind, layer; };
static std::vector<V> P, N, C;
static std::vector<Tri> T;

// ------------------------------------------------------------------ jerarquía de cajas

struct Box { V lo{1e30f, 1e30f, 1e30f}, hi{-1e30f, -1e30f, -1e30f};
  void grow(V p) { lo = {std::min(lo.x, p.x), std::min(lo.y, p.y), std::min(lo.z, p.z)}; hi = {std::max(hi.x, p.x), std::max(hi.y, p.y), std::max(hi.z, p.z)}; }
  void grow(const Box& b) { grow(b.lo); grow(b.hi); }
  float area() const { V d = hi - lo; return d.x < 0 ? 0 : d.x * d.y + d.y * d.z + d.z * d.x; } };
struct Node { V lo; uint32_t first; V hi; uint32_t count; };
struct Bvh {
  std::vector<Node> nodes;
  std::vector<Tri> tris;
  void build(const std::vector<Tri>& input) {
    size_t n = input.size();
    std::vector<uint32_t> order(n);
    std::vector<Box> boxes(n);
    std::vector<V> mid(n);
    for (size_t i = 0; i < n; i++) { order[i] = uint32_t(i); const Tri& t = input[i]; boxes[i].grow(t.a); boxes[i].grow(t.a + t.e1); boxes[i].grow(t.a + t.e2); mid[i] = (boxes[i].lo + boxes[i].hi) * 0.5f; }
    nodes.reserve(n * 2);
    nodes.push_back({});
    std::function<void(uint32_t, uint32_t, uint32_t)> split = [&](uint32_t id, uint32_t from, uint32_t to) {
      Box all, centers;
      for (uint32_t i = from; i < to; i++) { all.grow(boxes[order[i]]); centers.grow(mid[order[i]]); }
      nodes[id].lo = all.lo; nodes[id].hi = all.hi;
      uint32_t count = to - from;
      float best = count * all.area(); int axis = -1, cut = 0;
      const int B = 16;
      V size = centers.hi - centers.lo;
      if (count > 3) for (int a = 0; a < 3; a++) {
        float s = (&size.x)[a], o = (&centers.lo.x)[a];
        if (s < 1e-6f) continue;
        Box bins[B]; uint32_t c[B] = {};
        for (uint32_t i = from; i < to; i++) { int b = std::min(B - 1, int(((&mid[order[i]].x)[a] - o) / s * B)); bins[b].grow(boxes[order[i]]); c[b]++; }
        Box l; uint32_t lc = 0; float la[B]; uint32_t ln[B];
        for (int b = 0; b < B; b++) { if (c[b]) l.grow(bins[b]); lc += c[b]; la[b] = l.area(); ln[b] = lc; }
        Box r; uint32_t rc = 0;
        for (int b = B - 1; b > 0; b--) { if (c[b]) r.grow(bins[b]); rc += c[b]; float cost = 0.6f * all.area() + ln[b - 1] * la[b - 1] + rc * r.area(); if (ln[b - 1] && rc && cost < best) { best = cost; axis = a; cut = b; } }
      }
      if (axis < 0 && count <= 8) { nodes[id].first = from; nodes[id].count = count; return; }
      uint32_t m;
      if (axis < 0) m = (from + to) / 2;
      else { float s = (&size.x)[axis], o = (&centers.lo.x)[axis]; m = uint32_t(std::partition(order.begin() + from, order.begin() + to, [&](uint32_t i) { return std::min(B - 1, int(((&mid[i].x)[axis] - o) / s * B)) < cut; }) - order.begin()); }
      uint32_t kids = uint32_t(nodes.size());
      nodes.push_back({}); nodes.push_back({});
      nodes[id].first = kids; nodes[id].count = 0;
      split(kids, from, m); split(kids + 1, m, to);
    };
    split(0, 0, uint32_t(n));
    tris.resize(n);
    for (size_t i = 0; i < n; i++) tris[i] = input[order[i]];
  }
};
struct Hit { float t = 1e30f, u = 0, v = 0; const Tri* tri = nullptr; };
static inline float enter(const Node& n, V o, V inv, float far) {
  float x0 = (n.lo.x - o.x) * inv.x, x1 = (n.hi.x - o.x) * inv.x, y0 = (n.lo.y - o.y) * inv.y, y1 = (n.hi.y - o.y) * inv.y, z0 = (n.lo.z - o.z) * inv.z, z1 = (n.hi.z - o.z) * inv.z;
  float a = std::max(std::max(std::min(x0, x1), std::min(y0, y1)), std::max(std::min(z0, z1), 0.0f));
  float b = std::min(std::min(std::max(x0, x1), std::max(y0, y1)), std::min(std::max(z0, z1), far));
  return a <= b ? a : 1e30f;
}
/** El primer choque. La malla del hogar deja pasar algo más de la mitad. `any`: alcanza con saber si algo tapa. */
template <bool any> static bool trace(const Bvh& b, V o, V d, float far, Hit& hit, Rng& rng, int only = -1) {
  V inv{1 / (std::fabs(d.x) < 1e-9f ? 1e-9f : d.x), 1 / (std::fabs(d.y) < 1e-9f ? 1e-9f : d.y), 1 / (std::fabs(d.z) < 1e-9f ? 1e-9f : d.z)};
  uint32_t stack[64]; int top = 0; uint32_t id = 0;
  hit.t = far;
  if (b.nodes.empty() || enter(b.nodes[0], o, inv, far) > 1e29f) return false;
  while (true) {
    const Node& n = b.nodes[id];
    if (n.count) {
      for (uint32_t i = n.first; i < n.first + n.count; i++) {
        const Tri& t = b.tris[i];
        V p = cross(d, t.e2); float det = dot(t.e1, p);
        if (std::fabs(det) < 1e-12f) continue;
        float k = 1 / det; V s = o - t.a; float u = dot(s, p) * k; if (u < 0 || u > 1) continue;
        V q = cross(s, t.e1); float v = dot(d, q) * k; if (v < 0 || u + v > 1) continue;
        float w = dot(t.e2, q) * k; if (w < 1e-3f || w >= hit.t) continue;
        if (only >= 0 && t.layer != only) continue;
        if (t.kind == SCREEN && rng.f() < 0.52f) continue;
        hit = {w, u, v, &t};
        if (any) return true;
      }
    } else {
      float l = enter(b.nodes[n.first], o, inv, hit.t), r = enter(b.nodes[n.first + 1], o, inv, hit.t);
      uint32_t near = n.first, far_ = n.first + 1;
      if (r < l) { std::swap(l, r); std::swap(near, far_); }
      if (r < 1e29f) stack[top++] = far_;
      if (l < 1e29f) { id = near; continue; }
    }
    if (!top) break;
    id = stack[--top];
  }
  return hit.tri != nullptr;
}

static Bvh world, outdoors;

// ------------------------------------------------------------------ las luces

static const float LEFT = -339, RIGHT = 340, CEILING = 130, FLOOR_Y = -234, NEAR_Z = 430;
struct Portal { V at, u, v, n; V light; int sky; };
// Por dónde entra el día: las dos ventanas del fondo, y a espaldas de quien mira el ventanal de la izquierda y el paso a la galería.
static const Portal PORTALS[] = {
  {{-285, -117, -20}, {150, 0, 0}, {0, 128, 0}, {0, 0, 1}, {1, 1, 1}, 1},
  {{133.5f, -118.5f, -20}, {158.5f, 0, 0}, {0, 125, 0}, {0, 0, 1}, {1, 1, 1}, 2},
  {{LEFT + 1, -150, 392}, {0, 0, -126}, {0, 200, 0}, {1, 0, 0}, {12.5f, 10.6f, 7.4f}, 0},
  {{250, -190, NEAR_Z - 1}, {-120, 0, 0}, {0, 190, 0}, {0, 0, -1}, {5.2f, 5.0f, 4.5f}, 0},
};
static const int PORTAL_COUNT = 4;
/** El cielo visto desde adentro. A la izquierda pasa por los árboles, dorado; a la derecha es campo abierto. */
static V sky(V d, int side) {
  float up = smooth(-0.12f, 0.30f, d.y);
  if (side == 1) return mix(V{2.2f, 2.6f, 1.5f}, V{8.4f, 9.5f, 7.0f}, up);
  return mix(V{3.0f, 3.8f, 3.5f}, V{11.5f, 15.0f, 18.5f}, up);
}
// El sol de la tarde: bajo, desde atrás a la izquierda. Entra sólo por tres rendijas.
static const V SUN_DIR = norm(V{-0.60f, 0.27f, 0.755f});
static const V SUN = V{58, 42, 23};
struct Slot { float x0, x1, y0, y1, z; };
/** Las rendijas, sobre un plano a espaldas de quien mira. */
static const Slot SLOTS[] = {{-274, -262, 4, 30, 392}, {-640, -540, -18, -5, 392}, {-206, -197, -52, -20, 392}};

struct Lights { V day, lamp; };
static const V LAMP_AT{0, 74, 214}; static const float LAMP_R = 8.5f;
static const V LAMP{300, 206, 108};

static inline bool blocked(const Bvh& b, V o, V d, float far, Rng& rng) { Hit h; return trace<true>(b, o, d, far, h, rng); }

struct Direct { V L; V dir; float w; };
/** La luz que llega derecho a `p`: devuelve hasta tres rayos, con su peso sin el coseno. */
static int direct(V p, V n, Rng& rng, Direct* day, Direct& lamp, bool both) {
  int count = 0;
  // Las ventanas, eligiendo una al azar en proporción a lo que da.
  static const float share[PORTAL_COUNT] = {0.22f, 0.24f, 0.36f, 0.18f};
  float r = rng.f(); int k = 0;
  while (k < PORTAL_COUNT - 1 && r >= share[k]) { r -= share[k]; k++; }
  const Portal& q = PORTALS[k];
  V to = q.at + q.u * rng.f() + q.v * rng.f() - p;
  float d2 = dot(to, to), d = std::sqrt(d2);
  V w = to * (1 / d);
  float cn = dot(w, n), cl = -dot(w, q.n);
  // Lo que está del lado de afuera recibe el cielo por su cuenta.
  if (cn > 0 && cl > 0 && (p.z > -9 || !q.sky)) {
    V L = q.sky ? sky(w, q.sky) : q.light;
    // Más allá de la abertura todavía están los parantes y las celosías.
    float reach = q.sky ? d + 26 / std::max(0.2f, cl) : d - 0.5f;
    if (!blocked(world, p, w, reach, rng)) day[count++] = {L, w, cl * len(cross(q.u, q.v)) / (d2 * share[k])};
  }
  // El sol, por las rendijas.
  float cs = dot(SUN_DIR, n);
  if (cs > 0) {
    V s = norm(SUN_DIR + V{rng.f() - 0.5f, rng.f() - 0.5f, rng.f() - 0.5f} * 0.022f);
    float t = (SLOTS[0].z - p.z) / s.z;
    float x = p.x + s.x * t, y = p.y + s.y * t;
    bool through = false;
    for (const Slot& a : SLOTS) if (x > a.x0 && x < a.x1 && y > a.y0 && y < a.y1) through = true;
    // Hojas de afuera que la recortan.
    if (through) { float leaf = std::sin(x * 0.55f + 2 * std::sin(y * 0.21f)) * std::sin(y * 0.38f + 1.4f * std::sin(x * 0.17f)); if (leaf > 0.45f) through = false; }
    if (through) {
      float far = t;
      if (s.x < 0) far = std::min(far, (LEFT + 2 - p.x) / s.x);
      if (!blocked(world, p, s, far, rng)) day[count++] = {SUN, s, 1.0f / PI};
    }
  }
  lamp.w = 0;
  if (both) {
    V o{rng.f() * 2 - 1, rng.f() * 2 - 1, rng.f() * 2 - 1};
    while (dot(o, o) > 1) o = {rng.f() * 2 - 1, rng.f() * 2 - 1, rng.f() * 2 - 1};
    V tl = LAMP_AT + norm(o) * LAMP_R - p;
    float l2 = dot(tl, tl), l = std::sqrt(l2);
    V wl = tl * (1 / l);
    if (dot(wl, n) > 0 && !blocked(world, p, wl, l, rng)) {
      // Una pantalla de tela: hacia arriba y hacia abajo sale más que hacia los costados.
      float shade = 0.62f + 0.38f * std::fabs(wl.y);
      lamp = {LAMP, wl, shade * PI * LAMP_R * LAMP_R / l2};
    }
  }
  return count;
}

static inline V around(V n, V l) { V t = norm(std::fabs(n.x) > 0.7f ? cross(n, V{0, 1, 0}) : cross(n, V{1, 0, 0})); V b = cross(n, t); return t * l.x + b * l.y + n * l.z; }
static inline V cosine(V n, float a, float b) { float r = std::sqrt(a), t = 2 * PI * b; return around(n, {r * std::cos(t), r * std::sin(t), std::sqrt(std::max(0.0f, 1 - a))}); }

static V facade_color(V p) {
  if (std::fabs(p.x) < 50 && p.y > -112 && p.y < 0 && p.z < -1) return {0.115f, 0.082f, 0.060f};
  if (p.y < -109.7f) return {0.64f, 0.60f, 0.49f};
  return {0.545f, 0.475f, 0.305f};
}
struct Surface { V p, n, g, c; int kind; bool back; };
static Surface surface(const Hit& h, V o, V d) {
  const Tri& t = *h.tri; Surface s;
  s.p = o + d * h.t; s.kind = t.kind;
  s.g = norm(cross(t.e1, t.e2));
  float w = 1 - h.u - h.v;
  s.n = norm(N[t.v[0]] * w + N[t.v[1]] * h.u + N[t.v[2]] * h.v);
  s.c = t.kind == FACADE ? facade_color(s.p) : C[t.v[0]] * w + C[t.v[1]] * h.u + C[t.v[2]] * h.v;
  if (t.kind == METAL || t.kind == HAMMERED) s.c = s.c * 0.72f;
  s.back = dot(s.g, d) > 0;
  if (s.back) { s.g = s.g * -1; s.n = s.n * -1; }
  if (dot(s.n, s.g) < 0.05f) s.n = s.g;
  return s;
}

/** Lo que sale de `s` hacia afuera: rebotes hasta que no quede casi nada. */
static Lights radiance(Surface s, Rng& rng, int most) {
  Lights out{}; V k{1, 1, 1};
  for (int b = 0; b < most; b++) {
    k = k * s.c;
    V o = s.p + s.g * 0.02f;
    Direct day[3], lamp; int n = direct(o, s.n, rng, day, lamp, true);
    for (int i = 0; i < n; i++) out.day += k * day[i].L * (day[i].w * std::max(0.0f, dot(day[i].dir, s.n)) / PI);
    if (lamp.w > 0) out.lamp += k * lamp.L * (lamp.w * std::max(0.0f, dot(lamp.dir, s.n)) / PI);
    if (b + 1 == most) break;
    float keep = std::min(0.95f, std::max(k.x, std::max(k.y, k.z)) * 1.6f);
    if (b > 0) { if (rng.f() > keep) break; k = k * (1 / keep); }
    V d = cosine(s.n, rng.f(), rng.f());
    if (dot(d, s.g) <= 0) break;
    Hit h; if (!trace<false>(world, o, d, 1e30f, h, rng)) { if (o.z < -9) out.day += k * sky(d, o.x < 0 ? 1 : 2); break; }
    s = surface(h, o, d);
  }
  return out;
}

// ------------------------------------------------------------------ lo que se guarda en cada punto

struct Baked { V day, day_dir, lamp, lamp_dir; float ao = 0, valid = 0; };
struct Sum { V day, day_dir, lamp, lamp_dir; float day_w = 0, lamp_w = 0, open = 0; int good = 0, total = 0; };
static void gather(V p, V n, V g, float a, float b, Rng& rng, Sum& s) {
  s.total++;
  V o = p + g * 0.03f;
  V d = cosine(n, a, b);
  if (dot(d, g) <= 0.001f) { s.total--; return; }
  Hit h; bool struck = trace<false>(world, o, d, 1e30f, h, rng);
  // Un punto metido adentro de otra cosa no cuenta: si no, mancha a los de al lado.
  if (struck && !two_sided(h.tri->kind) && dot(cross(h.tri->e1, h.tri->e2), d) > 0) return;
  s.good++;
  s.open += struck ? clamp01(h.t / 26) : 1;
  float c = std::max(0.08f, dot(d, n));
  if (struck || p.z < -9) {
    Lights L{};
    if (struck) L = radiance(surface(h, o, d), rng, 6);
    else L.day = sky(d, p.x < 0 ? 1 : 2);
    s.day += L.day * PI; s.lamp += L.lamp * PI;
    float w = lum(L.day) * PI / c; s.day_dir += d * w; s.day_w += w;
    w = lum(L.lamp) * PI / c; s.lamp_dir += d * w; s.lamp_w += w;
  }
  Direct day[3], lamp; int k = direct(o, n, rng, day, lamp, true);
  for (int i = 0; i < k; i++) { s.day += day[i].L * (day[i].w * dot(day[i].dir, n)); float w = lum(day[i].L) * day[i].w; s.day_dir += day[i].dir * w; s.day_w += w; }
  if (lamp.w > 0) { s.lamp += lamp.L * (lamp.w * dot(lamp.dir, n)); float w = lum(lamp.L) * lamp.w; s.lamp_dir += lamp.dir * w; s.lamp_w += w; }
}
static Baked close(const Sum& s) {
  Baked b; if (!s.good || s.good < s.total * 0.12f) return b;
  float k = 1.0f / s.good;
  b.day = s.day * k; b.lamp = s.lamp * k; b.ao = s.open * k; b.valid = 1;
  if (s.day_w > 0) b.day_dir = s.day_dir * (1 / s.day_w);
  if (s.lamp_w > 0) b.lamp_dir = s.lamp_dir * (1 / s.lamp_w);
  return b;
}

static void parallel(size_t n, size_t grain, const std::function<void(size_t, size_t)>& work, const char* label) {
  std::atomic<size_t> next{0}; std::vector<std::thread> pool; auto t0 = std::chrono::steady_clock::now();
  for (unsigned i = 0; i < std::thread::hardware_concurrency(); i++) pool.emplace_back([&] { for (size_t a; (a = next.fetch_add(grain)) < n;) work(a, std::min(n, a + grain)); });
  for (auto& t : pool) t.join();
  std::printf("  %s: %.1f s\n", label, std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count()); std::fflush(stdout);
}

template <class X> static void put(FILE* f, const std::vector<X>& v) { std::fwrite(v.data(), sizeof(X), v.size(), f); }

struct Header { uint32_t magic, solid_v, solid_i, facade_v, facade_i, leaf_v, leaf_i, views; };
struct View { float z, x0, y0, x1, y1; int32_t w, h, layer, side; };

int main(int argc, char** argv) {
  if (argc < 3) { std::puts("tracer casa.bin salida.bin [muestras] [pared|vertices|reflejo|jardin…]"); return 1; }
  int spp = argc > 3 ? std::atoi(argv[3]) : 256;
  auto wants = [&](const char* what) { if (argc < 5) return true; for (int i = 4; i < argc; i++) if (!std::strcmp(argv[i], what)) return true; return false; };
  FILE* in = std::fopen(argv[1], "rb"); if (!in) { std::perror(argv[1]); return 1; }
  Header h; if (std::fread(&h, sizeof h, 1, in) != 1 || h.magic != 0x41534143) { std::puts("archivo desconocido"); return 1; }
  std::vector<uint32_t> degree;
  auto mesh = [&](uint32_t vn, uint32_t in_, std::vector<Tri>& to) {
    // Posición, normal, color y material, uno atrás del otro; después los triángulos.
    std::vector<float> v(size_t(vn) * 11); std::vector<uint32_t> ix(in_);
    if (std::fread(v.data(), 4, v.size(), in) != v.size() || std::fread(ix.data(), 4, ix.size(), in) != ix.size()) { std::puts("archivo cortado"); std::exit(1); }
    uint32_t base = uint32_t(P.size()); std::vector<uint8_t> kind(vn), layer(vn);
    for (uint32_t i = 0; i < vn; i++) { float* q = &v[size_t(i) * 11]; P.push_back({q[0], q[1], q[2]}); N.push_back({q[3], q[4], q[5]}); C.push_back({q[6], q[7], q[8]}); kind[i] = uint8_t(q[9]); layer[i] = uint8_t(q[10]); }
    for (uint32_t i = 0; i < in_; i += 3) { uint32_t a = ix[i], b = ix[i + 1], c = ix[i + 2]; V pa = P[base + a]; to.push_back({pa, P[base + b] - pa, P[base + c] - pa, {base + a, base + b, base + c}, kind[a], layer[a]}); }
  };
  std::vector<Tri> room, out;
  mesh(h.solid_v, h.solid_i, room); mesh(h.facade_v, h.facade_i, room); mesh(h.leaf_v, h.leaf_i, out);
  std::vector<View> views(h.views); if (h.views && std::fread(views.data(), sizeof(View), h.views, in) != h.views) return 1;
  std::fclose(in);
  world.build(room); outdoors.build(out);
  std::printf("  %zu triángulos adentro, %zu afuera\n", room.size(), out.size());
  FILE* f = std::fopen(argv[2], "wb");

  // Una foto de prueba, sin pasar por el juego: VISTA="x,y,z,rx,ry,rz,foco,ancho,alto,día,lámpara".
  if (const char* view = std::getenv("VISTA")) {
    float q[11]; if (std::sscanf(view, "%f,%f,%f,%f,%f,%f,%f,%f,%f,%f,%f", q, q + 1, q + 2, q + 3, q + 4, q + 5, q + 6, q + 7, q + 8, q + 9, q + 10) != 11) return 1;
    V eye{q[0], q[1], q[2]}, r{q[3], q[4], q[5]}; float t = std::max(1e-9f, len(r)); V a = r * (1 / t); float s = std::sin(t), c = std::cos(t), v = 1 - c;
    V m0{c + a.x * a.x * v, a.x * a.y * v - a.z * s, a.x * a.z * v + a.y * s}, m1{a.y * a.x * v + a.z * s, c + a.y * a.y * v, a.y * a.z * v - a.x * s}, m2{a.z * a.x * v - a.y * s, a.z * a.y * v + a.x * s, c + a.z * a.z * v};
    int w = int(q[7]), hh = int(q[8]); std::vector<V> img(w * hh);
    parallel(hh, 2, [&](size_t from, size_t to) { for (size_t j = from; j < to; j++) for (int i = 0; i < w; i++) {
      Rng rng(j * w + i); V sum{};
      for (int k = 0; k < spp; k++) {
        float x = (i + rng.f() - w * 0.5f) / (q[6] * w), y = -(j + rng.f() - hh * 0.5f) / (q[6] * w);
        V d = norm(V{m0.x * x + m0.y * y - m0.z, m1.x * x + m1.y * y - m1.z, m2.x * x + m2.y * y - m2.z}); Hit z;
        V l; if (!trace<false>(world, eye, d, 1e30f, z, rng)) l = sky(d, d.x < 0 ? 1 : 2) * (0.35f * q[9]); else { Lights L = radiance(surface(z, eye, d), rng, 6); l = L.day * q[9] + L.lamp * q[10]; }
        float top = std::max(l.x, std::max(l.y, l.z)); if (top > 12) l = l * (12 / top); sum += l;
      }
      img[j * w + i] = sum * (1.0f / spp);
    } }, "vista");
    std::fprintf(f, "PF\n%d %d\n-1.0\n", w, hh); for (int j = hh - 1; j >= 0; j--) std::fwrite(&img[j * w], sizeof(V), w, f); std::fclose(f); return 0;
  }

  // ---------------- los vértices
  std::vector<Baked> light(h.solid_v);
  if (wants("vertices")) {
    std::vector<uint32_t> start(h.solid_v + 1), list;
    for (const Tri& t : room) for (uint32_t v : t.v) if (v < h.solid_v) start[v + 1]++;
    for (uint32_t i = 0; i < h.solid_v; i++) start[i + 1] += start[i];
    list.resize(start[h.solid_v]); std::vector<uint32_t> at(start.begin(), start.end() - 1);
    for (uint32_t i = 0; i < room.size(); i++) for (uint32_t v : room[i].v) if (v < h.solid_v) list[at[v]++] = i;
    parallel(h.solid_v, 256, [&](size_t from, size_t to) {
      for (size_t i = from; i < to; i++) {
        Rng rng(i + 7); Sum s; uint32_t n = start[i + 1] - start[i];
        if (!n) continue;
        int side = std::max(1, int(std::sqrt(float(spp))));
        for (int k = 0; k < side * side; k++) {
          // Alrededor del vértice, repartido entre los triángulos que lo tocan.
          const Tri& t = room[list[start[i] + rng.next() % n]];
          float a = rng.f() * 0.42f, b = rng.f() * 0.42f; if (a + b > 0.42f) { a = 0.42f - a; b = 0.42f - b; }
          int me = t.v[0] == i ? 0 : t.v[1] == i ? 1 : 2; uint32_t q = t.v[(me + 1) % 3], r = t.v[(me + 2) % 3];
          V p = P[i] * (1 - a - b) + P[q] * a + P[r] * b; V nn = norm(N[i] * (1 - a - b) + N[q] * a + N[r] * b); V g = norm(cross(t.e1, t.e2));
          if (dot(nn, g) < 0.05f) nn = g;
          gather(p, nn, g, (k / side + rng.f()) / side, (k % side + rng.f()) / side, rng, s);
        }
        light[i] = close(s);
      }
    }, "vértices");
    // Los que quedaron adentro de otra cosa toman la luz de sus vecinos.
    for (int pass = 0; pass < 24; pass++) {
      std::vector<Baked> add(h.solid_v); std::vector<int> n(h.solid_v); size_t left = 0;
      for (const Tri& t : room) for (int k = 0; k < 3; k++) { uint32_t a = t.v[k]; if (a >= h.solid_v || light[a].valid) continue; for (int j = 1; j < 3; j++) { uint32_t b = t.v[(k + j) % 3]; if (b < h.solid_v && light[b].valid) { Baked& s = add[a]; const Baked& q = light[b]; s.day += q.day; s.day_dir += q.day_dir; s.lamp += q.lamp; s.lamp_dir += q.lamp_dir; s.ao += q.ao; n[a]++; } } }
      for (uint32_t i = 0; i < h.solid_v; i++) if (!light[i].valid) { if (!n[i]) { left++; continue; } float k = 1.0f / n[i]; const Baked& s = add[i]; light[i] = {s.day * k, s.day_dir * k, s.lamp * k, s.lamp_dir * k, s.ao * k, 1}; }
      if (!left) break;
      if (pass < 23) continue;
      // Quedaron islas enteras tapadas: toman la del punto iluminado más cercano.
      std::vector<uint32_t> lost; for (uint32_t i = 0; i < h.solid_v; i++) if (!light[i].valid && start[i + 1] > start[i]) lost.push_back(i);
      std::vector<Baked> found(lost.size());
      parallel(lost.size(), 8, [&](size_t from, size_t to) { for (size_t k = from; k < to; k++) { float best = 1e30f; uint32_t i = lost[k];
        for (uint32_t j = 0; j < h.solid_v; j++) if (light[j].valid) { V d = P[j] - P[i]; float far = dot(d, d) * (1.6f - 0.6f * dot(N[i], N[j])); if (far < best) { best = far; found[k] = light[j]; } } } }, "sin luz");
      for (size_t k = 0; k < lost.size(); k++) light[lost[k]] = found[k];
    }
  }
  if (wants("vertices")) {
    // Lo que queda de ruido se reparte entre vecinos que miran para el mismo lado y tienen una luz parecida.
    for (int pass = 0; pass < 3; pass++) {
      std::vector<Baked> sum = light; std::vector<float> w(h.solid_v, 1.0f);
      auto close_to = [](V a, V b) { float d = std::log2((lum(a) + 1e-3f) / (lum(b) + 1e-3f)); return d * d; };
      for (const Tri& t : room) for (int k = 0; k < 3; k++) { uint32_t a = t.v[k], b = t.v[(k + 1) % 3]; if (a >= h.solid_v || b >= h.solid_v) continue;
        float same = std::max(0.0f, dot(N[a], N[b])); same *= same; same *= same; same *= same;
        float far = len(P[a] - P[b]); float q = 0.5f * same * std::exp(-(close_to(light[a].day, light[b].day) + close_to(light[a].lamp, light[b].lamp)) * 9) / (1 + far * 0.25f);
        auto add = [&](Baked& s, const Baked& z) { s.day += z.day * q; s.day_dir += z.day_dir * q; s.lamp += z.lamp * q; s.lamp_dir += z.lamp_dir * q; s.ao += z.ao * q; };
        add(sum[a], light[b]); w[a] += q; add(sum[b], light[a]); w[b] += q; }
      for (uint32_t i = 0; i < h.solid_v; i++) { float k = 1 / w[i]; const Baked& s = sum[i]; light[i] = {s.day * k, s.day_dir * k, s.lamp * k, s.lamp_dir * k, s.ao * k, s.valid}; }
    }
  }
  put(f, light);

  // ---------------- la pared del fondo
  const int MW = 680, MH = 364; // un punto por unidad
  std::vector<Baked> wall(MW * MH);
  if (wants("pared")) {
    int side = std::max(1, int(std::sqrt(float(spp * 2))));
    parallel(MH, 2, [&](size_t from, size_t to) {
      for (size_t j = from; j < to; j++) for (int i = 0; i < MW; i++) {
        Rng rng(j * MW + i + 99991); Sum s;
        for (int k = 0; k < side * side; k++) {
          float x = LEFT + (i + rng.f()) * (RIGHT - LEFT) / MW, y = CEILING - (j + rng.f()) * (CEILING - FLOOR_Y) / MH;
          bool deep = std::fabs(x) < 50 && y < 0 && y > -112;
          float z = deep ? -2.6f : y < -110 ? 1.1f : 0;
          bool hole = (x > -284 && x < -136 && y > -116 && y < 10) || (x > 134.5f && x < 291 && y > -117.5f && y < 5.5f) || (std::fabs(x) < 49 && y < -112.5f && y > -205);
          if (hole) { s.total++; continue; }
          gather({x, y, z}, {0, 0, 1}, {0, 0, 1}, (k / side + rng.f()) / side, (k % side + rng.f()) / side, rng, s);
        }
        wall[j * MW + i] = close(s);
      }
    }, "pared");
    for (int pass = 0; pass < 200; pass++) {
      std::vector<Baked> next = wall; bool missing = false;
      for (int j = 0; j < MH; j++) for (int i = 0; i < MW; i++) if (!wall[j * MW + i].valid) {
        Baked s{}; int n = 0;
        for (auto [dx, dy] : {std::pair{1, 0}, {-1, 0}, {0, 1}, {0, -1}}) { int x = i + dx, y = j + dy; if (x < 0 || y < 0 || x >= MW || y >= MH) continue; const Baked& q = wall[y * MW + x]; if (!q.valid) continue; s.day += q.day; s.day_dir += q.day_dir; s.lamp += q.lamp; s.lamp_dir += q.lamp_dir; s.ao += q.ao; n++; }
        if (!n) { missing = true; continue; }
        float k = 1.0f / n; next[j * MW + i] = {s.day * k, s.day_dir * k, s.lamp * k, s.lamp_dir * k, s.ao * k, 1};
      }
      wall.swap(next); if (!missing) break;
    }
  }
  if (wants("pared")) for (int pass = 0; pass < 2; pass++) {
    // Un punto mucho más brillante que todos los que lo rodean es suerte, no luz.
    std::vector<Baked> next = wall;
    for (int j = 1; j + 1 < MH; j++) for (int i = 1; i + 1 < MW; i++) {
      float d[8], l[8]; int k = 0;
      for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) if (dx || dy) { const Baked& q = wall[(j + dy) * MW + i + dx]; d[k] = lum(q.day); l[k++] = lum(q.lamp); }
      std::nth_element(d, d + 5, d + 8); std::nth_element(l, l + 5, l + 8);
      Baked& c = next[j * MW + i]; float a = lum(c.day), b = lum(c.lamp);
      if (a > d[5] * 1.12f) c.day = c.day * (d[5] * 1.05f / a);
      if (b > l[5] * 1.12f) c.lamp = c.lamp * (l[5] * 1.05f / b);
    }
    wall.swap(next);
  }
  if (wants("pared")) for (int step : {1, 2, 4}) {
    // Lo mismo en la pared, con vecinos cada vez más lejanos: las sombras quedan, el grano se va.
    std::vector<Baked> next(MW * MH);
    parallel(MH, 8, [&](size_t from, size_t to) { for (int j = int(from); j < int(to); j++) for (int i = 0; i < MW; i++) {
      const Baked& c = wall[j * MW + i]; Baked s{}; float w = 0; bool up = j < 240;
      for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++) { int x = i + dx * step, y = j + dy * step; if (x < 0 || y < 0 || x >= MW || y >= MH || (y < 240) != up) continue;
        const Baked& q = wall[y * MW + x]; float a = std::log2((lum(q.day) + 1e-3f) / (lum(c.day) + 1e-3f)), b = std::log2((lum(q.lamp) + 1e-3f) / (lum(c.lamp) + 1e-3f)), o = q.ao - c.ao;
        float g = std::exp(-0.5f * (dx * dx + dy * dy) / 1.2f - (a * a + b * b) * (step == 1 ? 14 : 40) - o * o * 90);
        s.day += q.day * g; s.day_dir += q.day_dir * g; s.lamp += q.lamp * g; s.lamp_dir += q.lamp_dir * g; s.ao += q.ao * g; w += g; }
      float k = 1 / w; next[j * MW + i] = {s.day * k, s.day_dir * k, s.lamp * k, s.lamp_dir * k, s.ao * k, 1};
    } }, "limpieza");
    wall.swap(next);
  }
  put(f, wall);

  // ---------------- lo que se refleja: la casa entera vista desde el medio, cada vez más borrosa
  const V EYE{0, -72, 130}; const int RW = 256, RH = 128, LEVELS = 6;
  std::vector<V> day(RW * RH), lamp(RW * RH);
  if (wants("reflejo")) {
    auto toward = [&](float u, float v) { float a = (u - 0.5f) * 2 * PI, b = v * PI; return V{std::sin(b) * std::sin(a), std::cos(b), -std::sin(b) * std::cos(a)}; };
    parallel(RH, 1, [&](size_t from, size_t to) {
      for (size_t j = from; j < to; j++) for (int i = 0; i < RW; i++) {
        Rng rng(j * RW + i + 5); V a{}, b{}; int n = std::max(16, spp);
        for (int k = 0; k < n; k++) {
          V d = toward((i + rng.f()) / RW, (j + rng.f()) / RH); Hit q; V o = EYE;
          bool struck = trace<false>(world, o, d, 1e30f, q, rng);
          if (!struck) { a += sky(d, d.x < 0 ? 1 : 2); continue; }
          // El ventanal de atrás también se refleja.
          bool shown = false;
          for (int w = 2; w < PORTAL_COUNT; w++) { const Portal& t = PORTALS[w]; float dn = dot(d, t.n); if (dn >= 0) continue; float s = dot(t.at - o, t.n) / dn; if (s < 0 || s > q.t + 3) continue; V r = o + d * s - t.at; float x = dot(r, t.u) / dot(t.u, t.u), y = dot(r, t.v) / dot(t.v, t.v); if (x > 0 && x < 1 && y > 0 && y < 1) { bool bar = std::fabs(x * 3 - std::round(x * 3)) < 0.06f || std::fabs(y * 3 - std::round(y * 3)) < 0.04f; if (!bar) { a += t.light; shown = true; } } }
          V tl = LAMP_AT - o; float along = dot(tl, d); if (along > 0 && len(tl - d * along) < LAMP_R && along < q.t) b += V{26, 18, 9.5f};
          if (shown) continue;
          Lights L = radiance(surface(q, o, d), rng, 5); a += L.day; b += L.lamp;
        }
        day[j * RW + i] = a * (1.0f / n); lamp[j * RW + i] = b * (1.0f / n);
      }
    }, "reflejo");
    put(f, day); put(f, lamp);
    for (int level = 1; level < LEVELS; level++) {
      int w = RW >> level, hh = RH >> level; float rough = level / float(LEVELS - 1); float alpha = rough * rough;
      std::vector<V> a(w * hh), b(w * hh);
      parallel(hh, 1, [&](size_t from, size_t to) {
        for (size_t j = from; j < to; j++) for (int i = 0; i < w; i++) {
          Rng rng(level * 100000 + j * w + i); V n = toward((i + 0.5f) / w, (j + 0.5f) / hh), sa{}, sb{}; float sw = 0;
          for (int k = 0; k < 900; k++) {
            float u = rng.f(), v = rng.f(); float ct = std::sqrt((1 - u) / (1 + (alpha * alpha - 1) * u)), st = std::sqrt(std::max(0.0f, 1 - ct * ct));
            V m = around(n, {st * std::cos(2 * PI * v), st * std::sin(2 * PI * v), ct}); V l = m * (2 * dot(n, m)) - n; float nl = dot(n, l); if (nl <= 0) continue;
            float uu = std::atan2(l.x, -l.z) / (2 * PI) + 0.5f, vv = std::acos(std::max(-1.0f, std::min(1.0f, l.y))) / PI;
            int x = std::min(RW - 1, int(uu * RW)), y = std::min(RH - 1, int(vv * RH));
            sa += day[y * RW + x] * nl; sb += lamp[y * RW + x] * nl; sw += nl;
          }
          a[j * w + i] = sa * (1 / sw); b[j * w + i] = sb * (1 / sw);
        }
      }, "borroso");
      put(f, a); put(f, b);
    }
  }

  // ---------------- el jardín, en capas: así al girar se mueven unas contra otras
  if (wants("jardin")) {
    const V eye{0, -112, 300}; const V sun = norm(V{0.42f, 0.62f, -0.66f}); const V sunlight{30, 25, 15.5f};
    auto dome = [&](V d) { return mix(V{4.2f, 4.5f, 4.6f}, V{2.4f, 3.4f, 5.2f}, smooth(0.0f, 0.9f, d.y)); };
    for (const View& q : views) {
      std::vector<float> img(size_t(q.w) * q.h * 4);
      parallel(q.h, 4, [&](size_t from, size_t to) {
        for (size_t j = from; j < to; j++) for (int i = 0; i < q.w; i++) {
          Rng rng(uint64_t(q.layer) * 7919 + j * q.w + i); V c{}; float cover = 0; int n = std::max(16, spp / 2);
          for (int k = 0; k < n; k++) {
            V to_{q.x0 + (q.x1 - q.x0) * (i + rng.f()) / q.w, q.y1 + (q.y0 - q.y1) * (j + rng.f()) / q.h, q.z};
            V o = eye, d = norm(to_ - eye); Hit s; if (!trace<false>(outdoors, o, d, 1e30f, s, rng, q.layer)) continue;
            cover += 1; V w{1, 1, 1};
            for (int b = 0; b < 5; b++) {
              Surface z = surface(s, o, d); bool leaf = z.kind == LEAF;
              V through = leaf ? V{z.c.x * 1.15f, z.c.y * 1.0f, z.c.z * 0.55f} : V{};
              float front = dot(sun, z.n); V start = z.p + z.g * (front > 0 ? 0.03f : -0.03f);
              if ((front > 0 || leaf) && !blocked(outdoors, start, norm(sun + V{rng.f() - 0.5f, rng.f() - 0.5f, rng.f() - 0.5f} * 0.02f), 1e30f, rng)) c += w * (front > 0 ? z.c : through) * sunlight * (std::fabs(front) / PI);
              bool cross_ = leaf && rng.f() < 0.5f; w = w * (cross_ ? through : z.c) * (leaf ? 2.0f : 1.0f);
              V m = cross_ ? z.n * -1 : z.n; d = cosine(m, rng.f(), rng.f()); o = z.p + (cross_ ? z.g * -0.03f : z.g * 0.03f);
              s = Hit{}; if (!trace<false>(outdoors, o, d, 1e30f, s, rng)) { if (d.y > -0.05f) c += w * dome(d); break; }
              if (lum(w) < 0.02f) break;
            }
          }
          float* p = &img[(j * q.w + i) * 4]; float k = cover ? 1 / cover : 0; p[0] = c.x * k; p[1] = c.y * k; p[2] = c.z * k; p[3] = cover / n;
        }
      }, "jardín");
      put(f, img);
    }
  }
  std::fclose(f);
  return 0;
}
