import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Shape = 'iss' | 'tiangong' | 'hubble' | 'satellite' | 'fragment' | 'stage';
const labels: Record<Shape, string> = {
  iss: '国际空间站结构示意', tiangong: '天宫空间站结构示意', hubble: '哈勃结构示意',
  satellite: '通用卫星示意', fragment: '碎片形态示意', stage: '火箭末级示意',
};

// 导航使用稳定、可读的片段，部件文案改名时不用改已发出的链接。
const partKeys: Record<string,string> = {
  '': 'model', '天和核心舱': 'core', '实验舱': 'labs', '对接口': 'port', '机械臂': 'arm',
  '太阳翼': 'arrays', '通信天线': 'antenna', '加压舱段': 'modules', '桁架': 'truss',
  '散热板': 'radiator', '镜筒': 'tube', '光学系统': 'optics', '遮光盖': 'door',
  '观测仪器': 'instrument', '星体': 'bus', '箭体': 'body', '尾段': 'aft', '碎片': 'fragment',
};
const descriptions: Record<string,string> = {
  '天和核心舱': '天和位于 T 字形的中轴，提供生活空间，承担整站的管理与控制。',
  '实验舱': '问天和梦天在核心舱两侧，为不同的空间科学实验提供场地和设备。',
  '对接口': '对接口连接飞船与空间站。外圈用于对准和连接，中央通道供人员和物资通过。',
  '机械臂': '舱外机械臂辅助航天员出舱工作，转运设备和实验载荷。',
  '太阳翼': '太阳电池板将日照转化为电能。图中省略了部分附加太阳翼。',
  '通信天线': '天线用于传送遥测、指令和观测数据。',
  '加压舱段': '加压舱段为航天员生活与工作提供适宜的舱内环境。',
  '桁架': '横向桁架连接太阳翼和散热板，也承载电缆、管路等设备。',
  '散热板': '散热板向太空辐射热量，帮助控制舱内和设备温度。',
  '镜筒': '镜筒内部的反射镜将来自远方天体的光引向科学仪器。',
  '光学系统': '主镜把光反射到次镜，次镜把光送回主镜中央的开孔，通往后方的科学仪器。光路仅作原理示意。',
  '遮光盖': '前端的舱盖在发射时保护光学系统，观测时打开。',
  '观测仪器': '这里用一组带遮光筒的光学载荷示意对地观测。具体卫星搭载的仪器各有不同。',
  '星体': '星体容纳供电、姿态控制和数据处理等系统。外形仅作示例。',
  '箭体': '此处使用通用末级外形，轨道编目无法确定它的实际外观。',
  '尾段': '箭体尾部的外形仅用于识别不同的结构区域。',
  '碎片': '折板只表示不规则的碎片形态。轨道数据不能还原这块碎片的尺寸和形状。',
};

// 放大结构示意与主画面的公里尺度分开。按材质合批，不为每条支撑杆发一次绘制调用。
function build(shape: Shape) {
  const model = new THREE.Group();
  const buckets = new Map<string, THREE.BufferGeometry[]>();
  const body = { tiangong: '天和核心舱', iss: '加压舱段', hubble: '镜筒', stage: '箭体', satellite: '星体', fragment: '碎片' }[shape];
  let part = body;
  const silver = 0xcdd7dc, white = 0xf5f6f2, steel = 0x677e98, black = 0x141e2e;
  const copper = 0xc9873d, gold = 0xf3b658, blue = 0x17458d, navy = 0x102958;
  const sides = [-1, 1];
  function add(g: THREE.BufferGeometry, c: number, x: number, y: number, z: number) {
    const key = `${part}:${c}`;
    const items = buckets.get(key) ?? [];
    items.push(g.translate(x,y,z));
    buckets.set(key, items);
  }
  function box(x:number, y:number, z:number, w:number, h:number, d:number, color:number, tilt=0) {
    add(new THREE.BoxGeometry(w,h,d).rotateZ(tilt), color, x,y,z);
  }
  function drum(x:number, y:number, z:number, r:number, length:number, color:number, axis='y', end=r) {
    const g = new THREE.CylinderGeometry(end,r,length,32);
    if (axis === 'x') g.rotateZ(-Math.PI/2);
    if (axis === 'z') g.rotateX(Math.PI/2);
    add(g,color,x,y,z);
  }
  function strut(a: THREE.Vector3, b: THREE.Vector3, r: number, color: number) {
    const axis = b.clone().sub(a);
    const tube = new THREE.CylinderGeometry(r,r,axis.length(),16);
    tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()));
    add(tube,color,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
  }
  function module(x:number, y:number, z:number, r:number, l:number, axis='y') {
    drum(x,y,z,r,l,white,axis);
    for (const t of [-.48,-.32,.12,.34,.48]) {
      const dark = Math.abs(t) > .4;
      drum(x+(axis==='x'?l*t:0),y+(axis==='y'?l*t:0),z,r*1.038,dark?.07:.029,dark?steel:silver,axis);
    }
    // 舱外设备盒、纵向管线和舷窗，均附着在圆柱体的局部坐标上。
    const horizontal = axis === 'x';
    for (const side of sides) {
      const u = side * r * .64, v = r * .79;
      drum(x+(horizontal?0:u), y+(horizontal?u:0), z+v, r*.047, l*.84, steel,axis);
      const a = side*l*.234;
      box(x+(horizontal?a:0),y+(horizontal?0:a),z+r,r*.46,r*.41,.056,silver);
      box(x+(horizontal?a:0),y+(horizontal?0:a),z+r+.035,r*.32,r*.25,.02,side>0?steel:gold);
      const offset = side*(l/2+.05);
      drum(x+(axis==='x'?offset:0),y+(axis==='y'?offset:0),z,r*.73,.14,steel,axis);
    }
  }
  // 金属边框、独立电池串、背面布线和跨板铰链。
  function array(x:number,y:number,z:number,w:number,h:number,bronze=false) {
    const previous = part;
    part = '太阳翼';
    const frame = bronze ? copper : silver;
    box(x,y,z,w,h,.044,frame);
    const cols = Math.max(2, Math.round(w*3)), rows = Math.max(3, Math.round(h*3.1));
    for (let i=0; i<cols; i++) for (let j=0; j<rows; j++) {
      const color = bronze ? (j%2 ? 0x6f3822 : 0x8e4924) : ((i+j)%3 ? blue : navy);
      box(x+w*((i+.5)/cols-.5),y+h*((j+.5)/rows-.5),z,w/cols-.02,h/rows-.018,.062,color);
    }
    box(x,y,z-.05,w,.043,.04,frame);
    box(x,y,z,w*.025,h,.088,frame);
    // 单元间有两条细汇流带。只沿整列布置，避免为每片电池重复建模。
    for (let i=0; i<cols; i++) for (const d of sides) {
      box(x+w*((i+.5+d*.17)/cols-.5),y,z+.032,.004,h-.014,.003,bronze?0xc48a56:0x4a78b3);
    }
    for (const d of sides) {
      box(x+d*(w/2-.009),y,z,.018,h,.081,frame);
      box(x,y+d*(h/2-.009),z,w,.018,.081,frame);
      box(x+w*.31*d,y,z-.047,.021,h-.02,.032,steel);
      box(x+w*.27*d,y,z-.069,.096,.114,.045,black);
    }
    part = previous;
  }
  function port(x: number, y: number, z: number, r: number) {
    const previous = part;
    part = '对接口';
    drum(x,y,z,r,r*.36,steel,'z');
    drum(x,y,z+r*.19,r*.87,.025,silver,'z');
    drum(x,y,z+r*.23,r*.62,.025,black,'z');
    for (let i=0; i<12; i++) {
      const angle = Math.PI*i/6;
      drum(x+r*.76*Math.cos(angle),y+r*.76*Math.sin(angle),z+r*.27,r*.056,.034,i%3?white:gold,'z');
    }
    for (const angle of [0, 2*Math.PI/3, 4*Math.PI/3]) {
      const tab = new THREE.BoxGeometry(r*.12,r*.29,r*.18).rotateZ(angle);
      add(tab,silver,x+r*.58*Math.cos(angle),y+r*.58*Math.sin(angle),z+r*.32);
    }
    add(new THREE.TorusGeometry(r*.46,r*.032,8,48),steel,x,y,z+r*.27);
    drum(x,y,z+r*.26,r*.42,r*.042,steel,'z');
    drum(x,y,z+r*.29,r*.35,r*.03,navy,'z');
    part = previous;
  }
  function antenna(x:number,y:number,z:number,r:number) {
    const previous = part;
    part = '通信天线';
    drum(x,y,z,.034,r*1.9,steel,'z');
    add(new THREE.SphereGeometry(r,28,10,0,Math.PI*2,0,1.22).scale(1,.42,1).rotateX(-Math.PI/2),white,x,y,z+r*1.21);
    drum(x,y,z+r*1.3,.019,r*.95,black,'z');
    drum(x,y,z+r*1.8,r*.11,.08,gold,'z');
    add(new THREE.TorusGeometry(r*.94,r*.025,6,40),silver,x,y,z+r*1.066);
    for (let j=0;j<3;j++) {
      const a = j*Math.PI*2/3;
      strut(new THREE.Vector3(x+r*.81*Math.cos(a),y+r*.81*Math.sin(a),z+r*.97),
        new THREE.Vector3(x,y,z+r*1.75),r*.019,steel);
    }
    part = previous;
  }
  if (shape === 'iss') {
    for (const s of sides) {
      part = '桁架';
      for (const side of sides) {
        box(0,.16*side,.135*s,9.65,.048,.05,silver);
        for (let i=0; i<22; i++) {
          const x = side*(.11+i*.216);
          box(x,0,.135*s,.035,.39,.039,white,(i%2?.54:-.54)*side);
          if (i%2) box(x,.16*s,0,.046,.04,.28,steel);
        }
      }
      drum(0,.09*s,0,.021,9.56,copper,'x');
      for (const x of [1.43,2.15,3.78]) {
        box(x*s,-.17,.093,.36,.197,.21,steel);
        box(x*s,-.17,.204,.29,.13,.02,silver);
        for (let i=-1;i<2;i++) box((x+i*.072)*s,-.17,.22,.032,.091,.013,black);
      }
      for (const a of [3.01,4.48]) {
        drum(s*a,0,0,.18,.92,steel,'x');
        for (const dir of sides) {
          box(s*a,dir*1.92,0,.05,3.8,.12,gold);
          for (const j of sides) array(s*a+j*.33,dir*2.08,0,.57,3.29,true);
        }
      }
      part = '散热板';
      for (let i=0;i<3;i++) {
        const x=s*(1.18+i*.43);
        box(x,1.17,-.12,.392,2.28,.06,white);
        for(let j=0;j<7;j++) box(x,.25+j*.30,-.12,.391,.018,.081,steel);
      }
      part = body;
      module(s*.79,-1.2,.24,.22,1.06,'x');
      array(s*1.12,2.44,.24,1.83,.48);
      antenna(s*.98,-.15,.12,.25);
    }
    for(const y of [-2.18,-.98,.25,1.48,2.62]) module(0,y,.28,.26,1.06);
    drum(0,-2.95,.28,.12,.4,white,'y',.27);
    drum(0,-1.24,.67,.18,.41,steel,'z');
    port(0,-1.24,.89,.19);
  } else if (shape === 'tiangong') {
    add(new THREE.SphereGeometry(.43,24,18),white,0,.75,0);
    module(0,-.38,0,.34,1.65);
    module(0,-2.05,0,.46,1.44);
    drum(0,-2.96,0,.4,.32,steel);
    drum(0,.75,.4,.25,.19,steel,'z');
    port(0,.75,.52,.25);
    drum(0,1.26,0,.25,.31,silver);
    drum(0,1.45,0,.22,.08,steel);
    drum(0,-1.2,0,.47,.32,silver,'y',.34);
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6;
      drum(.38*Math.cos(a),-2.88,.38*Math.sin(a),.054,.27,i%2 ? copper:steel);
      box(.34*Math.sin(a),-2.44,.34*Math.cos(a),.07,.19,.07,silver);
    }
    for (const s of sides) {
      part = '实验舱';
      module(1.87*s,.75,0,.43,2.7,'x');
      for(const side of sides) {
        box(1.87*s,.75+.397*side,-.18,1.69,.074,.46,silver);
        box(1.87*s,.75+.439*side,-.18,1.54,.027,.37,white);
        for(let i=0;i<5;i++) box((1.16+i*.34)*s,.75+.46*side,-.18,.021,.025,.39,steel);
      }
      drum(3.2*s,.75,0,.41,.21,silver,'x');
      drum(3.7*s,.75,0,.29,1.03,steel,'x');
      box(4*s,.75,0,.088,7.59,.12,gold);
      for (const d of sides) array(4*s,.75+2.22*d,0,1.23,3.6);
      antenna(.79*s,.75,.43,.22);
      part = body;
      box(.42*s,-1.97,.22,.13,1.17,.07,steel);
      box(.5*s,-1.97,.22,.062,.56,.19,gold);
      drum(.31*s,-.37,.23,.033,1.29,copper);
      drum(.27*s,-2.62,.35,.098,.18,steel,'z');
    }
    part = '机械臂';
    const joints = [[-.38,-1.62,.47],[-1.35,-.87,.7],[-2.3,.24,.57],[-2.66,.54,.56]];
    for (let i=0;i<joints.length;i++) {
      const [x,y,z] = joints[i];
      drum(x,y,z,.125,.17,steel,'z');
      for (const side of sides) {
        drum(x,y,z+.085*side,.11,.036,silver,'z');
        drum(x,y,z+.112*side,.082,.023,black,'z');
        drum(x,y,z+.128*side,.057,.021,gold,'z');
      }
      if (i===0 || i===joints.length-1) {
        drum(x,y,z-.18,.094,.22,steel,'z');
        drum(x,y,z-.25,.143,.043,white,'z');
        drum(x,y,z-.28,.114,.03,copper,'z');
      }
      if (i===0) continue;
      const start = new THREE.Vector3(...joints[i-1]), end = new THREE.Vector3(x,y,z);
      const point = (t:number) => start.clone().lerp(end,t);
      strut(start,end,.066,white);
      const offset = new THREE.Vector3(.041,.041,.043);
      strut(start.clone().add(offset),end.clone().add(offset),.012,copper);
      for (const t of [.14,.81]) {
        strut(point(t),point(t+.055),.084,steel);
        strut(point(t+.012),point(t+.029),.086,silver);
      }
    }
  } else if (shape === 'hubble') {
    module(0,-1.16,0,.94,2.21);
    drum(0,.12,0,.95,.37,silver,'y',.77);
    // 镜筒使用中空套筒。挡光环、筒壁和反射镜属于不同部件，便于观察光路。
    function sleeve(y: number, r: number, h: number, color: number) {
      add(new THREE.CylinderGeometry(r,r,h,64,1,true),color,0,y,0);
    }
    function ring(y: number, inner: number, outer: number, color: number) {
      add(new THREE.RingGeometry(inner,outer,64).rotateX(-Math.PI/2),color,0,y,0);
    }
    sleeve(1.34,.77,2.2,silver);
    sleeve(1.36,.738,2.18,black);
    for (const y of [.38,1.37,2.38]) sleeve(y,.787,.05,white);
    for (const y of [.68,1.04,1.4,1.8,2.24]) ring(y,.682,.75,steel);
    ring(2.445,.701,.779,white);
    add(new THREE.TorusGeometry(.74,.024,8,72).rotateX(Math.PI/2),steel,0,2.45,0);
    part = '光学系统';
    // 主镜为带中央开孔的凹面，次镜为凸面。剖面和折线路径共用同一组接触点。
    const primary = (r:number) => .39 + .14*r*r;
    const secondary = (r:number) => 2.05 + .63*r*r;
    function mirror(inner:number, outer:number, profile:(r:number)=>number, backing:number) {
      const pts = Array.from({length:25}, (_,i) => {
        const r = inner + (outer-inner)*i/24;
        return new THREE.Vector2(r,profile(r));
      });
      add(new THREE.LatheGeometry(pts,72),0xa6cee6,0,0,0);
      const edge = profile(outer);
      sleeve(edge+backing/2,outer,Math.abs(backing),silver);
      ring(edge+backing,inner,outer,steel);
      if (inner) sleeve((edge+backing+profile(inner))/2,inner,Math.abs(profile(inner)-edge-backing),gold);
    }
    mirror(.145,.67,primary,-.12);
    mirror(0,.188,secondary,.068);
    drum(0,2.19,0,.19,.106,steel);
    drum(0,2.26,0,.137,.044,black);
    drum(0,2.292,0,.085,.024,gold);
    for (const d of sides) for (const k of sides) {
      strut(new THREE.Vector3(.116*d,2.17,.116*k),new THREE.Vector3(.526*d,2.18,.526*k),.015,steel);
    }
    // 两组带箭头的入射光和反射光。只在光路示意中绘制，不参与整体取景和点选。
    part = '光路';
    function beam(a:THREE.Vector3, b:THREE.Vector3, color:number, arrowAt:number) {
      strut(a,b,.0075,color);
      const v = a.clone().lerp(b,arrowAt);
      const cone = new THREE.ConeGeometry(.031,.097,12);
      cone.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize()));
      add(cone,color,v.x,v.y,v.z);
    }
    for (const d of sides) for (const radius of [.39,.565]) {
      const entry = new THREE.Vector3(d*radius,2.85,0);
      const atPrimary = new THREE.Vector3(d*radius,primary(radius),0);
      const r = radius*.24;
      const atSecondary = new THREE.Vector3(d*r,secondary(r),0);
      beam(entry,atPrimary,0x67dcff,.34);
      beam(atPrimary,atSecondary,0xffb34b,.46);
      beam(atSecondary,new THREE.Vector3(0,-.45,0),0xffda88,.73);
    }
    part = '遮光盖';
    box(0,2.48,-.75,.5,.22,.26,steel);
    const lidAngle=1.32;
    const lid = (g: THREE.BufferGeometry, color: number, u: number, v: number, depth: number) => {
      const offset = new THREE.Vector3(u,depth,v).applyAxisAngle(new THREE.Vector3(1,0,0),lidAngle);
      add(g.rotateX(lidAngle),color,offset.x,3.16+offset.y,-.9+offset.z);
    };
    lid(new THREE.CylinderGeometry(.77,.77,.06,64),white,0,0,0);
    lid(new THREE.CylinderGeometry(.7,.7,.02,64),steel,0,0,.034);
    for(const r of [.69,.737]) lid(new THREE.TorusGeometry(r,.014,8,64).rotateX(Math.PI/2),silver,0,0,.047);
    for (let k=0;k<12;k++) {
      const a=k*Math.PI/6;
      lid(new THREE.CylinderGeometry(.014,.014,.021,8),gold,.717*Math.cos(a),.717*Math.sin(a),.048);
    }
    for (const d of sides) drum(.211*d,2.486,-.76,.093,.166,gold,'x');
    part = body;
    for (let i=0;i<12;i++) {
      const a = i*Math.PI/6;
      const rib = new THREE.BoxGeometry(.43,1.42,.06).rotateY(a);
      add(rib,i%3 ? silver : steel,Math.sin(a)*.935,-1.21,Math.cos(a)*.935);
      drum(Math.sin(a)*.768,1.36,Math.cos(a)*.768,.013,1.95,white);
    }
    drum(0,-.39,0,.088,3.8,steel,'x');
    for (const s of sides) {
      array(s*2.67,-.39,0,2.44,1.27);
      drum(.56*s,-1.3,.98,.062,.87,silver,'z');
      antenna(.56*s,-1.3,1.42,.37);
      box(s*.7,-1.94,.62,.24,.43,.18,gold);
    }
  } else if (shape === 'fragment') {
    // 多层折板的代表造型，不根据轨道根数推测单件碎片的几何形状。
    for(let i=0;i<6;i++) {
      const geom = new THREE.BoxGeometry(1.22,.08+i*.013,.58,8,1,3);
      const pos = geom.attributes.position;
      for(let j=0;j<pos.count;j++) {
        const x=pos.getX(j), z=pos.getZ(j);
        pos.setY(j,pos.getY(j)+Math.sin(x*5+i*.44)*.17+z*x*.74);
        pos.setX(j,x+.17*Math.sin(8*z+i));
      }
      geom.computeVertexNormals();
      add(geom.rotateY(i*.47).rotateZ(i*.39),[copper,steel,silver][i%3],i*.08,.03*i,0);
    }
  } else if (shape === 'stage') {
    module(0,0,0,.65,2.8);
    part = '尾段';
    drum(0,-1.57,0,.55,.29,black);
    drum(0,-2,0,.51,.62,steel,'y',.18);
    drum(0,-2.32,0,.47,.028,black);
    for (const s of sides) box(s*.65,0,.05,.06,2.64,.12,copper);
  } else {
    // 通用卫星。设备板与隔热层留缝，前后两面均能观察到结构。
    box(0,0,0,1.38,1.48,1.26,copper);
    for (const d of sides) {
      box(0,.74*d,0,1.48,.12,1.32,silver);
      box(0,.81*d,0,1.27,.035,1.12,steel);
      for (const face of sides) {
        box(d*.676,0,face*.63,.069,1.49,.082,steel);
        box(d*.675,0,face*.68,.046,1.36,.026,silver);
        for (let j=-2; j<=2; j++) drum(d*.675,.29*j,face*.699,.014,.015,black,'z');
        for (let j=-1; j<=1; j++) {
          box(j*.424,.335*d,face*.645,.41,.632,.032,gold);
          box(j*.424,.335*d,face*.667,.385,.595,.018,j===d ? gold : 0xe9a74f);
        }
        box(d*.722,face*.453,0,.076,.344,1.04,silver);
        for (let j=-4; j<=4; j++) box(d*.766,face*.453,.103*j,.029,.258,.042,steel);
        box(d*.74,0,face*.435,.098,.34,.211,steel);
        drum(d*.81,0,face*.435,.069,.075,black,'x');
        drum(d*.86,0,face*.435,.037,.047,gold,'x');
      }
      box(.41*d,-.36,-.714,.36,.48,.083,steel);
      for (let j=0; j<3; j++) drum(.41*d,-.23-j*.13,-.77,.044,.046,silver,'z');
      drum(.41*d,-.83,0,.155,.089,steel);
      drum(.41*d,-.89,0,.132,.053,black);
      part = '太阳翼';
      drum(d*1,0,0,.068,.79,silver,'x');
      drum(d*.81,0,0,.178,.205,steel,'x');
      for (const t of [.87,.97,1.14]) drum(d*t,0,0,.123,.059,gold,'x');
      for (let i=0;i<3;i++) {
        array(d*(1.69+i*.98),0,0,.96,1.47);
        for (const t of sides) drum(d*(1.2+i*.98),t*.49,0,.037,.156,steel);
      }
      part = body;
    }
    part = '观测仪器';
    drum(0,.93,0,.438,.21,steel);
    drum(0,1.157,0,.379,.247,black);
    for (const y of [1.05,1.13,1.21,1.279]) drum(0,y,0,.393,.025,silver);
    drum(0,1.296,0,.341,.014,black);
    drum(0,1.309,0,.237,.019,blue);
    add(new THREE.TorusGeometry(.247,.013,8,36).rotateX(Math.PI/2),gold,0,1.32,0);
    for (const d of sides) {
      drum(.5*d,.913,.39,.093,.195,steel);
      drum(.5*d,1.032,.39,.078,.047,black);
    }
    antenna(-.08,.065,.691,.48);
  }
  for (const [key, geometries] of buckets) {
    const [partName, hex] = key.split(':');
    const color = Number(hex);
    const geo = mergeGeometries(geometries);
    const material = new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide,
      metalness: color === white ? .12 : .37, roughness: color === blue ? .29 : .48 });
    if (partName === '光路') {
      material.emissive.set(color);
      material.toneMapped = false;
    }
    const mesh = new THREE.Mesh(geo,material);
    if (partName === '光路') mesh.raycast = () => {};
    mesh.name = partName;
    model.add(mesh);
    geometries.forEach(g=>g.dispose());
  }
  const bounds = new THREE.Box3().setFromObject(model);
  model.position.copy(bounds.getCenter(new THREE.Vector3())).negate();
  const pivot = new THREE.Group();
  pivot.add(model);
  const size = bounds.getSize(new THREE.Vector3());
  pivot.scale.setScalar(2/Math.max(size.x*.64,size.y,size.z));
  return pivot;
}

/** 只在初次选择时创建预览上下文。没有常驻动画循环，交互与尺寸变化时才重绘。 */
export function createMiniature(canvas: HTMLCanvasElement, onView: (view:string) => void) {
  const renderer = new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-2,2,1.3,-1.3,.01,50);
  camera.position.z = 10;
  const light = new THREE.DirectionalLight(0xfff1df,2.55);
  light.position.set(-3,6,4);
  const rim = new THREE.DirectionalLight(0x8bcfff,3);
  rim.position.set(3,1,-4);
  scene.add(light,rim,new THREE.HemisphereLight(0xe6f3ff,0x738dbd,1.2));
  const parts = document.getElementById('model-parts')!;
  const hint = document.getElementById('model-hint')!;
  const isolate = document.getElementById('model-isolate')!;
  const tags = document.getElementById('model-labels')!;
  const mirrorLabels = Array.from(tags.querySelectorAll('span'));
  const mirrorCenters = [new THREE.Vector3(), new THREE.Vector3()];
  const ray = new THREE.Raycaster();
  let object: THREE.Group | undefined;
  const magnification = document.getElementById('model-magnification')!;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const focus = new THREE.Vector3(), center = new THREE.Vector3();
  const startFocus = new THREE.Vector3(), worldFocus = new THREE.Vector3();
  let startTime = 0, startZoom = 1, frame = 0;
  let highlighted = '';
  let isolated = false;
  let exterior: THREE.Euler | undefined;
  let horizontal = false;
  function publishView() {
    const suffix = highlighted === '光学系统' ? (isolated ? '' : '/context') : (isolated ? '/solo' : '');
    onView(partKeys[highlighted]+suffix);
  }
  function restore(view:string) {
    const [key,mode] = view.split('/');
    const button = Array.from(parts.querySelectorAll('button')).find(b => partKeys[b.dataset.part!] === key);
    const name = button?.dataset.part ?? '';
    const solo = name === '光学系统' ? mode !== 'context' : !!name && mode === 'solo' && parts.childElementCount>2;
    highlight(name, false, solo);
    return !!button;
  }
  let extentX = 1, extentY = 1, detailX = 1, detailY = 1;
  let manualZoom = 1;
  function highlight(name: string, animate = true, solo = name === '光学系统') {
    if (!object) return;
    const optical = name === '光学系统';
    isolated = solo;
    isolate.hidden = !name || parts.childElementCount <= 2;
    isolate.textContent = optical ? '光路示意' : '只看部件';
    isolate.setAttribute('aria-pressed',String(isolated));
    tags.hidden = !(optical && isolated);
    if (optical && isolated) {
      // 侧看两次反射。退出光路后恢复先前观察筒身的角度。
      exterior ??= object.rotation.clone();
      horizontal = canvas.clientWidth > canvas.clientHeight*1.35;
      object.rotation.set(.19,horizontal ? .18 : -.16,horizontal ? Math.PI/2 : 0,'YXZ');
    } else if (exterior) {
      object.rotation.copy(exterior);
      exterior = undefined;
    }
    const bounds = new THREE.Box3();
    object.updateMatrixWorld(true);
    highlighted = name;
    object.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      if (part.name === '光路') {
        part.visible = optical && isolated;
        if (part.visible) bounds.expandByObject(part,true);
        return;
      }
      const selected = part.name === name;
      part.visible = !isolated || selected;
      if (selected || !name) bounds.expandByObject(part, true);
      part.material.emissive.set(selected ? 0x074151 : 0);
      part.material.color.copy(part.material.userData.base).multiplyScalar(!name || selected ? 1 : .12);
    });
    // 只在切换部件时遍历顶点。把取景中心转回模型坐标，转动时相机跟随该部件。
    if (name) {
      object.worldToLocal(bounds.getCenter(focus));
      detailX = (bounds.max.x - bounds.min.x) / 2;
      detailY = (bounds.max.y - bounds.min.y) / 2;
    } else {
      focus.set(0,0,0);
      extentX = Math.max(-bounds.min.x, bounds.max.x);
      extentY = Math.max(-bounds.min.y, bounds.max.y);
    }
    manualZoom = 1;
    startFocus.copy(center);
    startZoom = camera.zoom;
    startTime = animate && !motion.matches ? performance.now() : 0;
    for (const b of parts.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.part === name));
    publishView();
    hint.textContent = descriptions[name] ?? '点选部件可聚焦并查看用途。拖动旋转，滚轮或双指缩放，双击复位。';
    draw();
  }
  isolate.onclick = () => {
    if (!object || !highlighted) return;
    if (highlighted === '光学系统') {
      highlight(highlighted, true, !isolated);
      return;
    }
    // 一般部件单独查看时保留当前的手动缩放与旋转，不再移动镜头。
    isolated = !isolated;
    publishView();
    isolate.setAttribute('aria-pressed',String(isolated));
    object.traverse(m => {
      if (m instanceof THREE.Mesh && m.name !== '光路') m.visible = !isolated || m.name === highlighted;
    });
    draw();
  };
  function controls() {
    const names = new Set(['']);
    object?.traverse(m => {
      if (!(m instanceof THREE.Mesh) || m.name === '光路') return;
      m.material.userData.base = m.material.color.clone();
      names.add(m.name);
    });
    parts.replaceChildren();
    for (const name of names) {
      const b = document.createElement('button');
      b.dataset.part = name;
      b.textContent = name || '整体';
      b.title = name ? `聚焦${name}` : '查看整体结构';
      b.onclick = () => highlight(name);
      parts.append(b);
    }
  }
  // 标签锚点随镜面中心投影。沿光轴观察时两个镜面重叠，收起标签。
  function labelMirrors(pixelsPerUnit: number) {
    if (!object || tags.hidden) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const [primary,secondary] = mirrorCenters;
    primary.set(0,.39,0);
    secondary.set(0,2.05,0);
    for (const v of mirrorCenters) {
      object.children[0].localToWorld(v).project(camera);
      v.set((1+v.x)*w/2,(1-v.y)*h/2,0);
    }
    const dx = secondary.x-primary.x, dy = secondary.y-primary.y;
    const length = Math.hypot(dx,dy);
    mirrorLabels.forEach((label,i) => {
      const offset = (.70*pixelsPerUnit+23) / Math.max(1,length);
      const x = mirrorCenters[i].x - dy*offset, y = mirrorCenters[i].y + dx*offset;
      label.hidden = length < 60 || x < 25 || x > w-25 || y < 15 || y > h-15;
      label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    });
  }
  let current: Shape | undefined;
  // 保持取景比例，连续旋转时不反复适配包围盒。小部件最多自动放大 12 倍。
  function draw() {
    cancelAnimationFrame(frame);
    if (!object || !canvas.clientWidth || !canvas.clientHeight) return;
    const aspect = canvas.clientWidth / canvas.clientHeight;
    const vertical = 1.17 * Math.max(extentY, extentX / aspect);
    const half = vertical * aspect;
    const gap = tags.hidden ? 1.32 : Math.max(1.36, 1 + 135 / canvas.clientHeight);
    const fit = highlighted ? THREE.MathUtils.clamp(vertical / (gap * Math.max(detailY, detailX/aspect)), 1, 12) : 1;
    const t = startTime ? Math.min(1, (performance.now() - startTime) / 300) : 1;
    const ease = t*t*(3-2*t);
    center.lerpVectors(startFocus, focus, ease);
    object.localToWorld(worldFocus.copy(center));
    camera.position.set(worldFocus.x, worldFocus.y, 10);
    camera.zoom = THREE.MathUtils.lerp(startZoom, fit * manualZoom, ease);
    const scaleText = `${camera.zoom.toFixed(1)}×`;
    if (magnification.textContent !== scaleText) magnification.textContent = scaleText;
    camera.top = vertical;
    camera.bottom = -vertical;
    if (canvas.width !== Math.floor(canvas.clientWidth*renderer.getPixelRatio()) || canvas.height !== Math.floor(canvas.clientHeight*renderer.getPixelRatio())) renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
    camera.left = -half;
    camera.right = half;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
    labelMirrors(object.scale.x * camera.zoom * canvas.clientHeight / (2*vertical));
    if (t < 1) frame = requestAnimationFrame(draw);
    else startTime = 0;
  }
  function reset() {
    if (!object) return;
    exterior = undefined;
    object.rotation.set(current === 'hubble' || current === 'satellite' ? .62 : -.57, -.35, -.22, 'YXZ');
    highlight('', false);
  }
  new ResizeObserver(() => {
    if (!tags.hidden && horizontal !== (canvas.clientWidth > canvas.clientHeight*1.35)) {
      highlight('光学系统',false);
    } else draw();
  }).observe(canvas);
  const touches = new Map<number, THREE.Vector2>();
  function span() {
    const [a,b] = touches.values();
    return a && b ? a.distanceTo(b) : 0;
  }
  let moved = 0;
  canvas.addEventListener('click', e => {
    if (moved > 5 || !object || e.detail > 1 || !document.body.classList.contains('model-large')) return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height), camera);
    const hit = ray.intersectObject(object).find(h => h.object.visible)?.object.name;
    highlight(hit && hit !== highlighted ? hit : '');
  });
  function zoom(factor: number) {
    startTime = 0;
    manualZoom = THREE.MathUtils.clamp(manualZoom*factor,.65,2.5);
    draw();
  }
  document.getElementById('model-plus')!.onclick = () => zoom(1.2);
  document.getElementById('model-minus')!.onclick = () => zoom(1/1.2);
  document.getElementById('model-reset')!.onclick = reset;
  canvas.addEventListener('pointerdown', e => {
    moved = touches.size ? 10 : 0;
    touches.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('lostpointercapture', e => touches.delete(e.pointerId));
  canvas.addEventListener('pointermove', e => {
    const last = touches.get(e.pointerId);
    if (!last || !object) return;
    const before = span();
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last.set(e.clientX, e.clientY);
    moved += Math.hypot(dx,dy);
    if (touches.size > 1) {
      if (before > 4) zoom(span()/before);
      return;
    }
    object.rotation.y += dx*.018;
    object.rotation.x += dy*.018;
    draw();
  });
  canvas.addEventListener('wheel', e => {
    if (!document.body.classList.contains('model-large') || e.ctrlKey) return;
    e.preventDefault();
    zoom(Math.exp(-Math.sign(e.deltaY)*.12));
  }, { passive: false });
  canvas.addEventListener('dblclick',reset);
  canvas.addEventListener('keydown',e=>{
    if (!object) return;
    if(e.key==='ArrowLeft') object.rotation.y-=.25;
    else if(e.key==='ArrowRight') object.rotation.y+=.25;
    else if(e.key==='ArrowUp') object.rotation.x-=.25;
    else if(e.key==='ArrowDown') object.rotation.x+=.25;
    else if(e.key==='0') reset();
    else if(e.key==='+' || e.key==='=') zoom(1.2);
    else if(e.key==='-') zoom(1/1.2);
    else return;
    e.preventDefault();
    draw();
  });
  function show(shape: Shape) {
    if (shape!==current) {
      if (object) {
        scene.remove(object);
        object.traverse(part=>{
          if (part instanceof THREE.Mesh) {part.geometry.dispose(); part.material.dispose();}
        });
      }
      current = shape;
      object = build(shape);
      scene.add(object);
      controls();
    }
    canvas.setAttribute('aria-label',`${labels[shape]}。拖动或按方向键旋转，加减号缩放，双击或按 0 复位。`);
    reset();
    return labels[shape];
  }
  return { show, reset, restore };
}
