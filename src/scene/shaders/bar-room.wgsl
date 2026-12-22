// Lo que comparten el bar y su sombra.
export struct Bar {
  light_proj: mat4x4f,
  key: vec4f,      // hacia la luz principal, w: texel del mapa
  shift: vec4f,    // x: cuánto se corren los costados con el ancho de la pantalla, y: luz ambiente, z: bombillas
  hung: array<vec4f, 20>, // dónde cuelga cada banderín y cada cuadro; el sexto es Diego
}

/** De −1 a 1, cuánto sigue a su costado. Desde 10 es algo colgado, que se puede mover. En 4 sólo está cuando entra: en pantallas angostas se va de cuadro. */
export fn place(position: vec3f, anchor: f32, shift: f32, hung: vec4f) -> vec3f {
  if (anchor > 9.0) { return position + vec3f(hung.xy, 0.0); }
  if (abs(anchor) > 2.0) {
    return position + vec3f(sign(anchor) * shift, select(0.0, 400.0, shift < -4.4), 0.0);
  }
  // Al angostarse, puerta y cuadro se arriman menos que el resto: así dejan ver los banderines.
  let near = select(1.0, 0.65, shift < 0.0 && abs(anchor) > 0.9);
  return position + vec3f(anchor * shift * near, 0.0, 0.0);
}
