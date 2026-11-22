export const homeOrbCanvasScale = 1.6
export const homeOrbInitialTime = 3.16

const viewExtent = 1.042 * homeOrbCanvasScale
const orbitAngularSpeed = 1.52

interface OrbitProfile {
  heading: number
  radius: number
  flattening: number
  phase: number
}

interface OrbitShape extends OrbitProfile {
  bendX: number
  bendY: number
}

const orbitProfiles: OrbitProfile[] = [
  { heading: -1.02, radius: 1.18, flattening: 0.66, phase: 0.35 },
  { heading: -2.074, radius: 1.16, flattening: 0.62, phase: 2.73 },
  { heading: -1.661, radius: 1.23, flattening: 0.84, phase: 5.2 },
]

function randomOrbitShape(profile: OrbitProfile): OrbitShape {
  const bendDirection = Math.random() * 2 * Math.PI
  const bend = 0.023 + Math.random() * 0.034
  return {
    heading: profile.heading + (Math.random() - 0.5) * 1.10,
    radius: profile.radius + (Math.random() - 0.5) * 0.09,
    flattening: profile.flattening + (Math.random() - 0.5) * 0.20,
    phase: profile.phase + (Math.random() - 0.5) * 0.46,
    bendX: Math.cos(bendDirection) * bend,
    bendY: Math.sin(bendDirection) * bend,
  }
}

function orbitTransitionDuration() {
  return 2.1 + Math.random() * 1.8
}

function createOrbitMotion() {
  const trajectories = orbitProfiles.map((profile) => ({
    profile,
    from: { ...profile, bendX: 0, bendY: 0 },
    to: randomOrbitShape(profile),
    start: 0,
    end: orbitTransitionDuration(),
  }))
  const shapes = new Float32Array(trajectories.length * 4)
  const points = new Float32Array(trajectories.length * 4)

  function blend(from: number, to: number, weight: number) {
    return from + (to - from) * weight
  }

  return {
    shapes,
    points,
    update(elapsed: number) {
      for (let index = 0; index < trajectories.length; index++) {
        const trajectory = trajectories[index]
        if (elapsed >= trajectory.end) {
          trajectory.from = trajectory.to
          trajectory.to = randomOrbitShape(trajectory.profile)
          trajectory.start = elapsed
          trajectory.end = elapsed + orbitTransitionDuration()
        }
        const { from, to, start, end } = trajectory
        const progress = Math.max(0, (elapsed - start) / (end - start))
        const weight = progress * progress * (3 - 2 * progress)
        const heading = blend(from.heading, to.heading, weight)
        const angle = elapsed * orbitAngularSpeed + blend(from.phase, to.phase, weight)
        const offset = index * 4
        shapes[offset] = Math.cos(heading)
        shapes[offset + 1] = Math.sin(heading)
        shapes[offset + 2] = blend(from.radius, to.radius, weight)
        shapes[offset + 3] = blend(from.flattening, to.flattening, weight)
        points[offset] = Math.cos(angle)
        points[offset + 1] = Math.sin(angle)
        points[offset + 2] = blend(from.bendX, to.bendX, weight)
        points[offset + 3] = blend(from.bendY, to.bendY, weight)
      }
    },
  }
}

const vertexSource = `
attribute vec2 aPosition;
varying vec2 vPosition;

void main() {
  vPosition = aPosition;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

const fragmentSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
#else
  precision mediump float;
#endif

varying vec2 vPosition;
uniform sampler2D uSky;
uniform vec3 uAccent;
uniform mat3 uRotation;
uniform vec4 uOrbitShapes[3];
uniform vec4 uOrbitPoints[3];
uniform float uTime;
uniform float uPixel;
uniform float uViewExtent;

const float PI = 3.14159265;

vec3 sphereNormal(vec2 point) {
  return vec3(point, sqrt(max(0.0, 1.0 - dot(point, point))));
}

vec3 sampleSky(vec3 direction, float softness) {
  vec2 uv = vec2(
    0.5 + atan(direction.x, direction.z) / (2.0 * PI),
    0.5 - asin(clamp(direction.y, -1.0, 1.0)) / PI
  );
  return texture2D(uSky, uv, softness).rgb;
}

float reflection(vec3 normal, vec3 direction, float sharpness) {
  return pow(max(0.0, dot(normal, normalize(direction))), sharpness);
}

vec3 shadeSphere(vec2 point, float radius) {
  vec3 normal = sphereNormal(point);
  float fresnel = pow(1.0 - normal.z, 2.3);
  float edge = smoothstep(0.70, 1.0, radius);
  vec2 radial = point / max(radius, 0.001);

  // The glass compresses the view of the stars near the edge.
  float bend = pow(radius, 5.0) * 0.125;
  vec2 samplePoint = point * (1.0 - bend);
  float dispersion = edge * edge * (0.057 + 0.005 * sin(uTime * 0.57));

  vec3 frontDirection = uRotation * sphereNormal(samplePoint);
  vec3 front = sampleSky(frontDirection, -0.24);
  vec3 amberSample = sampleSky(uRotation * sphereNormal(samplePoint - radial * dispersion), -0.24);
  vec3 greenSample = sampleSky(uRotation * sphereNormal(samplePoint + radial * dispersion * 0.72), -0.24);

  // Tint the displaced samples so the edge stays in the product palette.
  vec3 luminance = vec3(0.2126, 0.7152, 0.0722);
  vec3 tintedEdge = dot(amberSample, luminance) * vec3(1.0, 0.70, 0.28) * 0.47
                 + dot(front, luminance) * uAccent * 0.76
                 + dot(greenSample, luminance) * vec3(0.36, 0.71, 0.35) * 0.47;
  front = mix(front, tintedEdge, edge);

  // The ray enters the glass and meets the far side of the sphere.
  vec3 ray = refract(vec3(0.0, 0.0, -1.0), normal, 0.69);
  vec3 exitPoint = normal - 2.0 * dot(normal, ray) * ray;
  vec3 farSide = sampleSky(uRotation * exitPoint, 0.65);

  float shimmer = 0.94 + 0.06 * sin(uTime * 1.35 + dot(frontDirection, vec3(21.0, 29.0, 19.0)));
  vec3 color = vec3(0.040, 0.051, 0.038);
  color += farSide * (0.41 - fresnel * 0.15);
  color += front * shimmer * (0.98 + edge * 0.40);

  // Broad, dim reflections leave room for the few sharp highlights.
  float drift = sin(uTime * 0.24) * 0.10;
  vec3 upperLight = vec3(-0.64 + drift, 0.54, 0.48);
  vec3 lowerLight = vec3(0.57, -0.67 + drift, 0.47);
  color += vec3(0.116, 0.152, 0.070) * reflection(normal, upperLight, 19.0);
  color += vec3(0.181, 0.213, 0.106) * reflection(normal, lowerLight, 14.0);
  color += vec3(0.288, 0.318, 0.194) * reflection(normal, vec3(0.67, -0.41, 0.6), 106.0);
  color += vec3(0.104, 0.121, 0.086) * reflection(normal, vec3(0.41 - drift, 0.81, 0.37), 33.0);

  float limeArc = pow(max(0.0, dot(radial, vec2(0.71, -0.71))), 9.0);
  float pearlArc = pow(max(0.0, dot(radial, vec2(-0.83, -0.55))), 14.0);
  float upperArc = pow(max(0.0, dot(radial, vec2(-0.59, 0.81))), 5.0);
  color += fresnel * (
    vec3(0.119, 0.145, 0.112)
    + vec3(0.294, 0.455, 0.116) * limeArc
    + vec3(0.242, 0.247, 0.148) * pearlArc
    + vec3(0.117, 0.196, 0.088) * upperArc
  );
  color += vec3(0.115, 0.187, 0.042) * limeArc * smoothstep(0.93, 0.99, radius);

  return clamp(color, 0.0, 1.0);
}

float orbitVisibility(float depth, float sphereAlpha) {
  float front = smoothstep(-0.06, 0.06, depth);
  return mix(1.0 - sphereAlpha, 1.0, front) * mix(0.64, 1.0, front);
}

float orbitRadius(vec2 direction, float radius, vec2 bend) {
  vec2 wave = vec2(direction.x * direction.x - direction.y * direction.y, 2.0 * direction.x * direction.y);
  return radius + dot(wave, bend);
}

vec3 orbitLight(vec2 point, float sphereAlpha, vec4 shape, vec4 light, vec3 tint) {
  vec2 axis = shape.xy;
  float radius = shape.z;
  float flattening = shape.w;
  vec2 head = light.xy;
  vec2 bend = light.zw;

  // Undo the tilt and foreshortening to find the angle on the 3D orbit.
  vec2 local = vec2(dot(point, axis), dot(point, vec2(-axis.y, axis.x)));
  vec2 circle = vec2(local.x, local.y / flattening);
  float distanceFromCenter = length(circle);
  vec2 direction = circle / max(0.001, distanceFromCenter);
  float behindHead = direction.x * head.y - direction.y * head.x;
  float along = smoothstep(0.18, 1.0, dot(direction, head)) * smoothstep(-0.035, 0.035, behindHead);
  float ellipseSlope = max(1.0, length(vec2(direction.x, direction.y / flattening)));
  float distanceToPath = abs(distanceFromCenter - orbitRadius(direction, radius, bend)) / ellipseSlope;
  float tailWidth = mix(0.006, 0.019, along);
  float tailCore = 1.0 - smoothstep(tailWidth, tailWidth + uPixel * 0.8, distanceToPath);
  float tailBloom = 0.40 * (1.0 - smoothstep(0.0, 0.108, distanceToPath));
  float tail = along * (0.88 * tailCore + tailBloom) * orbitVisibility(direction.y, sphereAlpha);

  vec2 headPoint = orbitRadius(head, radius, bend) * vec2(head.x, head.y * flattening);
  float distanceToHead = length(local - headPoint);
  float core = 1.0 - smoothstep(0.034, 0.052 + 0.22 * uPixel, distanceToHead);
  float bloom = 0.92 * (1.0 - smoothstep(0.0, 0.116, distanceToHead))
              + 0.30 * (1.0 - smoothstep(0.0, 0.220, distanceToHead))
              + 0.11 * (1.0 - smoothstep(0.0, 0.290, distanceToHead));

  // A nearby head paints a small reflection onto the glass limb.
  float headRadius = length(headPoint);
  float nearRim = 1.0 - smoothstep(0.02, 0.31, abs(headRadius - 1.0));
  float distanceToReflection = length(local - headPoint / max(0.001, headRadius));
  float rimLight = 0.44 * nearRim * (1.0 - smoothstep(0.013, 0.235, distanceToReflection)) * sphereAlpha;

  vec3 hotTint = mix(tint, vec3(1.0, 0.98, 0.93), 0.52);
  return tint * (tail + rimLight) + (tint * bloom + hotTint * core) * orbitVisibility(head.y, sphereAlpha);
}

void main() {
  vec2 point = vPosition * uViewExtent;
  float radius = length(point);
  float sphereAlpha = 1.0 - smoothstep(1.0 - 1.44 * uPixel, 1.0, radius);
  vec3 sphere = vec3(0.0);
  if (radius < 1.0) sphere = shadeSphere(point, radius);

  vec3 lights = orbitLight(point, sphereAlpha, uOrbitShapes[0], uOrbitPoints[0], uAccent)
              + orbitLight(point, sphereAlpha, uOrbitShapes[1], uOrbitPoints[1], vec3(0.776, 0.643, 0.961))
              + orbitLight(point, sphereAlpha, uOrbitShapes[2], uOrbitPoints[2], vec3(1.0, 0.596, 0.494));
  float alpha = clamp(max(sphereAlpha, max(lights.r, max(lights.g, lights.b))), 0.0, 1.0);
  vec3 color = (sphere * sphereAlpha + lights) / max(0.0001, alpha);
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), alpha);
}
`

function createSkyTexture() {
  const sky = document.createElement('canvas')
  sky.width = 2048
  sky.height = 1024
  const context = sky.getContext('2d')
  if (!context) return null

  let seed = 0x24fd916b
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  context.fillStyle = '#000'
  context.fillRect(0, 0, sky.width, sky.height)
  context.globalCompositeOperation = 'lighter'

  // Low-contrast clouds run behind the individual points of light.
  const clouds = [
    [0.56, 0.63, 96, 43, -0.62, '69, 105, 54', 0.26],
    [0.60, 0.57, 52, 28, -0.46, '104, 128, 72', 0.19],
    [0.71, 0.68, 80, 31, -0.59, '115, 127, 65', 0.29],
    [0.77, 0.59, 47, 33, -0.31, '143, 154, 106', 0.21],
    [0.82, 0.49, 99, 41, -0.55, '76, 106, 75', 0.19],
    [0.50, 0.26, 87, 31, 0.36, '97, 125, 71', 0.18],
    [0.23, 0.55, 85, 34, 0.29, '113, 143, 82', 0.24],
    [0.16, 0.45, 62, 28, 0.42, '80, 113, 80', 0.19],
    [0.96, 0.71, 53, 40, -0.70, '149, 136, 79', 0.25]
  ] as const

  for (const [x, y, width, height, angle, rgb, opacity] of clouds) {
    context.save()
    context.translate(x * sky.width, y * sky.height)
    context.rotate(angle)
    context.scale(width, height)
    const glow = context.createRadialGradient(0, 0, 0, 0, 0, 1)
    glow.addColorStop(0, 'rgba(' + rgb + ', ' + opacity + ')')
    glow.addColorStop(0.45, 'rgba(' + rgb + ', ' + opacity * 0.35 + ')')
    glow.addColorStop(1, 'rgba(' + rgb + ', 0)')
    context.fillStyle = glow
    context.fillRect(-1, -1, 2, 2)
    context.restore()
  }

  const populations = [
    { count: 1200, min: 0.56, spread: 0.75, opacity: 0.46, halo: 1.7 },
    { count: 260, min: 0.85, spread: 1.7, opacity: 0.77, halo: 2.3 },
    { count: 54, min: 1.5, spread: 2.6, opacity: 1.22, halo: 2.3 },
    { count: 49, min: 3.4, spread: 8.4, opacity: 0.25, halo: 1.35 }
  ]

  const warmWhite = '242, 240, 230'
  for (const population of populations) {
    for (let index = 0; index < population.count; index++) {
      const x = random() * sky.width
      const latitude = Math.asin(random() * 2 - 1)
      const y = (0.5 - latitude / Math.PI) * sky.height
      const stretch = Math.min(2.7, 1 / Math.cos(latitude))
      const radius = population.min + random() ** 2 * population.spread
      const size = radius * population.halo
      const opacity = Math.min(1, population.opacity * (0.38 + 0.62 * random()))
      const tint = random()
      let rgb = warmWhite
      if (tint < 0.14) rgb = '202, 228, 163'
      if (tint > 0.91) rgb = '249, 231, 184'

      const centers = [x]
      if (x < size * stretch) centers.push(x + sky.width)
      if (x > sky.width - size * stretch) centers.push(x - sky.width)

      for (const center of centers) {
        context.setTransform(stretch, 0, 0, 1, center, y)
        const light = context.createRadialGradient(0, 0, 0, 0, 0, size)
        light.addColorStop(0, 'rgba(' + rgb + ', ' + opacity + ')')
        light.addColorStop(0.28, 'rgba(' + rgb + ', ' + opacity * 0.73 + ')')
        light.addColorStop(0.64, 'rgba(' + rgb + ', ' + opacity * 0.12 + ')')
        light.addColorStop(1, 'rgba(' + rgb + ', 0)')
        context.fillStyle = light
        context.fillRect(-size, -size, size * 2, size * 2)
      }
    }
  }

  return sky
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  gl.deleteShader(shader)
  return null
}

function linkProgram(gl: WebGLRenderingContext) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource)
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource)
  const program = gl.createProgram()

  if (program && vertex && fragment) {
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
  }
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)

  if (program && gl.getProgramParameter(program, gl.LINK_STATUS)) return program
  gl.deleteProgram(program)
  return null
}

export function createHomeOrbRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  })
  if (!gl) return null

  const sky = createSkyTexture()
  if (!sky) return null

  const program = linkProgram(gl)
  const quad = gl.createBuffer()
  const texture = gl.createTexture()
  const dispose = () => {
    gl.useProgram(null)
    gl.deleteProgram(program)
    gl.deleteBuffer(quad)
    gl.deleteTexture(texture)
  }
  if (!program || !quad || !texture) {
    dispose()
    return null
  }

  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, quad)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 1, -1,
    -1, 1, 1, 1,
  ]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'aPosition')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sky)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.uniform1i(gl.getUniformLocation(program, 'uSky'), 0)
  gl.uniform3f(gl.getUniformLocation(program, 'uAccent'), 187 / 255, 1, 89 / 255)
  gl.uniform1f(gl.getUniformLocation(program, 'uViewExtent'), viewExtent)

  if (gl.getError() !== gl.NO_ERROR) {
    dispose()
    return null
  }

  const timeUniform = gl.getUniformLocation(program, 'uTime')
  const pixelUniform = gl.getUniformLocation(program, 'uPixel')
  const rotationUniform = gl.getUniformLocation(program, 'uRotation')
  const orbitShapesUniform = gl.getUniformLocation(program, 'uOrbitShapes[0]')
  const orbitPointsUniform = gl.getUniformLocation(program, 'uOrbitPoints[0]')
  const rotation = new Float32Array(9)
  const orbitMotion = createOrbitMotion()

  return {
    resize(size: number) {
      if (canvas.width !== size) canvas.width = size
      if (canvas.height !== size) canvas.height = size
      gl.viewport(0, 0, size, size)
      gl.uniform1f(pixelUniform, 2 * viewExtent / size)
    },
    draw(time: number) {
      const yaw = 0.78 + time * 0.105
      const pitch = -0.16 + 0.095 * Math.sin(time * 0.23)
      const sinYaw = Math.sin(yaw)
      const cosYaw = Math.cos(yaw)
      const sinPitch = Math.sin(pitch)
      const cosPitch = Math.cos(pitch)

      // The columns of the combined yaw and pitch rotation matrix.
      rotation[0] = cosYaw
      rotation[1] = 0
      rotation[2] = -sinYaw
      rotation[3] = sinYaw * sinPitch
      rotation[4] = cosPitch
      rotation[5] = cosYaw * sinPitch
      rotation[6] = sinYaw * cosPitch
      rotation[7] = -sinPitch
      rotation[8] = cosYaw * cosPitch

      orbitMotion.update(time - homeOrbInitialTime)

      gl.uniform1f(timeUniform, time)
      gl.uniformMatrix3fv(rotationUniform, false, rotation)
      gl.uniform4fv(orbitShapesUniform, orbitMotion.shapes)
      gl.uniform4fv(orbitPointsUniform, orbitMotion.points)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
    dispose,
  }
}
