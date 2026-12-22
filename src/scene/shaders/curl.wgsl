// Una pieza de cartón que se curva desde donde está agarrada. La curva, en radianes por centímetro,
// viaja en la última fila de su matriz, que en las demás es cero y no hace nada.

export struct Placed { world: vec3f, normal: vec3f }

export fn placed(m: mat4x4f, position: vec3f, normal: vec3f) -> Placed {
  let curl = m[0].w;
  var p = position;
  var n = normal;
  if (curl != 0.0) {
    let s = max(-position.y, 0.0);
    let a = curl * s;
    // El arco, por su serie: con poca curva la cuenta exacta divide por casi cero.
    let a2 = a * a;
    let long = s * (1.0 - a2 / 6.0 + a2 * a2 / 120.0);
    let deep = s * a * (0.5 - a2 / 24.0 + a2 * a2 / 720.0);
    let up = max(position.y, 0.0);
    let q = vec2f(cos(a), sin(a));
    p = vec3f(position.x, up - long + q.y * position.z, deep + q.x * position.z);
    n = vec3f(normal.x, normal.y * q.x + normal.z * q.y, normal.z * q.x - normal.y * q.y);
  }
  let turn = mat3x3f(m[0].xyz, m[1].xyz, m[2].xyz);
  return Placed(turn * p + m[3].xyz, turn * n);
}
