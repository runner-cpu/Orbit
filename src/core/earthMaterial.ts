import * as THREE from 'three';
import { resourceUrl } from './resources';

// 地表与海岸线共用经度零点。SphereGeometry 的 u=0.5、v=0.5 在 +X。
// 这里用原始 sRGB 样本做显示配色，不对地图做两次色彩转换。
export function earthMaterial() {
  const uniforms = {
    surface: { value: null as THREE.Texture | null },
    cloud: { value: null as THREE.Texture | null },
    night: { value: null as THREE.Texture | null },
    relief: { value: true },
    clouds: { value: true },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec2 mapUv;
      varying vec3 n, eye;
      void main() {
        mapUv = uv;
        n = normal;
        eye = cameraPosition - position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D surface, cloud, night;
      uniform bool relief, clouds;
      varying vec2 mapUv;
      varying vec3 n, eye;
      void main() {
        vec3 N = normalize(n), V = normalize(eye);
        // 固定展示光位，用于显出地貌与晨昏过渡，非历元日照模拟。
        vec3 light = normalize(vec3(.84, .54, -.20));
        float incidence = dot(N, light);
        float day = smoothstep(-.27, .48, incidence);
        float edge = 1. - max(0., dot(N,V));
        vec3 color = vec3(.018,.047,.075) + day * vec3(.012,.034,.068);
        if (relief) {
          vec3 albedo = texture2D(surface, mapUv).rgb;
          float land = smoothstep(-.06,.04,albedo.r - albedo.b);
          float intensity = dot(albedo,vec3(.28,.56,.16));
          vec3 sea = vec3(.018,.09,.165) + vec3(.09,.32,.52)*albedo.b;
          vec3 terrain = vec3(.047,.094,.118) + vec3(.56,.68,.7)*intensity + albedo*.14;
          vec3 ground = mix(sea,terrain,land);
          float sun = max(incidence,0.);
          float glint = pow(max(dot(N,normalize(V+light)), 0.), 38.);
          ground += vec3(.17,.21,.23) * glint * (1.-land);
          float overcast = clouds ? texture2D(cloud,mapUv).r : 0.;
          float shadow = clouds ? texture2D(cloud,mapUv-vec2(.001,-.001)).r : 0.;
          ground *= 1. - shadow * .35;
          ground = mix(ground, vec3(.76,.86,.93), pow(overcast,1.6) * .85);
          float city = texture2D(night,mapUv).r;
          vec3 dark = vec3(.014,.028,.064) + ground * vec3(.10,.17,.24)
            + vec3(1.12,.72,.34) * smoothstep(.115,.8,city) * (1.-.58*overcast);
          color = mix(dark, ground * (.56+.54*sun), day);
        }
        float horizon = pow(edge, 3.2);
        color = mix(color,vec3(.16,.53,.87),horizon*(.26+.62*day));
        color += vec3(.28,.49,.66) * pow(edge, 12.) * (.42 + .58*day);
        gl_FragColor = vec4(color,1.);
      }`,
  });
  // 分层到达。某张地图不可用时保留已有底图，黑色空采样器不会遮住点云。
  const loader = new THREE.TextureLoader();
  for (const key of ['surface', 'night', 'cloud'] as const) {
    loader.load(resourceUrl(`earth/${key}.webp`), (t) => {
      t.wrapS = THREE.RepeatWrapping;
      t.anisotropy = 4;
      uniforms[key].value = t;
    }, undefined, () => {
      if (key === 'surface') uniforms.relief.value = false;
      document.dispatchEvent(new CustomEvent('orbit:map-error', { detail: key }));
    });
  }
  return material;
}

export function atmosphere() {
  // 按相机射线到地心的最近距离作衰减，缩放时亮边保持贴合地表。
  return new THREE.Mesh(new THREE.SphereGeometry(1.105, 128, 80), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 pos;
      void main() {
        pos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 pos;
      void main() {
        vec3 dir = normalize(pos - cameraPosition);
        vec3 tangent = cameraPosition - dir * dot(cameraPosition,dir);
        float h = max(length(tangent)-1.,0.);
        float k = smoothstep(-.6,.8,dot(tangent,normalize(vec3(.84,.54,-.20))));
        float a = (.36 + .64*k) * (.29*exp(-h*34.)+.68*exp(-h*210.));
        gl_FragColor = vec4(mix(vec3(.07,.34,.68),vec3(.34,.76,1.),exp(-h*72.)),a);
      }`,
  }));
}
