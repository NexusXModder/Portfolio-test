import{Renderer as Xt,Program as wt,Mesh as bt,Triangle as zt,Plane as $t,Texture as Mt,RenderTarget as Ut}from"https://esm.sh/ogl@1.0.11";const en=l=>`https://images.unsplash.com/${l}?w=1200&q=80&auto=format&fit=max`,Bt=[],At={liquid:{lensWidth:.74,lensHeight:1.18,tilt:62,roundness:1,bend:.34,reach:.38,curl:"twist",dispersion:.45,liquid:0,followCursor:!1},ribbon:{lensWidth:.8,lensHeight:.8,tilt:0,roundness:1,bend:.34,reach:.34,curl:"twist",dispersion:.4,liquid:0,followCursor:!1},vortex:{lensWidth:.7,lensHeight:.95,tilt:30,roundness:1,bend:.46,reach:.3,curl:"twist",dispersion:.5,liquid:0,followCursor:!1},arch:{lensWidth:.8,lensHeight:.8,tilt:0,roundness:1,bend:.3,reach:.36,curl:"rise",dispersion:.4,liquid:0,followCursor:!1}},Yt={portrait:.75,square:1,landscape:4/3},Et=12,Gt=45e5,St={rise:2.1,bloom:1.6,spin:2.2,deal:1.5,fade:.35},ie=(l,o)=>((l+o/2)%o+o)%o-o/2,$=l=>Math.min(Math.max(l,0),1),U=l=>1-Math.pow(1-$(l),3),Kt=l=>1-Math.pow(1-$(l),5),ue=l=>{const o=$(l);return o<.5?4*o*o*o:1-Math.pow(-2*o+2,3)/2},Vt=`#version 300 es
in vec3 position;
in vec2 uv;
uniform vec4 uRect;
uniform vec2 uResolution;
out vec2 vUv;
out vec2 vLocal;
void main() {
  vUv = uv;
  vLocal = vec2(position.x, -position.y) * uRect.zw;
  vec2 px = uRect.xy + vLocal;
  gl_Position = vec4(px.x / uResolution.x * 2.0 - 1.0, 1.0 - px.y / uResolution.y * 2.0, 0.0, 1.0);
}
`,jt=`#version 300 es
precision highp float;
uniform sampler2D tMap;
uniform vec2 uSize;
uniform vec2 uImage;
uniform float uRadius;
uniform float uAlpha;
uniform float uReady;
uniform float uShift;
uniform float uDpr;
uniform vec3 uPlaceholder;
in vec2 vUv;
in vec2 vLocal;
out vec4 fragColor;

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  float sd = roundedBox(vLocal, uSize * 0.5, min(uRadius, min(uSize.x, uSize.y) * 0.5));
  float mask = clamp(0.5 - sd * uDpr, 0.0, 1.0);
  vec2 local = vLocal / uSize + 0.5;
  float cardAspect = uSize.x / uSize.y;
  float imageAspect = uImage.x / max(uImage.y, 1.0);
  vec2 scale = imageAspect > cardAspect ? vec2(cardAspect / imageAspect, 1.0) : vec2(1.0, imageAspect / cardAspect);
  scale /= 1.08;
  vec2 uv = vec2(local.x, 1.0 - local.y);
  uv = (uv - 0.5) * scale + 0.5;
  uv.x += uShift * (1.0 - scale.x) * 0.5;
  vec3 image = texture(tMap, uv).rgb;
  vec3 color = mix(uPlaceholder, image, uReady);
  float alpha = mask * uAlpha;
  fragColor = vec4(color * alpha, alpha);
}
`,Qt=`#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`,Jt=`#version 300 es
precision highp float;
uniform sampler2D tScene;
uniform vec2 uResolution;
uniform float uDpr;
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform float uAngle;
uniform float uExponent;
uniform float uInner;
uniform float uOuter;
uniform float uFlow;
uniform float uCurl;
uniform float uDispersion;
uniform float uStrength;
uniform float uSceneAlpha;
out vec4 fragColor;

void main() {
  vec2 frag = gl_FragCoord.xy / uDpr;
  vec2 uv = frag / uResolution;
  vec2 rel = frag - vec2(uCenter.x, uResolution.y - uCenter.y);
  float ca = cos(uAngle);
  float sa = sin(uAngle);
  vec2 local = vec2(ca * rel.x + sa * rel.y, -sa * rel.x + ca * rel.y);
  vec2 k = max(abs(local) / uHalf, vec2(1e-5));
  float nd = pow(pow(k.x, uExponent) + pow(k.y, uExponent), 1.0 / uExponent);
  vec2 grad = pow(k, vec2(uExponent - 1.0)) * sign(local) / uHalf * pow(nd, 1.0 - uExponent);
  float glen = max(length(grad), 1e-6);
  float edge = (nd - 1.0) / glen;
  vec2 outward = grad / glen;
  vec2 normal = vec2(ca * outward.x - sa * outward.y, sa * outward.x + ca * outward.y);
  vec2 along = vec2(-normal.y, normal.x);

  float t = clamp((edge + uInner) / (uInner + uOuter), 0.0, 1.0);
  float ramp = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  float slope = 16.0 * t * t * (1.0 - t) * (1.0 - t);
  float reachX = rel.x / (uResolution.x * 0.5);
  float side = smoothstep(0.02, 0.3, abs(reachX)) * (uCurl == 0.0 ? sign(reachX) : uCurl);
  float lift = ramp * side * uFlow * uStrength;
  vec2 swirl = along * along.y * side * slope * uFlow * uStrength * 0.35;
  vec2 drift = vec2(0.0, -lift) - swirl;
  vec2 shifted = uv + drift / uResolution;

  vec2 texels = uResolution * uDpr;
  vec2 gx = dFdx(shifted);
  vec2 gy = dFdy(shifted);
  gx *= min(1.0, 3.0 / max(length(gx * texels), 1e-4));
  gy *= min(1.0, 3.0 / max(length(gy * texels), 1e-4));

  vec4 color = textureGrad(tScene, shifted, gx, gy);
  vec2 spread = vec2(0.0, side * slope * uFlow * uStrength) / uResolution * uDispersion;
  float spreadPx = length(spread * texels);
  if (color.a > 0.002 && spreadPx > 0.25) {
    vec3 base = color.rgb / color.a;
    vec3 sumColor = vec3(0.0);
    vec3 sumWeight = vec3(0.0);
    for (int i = 0; i < ${Et}; i++) {
      float s = (float(i) + 0.5) / float(${Et});
      vec4 c = textureGrad(tScene, shifted + spread * (s - 0.5), gx, gy);
      vec3 w = max(1.0 - abs(vec3(s) - vec3(0.15, 0.5, 0.85)) * 2.6, 0.0) * c.a;
      sumColor += c.rgb * (w / max(c.a, 0.002));
      sumWeight += w;
    }
    vec3 split = mix(base, sumColor / max(sumWeight, vec3(1e-4)), clamp(sumWeight * 2.0, 0.0, 1.0));
    color.rgb = mix(color.rgb, clamp(split, 0.0, 1.0) * color.a, smoothstep(0.25, 1.5, spreadPx));
  }

  fragColor = color * uSceneAlpha;
}
`;function tn(l,o={}){if(!l)return;const T=o.items&&o.items.length?o.items:Bt,_t=o.preset||"liquid",Ct=At[_t]||At.liquid,D=(e,t)=>e??Ct[t],W={intro:o.intro||"rise",cardHeight:o.cardHeight!==void 0?o.cardHeight:.5,gap:o.gap!==void 0?o.gap:12,radius:o.radius!==void 0?o.radius:0,fit:o.fit||"natural",lensWidth:D(o.lensWidth,"lensWidth"),lensHeight:D(o.lensHeight,"lensHeight"),tilt:D(o.tilt,"tilt"),roundness:D(o.roundness,"roundness"),bend:D(o.bend,"bend"),reach:D(o.reach,"reach"),curl:D(o.curl,"curl"),dispersion:D(o.dispersion,"dispersion"),liquid:D(o.liquid,"liquid"),followCursor:D(o.followCursor,"followCursor"),squeeze:o.squeeze!==void 0?o.squeeze:.2,focusOnClick:o.focusOnClick!==void 0?o.focusOnClick:!0,autoplay:o.autoplay!==void 0?o.autoplay:!1,interval:o.interval||4,captureWheel:o.captureWheel!==void 0?o.captureWheel:!0,captions:o.captions!==void 0?o.captions:!0};l.className=`flex-carousel ${o.className||""}`.trim(),l.style.setProperty("--flex-carousel-half",`${Math.min(Math.max(W.cardHeight,.05),1)*50}%`),l.setAttribute("role","region"),l.setAttribute("aria-roledescription","carousel"),l.setAttribute("aria-label","Image carousel"),l.setAttribute("tabIndex","0");let b=null,Ae=null,Ee=null,Se=null,_e=null,ce=null,B=null;if(W.captions){b=document.createElement("div"),b.className="flex-carousel__caption",b.setAttribute("aria-hidden","true"),b.style.display="none",b.innerHTML=`
      <span class="flex-carousel__title">
        <span class="flex-carousel__title-text"></span>
        <span class="flex-carousel__subtitle"></span>
      </span>
      <span class="flex-carousel__count">
        <span class="flex-carousel__digits">
          <span class="flex-carousel__digit"><span class="flex-carousel__reel reel-1"></span></span>
          <span class="flex-carousel__digit"><span class="flex-carousel__reel reel-2"></span></span>
        </span>
        <span class="flex-carousel__slash">/</span>
        <span>${String(T.length).padStart(2,"0")}</span>
      </span>
    `;const e=()=>"0123456789".split("").map(t=>`<span>${t}</span>`).join("");b.querySelector(".reel-1").innerHTML=e(),b.querySelector(".reel-2").innerHTML=e(),Ae=b.querySelector(".flex-carousel__title-text"),Ee=b.querySelector(".flex-carousel__subtitle"),Se=b.querySelector(".reel-1"),_e=b.querySelector(".reel-2"),ce=b.querySelector(".flex-carousel__count"),l.appendChild(b),B=document.createElement("div"),B.className="flex-carousel__live",B.setAttribute("aria-live","polite"),B.setAttribute("aria-atomic","true"),l.appendChild(B)}function te(e,t,a){if(!W.captions||!b)return;const n=T[e]||T[0];if(!n)return;t&&b.style.display==="none"&&(b.style.display="flex"),Ae&&(Ae.innerText=n.title||n.alt||""),Ee&&(Ee.innerText=n.subtitle?` ${n.subtitle}`:"");const i=String(e+1).padStart(2,"0");if(Se&&(Se.style.transform=`translateY(${-Number(i[0])*10}%)`),_e&&(_e.style.transform=`translateY(${-Number(i[1])*10}%)`),ce&&(a?ce.setAttribute("data-hidden",""):ce.removeAttribute("data-hidden")),B){const r=n.title||n.alt||`Image ${e+1}`;B.innerText=`${r}, ${e+1} of ${T.length}`}}const L=new Xt({dpr:Math.min(window.devicePixelRatio||1,2),alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1}),g=L.gl;if(!L.isWebgl2){g.getExtension("WEBGL_lose_context")?.loseContext();return}g.clearColor(0,0,0,0);const O=g.canvas;O.style.display="block",O.style.width="100%",O.style.height="100%",O.setAttribute("aria-hidden","true"),l.prepend(O);const S=new wt(g,{vertex:Vt,fragment:jt,transparent:!0,depthTest:!1,depthWrite:!1,uniforms:{tMap:{value:new Mt(g)},uRect:{value:[0,0,1,1]},uResolution:{value:[1,1]},uSize:{value:[1,1]},uImage:{value:[1,1]},uRadius:{value:16},uAlpha:{value:1},uReady:{value:0},uShift:{value:0},uDpr:{value:1},uPlaceholder:{value:[.5,.5,.5]}}});S.setBlendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);const Rt=new bt(g,{geometry:new $t(g),program:S}),N=new Ut(g,{width:2,height:2,depth:!1,minFilter:g.LINEAR_MIPMAP_LINEAR,magFilter:g.LINEAR}),M={tScene:{value:N.texture},uResolution:{value:[1,1]},uDpr:{value:1},uCenter:{value:[0,0]},uHalf:{value:[1,1]},uAngle:{value:0},uExponent:{value:2},uInner:{value:60},uOuter:{value:80},uFlow:{value:0},uCurl:{value:0},uDispersion:{value:0},uStrength:{value:0},uSceneAlpha:{value:0}},It=new bt(g,{geometry:new zt(g),program:new wt(g,{vertex:Qt,fragment:Jt,uniforms:M,depthTest:!1,depthWrite:!1})}),V=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches??!1,Lt=L.getExtension("EXT_texture_filter_anisotropic")?8:0;let k=[],v=1,q=1,f=0,_=0,p=0,P="spring",Be=0,j=0,Ce=performance.now(),ne=!0,ae=!0,A=!0,C=-1,Q=-1/0,Ye=performance.now(),Re=!1,J=0,de=0,Z=null,Ie=!1,fe="",Le=1,se=0,Ge=0,Y=!1,X=!1;const m={x:0,y:0,vx:0,vy:0,ready:!1},s={x:0,y:0,over:!1,down:!1,id:-1,startX:0,startY:0,startPos:0,dragging:!1,touch:!1,samples:[]},d={kind:"none",t:0,running:!1,done:!1,readyAt:0},u={index:-1,pending:-1,t:0,v:0,target:0};let pe=[];const kt=(e,t)=>{const a=new Mt(g,{generateMipmaps:!0,minFilter:g.LINEAR_MIPMAP_LINEAR,magFilter:g.LINEAR,anisotropy:Lt}),n={item:e,index:t,texture:a,aspect:.8,loaded:!1,failed:!1,ready:0,color:[.5,.5,.5],image:[1,1],dispose:()=>{}},i=new Image;return i.crossOrigin="anonymous",i.decoding="async",i.onload=()=>{if(!(!ae||!k.includes(n))){a.image=i,a.update(),n.image=[i.naturalWidth||1,i.naturalHeight||1],n.aspect=n.image[0]/n.image[1];try{const r=document.createElement("canvas");r.width=8,r.height=8;const c=r.getContext("2d",{willReadFrequently:!0});if(c){c.drawImage(i,0,0,8,8);const R=c.getImageData(0,0,8,8).data,I=[0,0,0];for(let y=0;y<R.length;y+=4)I[0]+=R[y],I[1]+=R[y+1],I[2]+=R[y+2];n.color=I.map(y=>y/64/255)}}catch{n.color=[.5,.5,.5]}n.loaded=!0,A=!0,x()}},i.onerror=()=>{ae&&(n.failed=!0,A=!0,x())},i.src=e.src,n.dispose=()=>{i.onload=null,i.onerror=null,g.deleteTexture(a.texture)},n},Ke=e=>{k.forEach(t=>t.dispose()),k=e.map(kt),C=-1,Z=null,Ie=!0,u.target=0,u.t=0,u.v=0,u.pending=-1,X=!1,d.readyAt=performance.now(),A=!0,x()},he=e=>{const t=Math.max(24,e.cardHeight*q),a=Yt[e.fit],n=k.map(c=>(a||c.aspect)*t),i=[];let r=0;for(let c=0;c<n.length;c++)i.push(r+n[c]/2),r+=n[c]+e.gap;return{cardH:t,widths:n,centers:i,gap:e.gap,loop:Math.max(r,1)}},ge=(e,t)=>{let a=0,n=1/0;for(let i=0;i<e.centers.length;i++){const r=Math.abs(ie(e.centers[i]-t,e.loop));r<n&&(n=r,a=i)}return a},G=(e,t)=>{const a=ge(e,t);return t+ie(e.centers[a]-t,e.loop)},Ve=(e,t,a)=>{const n=ge(e,a),i=ie(a-e.centers[n],e.loop);return Math.round((a-i-e.centers[n])/e.loop)*t.loop+t.centers[n]+i*(t.widths[n]/e.widths[n])},ve=(e,t)=>{let a=G(e,p),n=ge(e,a);const i=e.centers.length;for(let r=0;r<Math.abs(t);r++){const c=(n+(t>0?1:i-1))%i,R=t>0?e.widths[n]/2+e.gap+e.widths[c]/2:-(e.widths[c]/2+e.gap+e.widths[n]/2);a+=R,n=c}p=a,P="spring",A=!0,x()},je=(e,t)=>{const a=(t%e.centers.length+e.centers.length)%e.centers.length;p=p+ie(e.centers[a]-p,e.loop),P="spring",A=!0,x()},ke=e=>{u.index=e,u.pending=-1,u.target=1,X=!0,te(C,Y,X),A=!0,x()},H=()=>(u.pending=-1,u.target===0?!1:(u.target=0,X=!1,te(C,Y,X),A=!0,x(),!0)),me=()=>{d.running&&(d.t=1)},Pt=()=>{const e=d.running?d.t:d.done?1:0,t={sceneAlpha:1,strength:1,card:null};if(!d.done&&!d.running)return t.sceneAlpha=0,t.strength=0,t;if(e>=1)return t;const a=d.kind;return a==="rise"?(t.strength=ue((e-.3)/.65),t.card=n=>{const i=Math.min(Math.abs(n)/(v*.6),1)*.34,r=$((e-i)/.6);return{alpha:$(r*4),x:0,y:(1-Kt(r))*q*.62,scale:.5+.5*ue((r-.18)/.82)}}):a==="bloom"?(t.strength=ue((e-.2)/.8),t.card=n=>{const i=Math.min(Math.abs(n)/(v*.6),1)*.25,r=U((e-i)/.55);return{alpha:r,x:0,y:0,scale:.92+.08*r}}):a==="spin"?(t.sceneAlpha=U(e/.25),t.strength=U((e-.55)/.45)):a==="deal"?(t.strength=U((e-.45)/.5),t.card=n=>{const i=Math.min(Math.abs(n)/(v*.6),1)*.3,r=U((e-.12-i)/.5);return{alpha:U((e-i)/.12),x:-n*(1-r),y:0,scale:1}}):(t.sceneAlpha=U(e),t.strength=U(e)),t},qt=(e,t)=>{const a=V&&e.intro!=="none"?"fade":e.intro;if(d.kind=St[a]?a:"none",d.running=d.kind!=="none",d.done=!d.running,d.t=0,d.done&&(Y=!0,te(C,Y,X)),d.kind==="spin"){const n=t.loop*1.6+v;f=p+n,_=-n*3,P="spring"}},Qe=()=>{v=Math.max(1,l.clientWidth),q=Math.max(1,l.clientHeight),L.dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(Gt/(v*q))),L.setSize(v,q),N.setSize(Math.max(2,Math.round(v*L.dpr)),Math.max(2,Math.round(q*L.dpr))),M.tScene.value=N.texture,A=!0,x()},Pe=e=>{if(j=0,!ae)return;const t=W,a=Math.min(.05,Math.max(.001,(e-Ce)/1e3));if(Ce=e,!t||!k.length){ne&&(j=requestAnimationFrame(Pe));return}const n=he(t),i=k.length;let r=!1;if(Ie?(p=G(n,p),f=p,_=0,Ie=!1):Z&&Z.loop!==n.loop&&(f=Ve(Z,n,f),p=Ve(Z,n,p),s.startPos=f+(s.x-s.startX),r=!0),Z=n,!d.running&&!d.done&&(k.every(w=>w.loaded||w.failed)||e-d.readyAt>3500)&&(p=G(n,p),f=p,qt(t,n)),d.running&&(d.t=Math.min(1,d.t+a/(St[d.kind]||1)),d.t>=1&&(d.running=!1,d.done=!0,Y=!0,te(C,Y,X)),r=!0),P==="wheel"&&e-Be>150&&(p=G(n,p),P="spring"),s.dragging)r=!0;else{const w=d.running&&d.kind==="spin"?9:P==="wheel"?80:55,re=2*Math.sqrt(w),ee=Math.ceil(a/(1/240)),le=a/ee;for(let oe=0;oe<ee;oe++){const be=w*(p-f)-re*_;_+=be*le,f+=_*le}Math.abs(p-f)<.05&&Math.abs(_)<.5?(f=p,_=0):r=!0}if(Math.abs(f)>n.loop*8){const E=Math.round(f/n.loop)*n.loop;f-=E,p-=E,s.startPos-=E}const c=ge(n,f);c!==C&&(C=c,te(C,Y,X),o.onChange?.(c,T[c])),u.pending>=0&&P==="spring"&&Math.abs(p-f)<1.5&&Math.abs(_)<30&&(c===u.pending?ke(c):u.pending=-1),t.autoplay&&!V&&d.done&&u.target===0&&u.t<.01&&!s.over&&!s.down&&!Re&&P==="spring"&&Math.abs(p-f)<1&&e-Q>3e3&&e-Ye>t.interval*1e3&&(Ye=e,ve(n,1)),t.autoplay&&!V&&(r=!0);const R=Math.abs(f-Ge)/a;Ge=f;const I=V?0:Math.min(R/2600,1);se+=(I-se)*(1-Math.exp(-a/(I>se?.07:.35))),se>.001&&(r=!0);const y=V?0:t.liquid,xe=Math.max(-1,Math.min(1,_/2200)),ct=120,Dt=2*Math.sqrt(ct)*.32;de+=(ct*(xe-J)-Dt*de)*a,J+=de*a,(Math.abs(J)>5e-4||Math.abs(de)>.005)&&(r=!0);const dt=64;u.v+=(dt*(u.target-u.t)-2*Math.sqrt(dt)*u.v)*a,u.t+=u.v*a,Math.abs(u.target-u.t)<5e-4&&Math.abs(u.v)<.001?(u.t=u.target,u.v=0):r=!0;const De=$(u.t),Fe=ue(De),Ft=u.index>=0&&u.index<i?n.widths[u.index]:n.cardH,ft=Math.max(1,Math.min(1.3,q*.84/n.cardH,v*.92/Ft)),pt=1+(ft-1)*Fe;Math.abs(pt-Le)>5e-4&&(Le=pt,l.style.setProperty("--flex-carousel-lift",Le.toFixed(4)));const ye=Pt(),He=v/2,Te=q/2,ht=t.followCursor&&s.over&&!s.dragging&&!s.touch&&u.target===0,gt=ht?s.x:He,vt=ht?s.y:Te;m.ready||(m.x=He,m.y=Te,m.ready=!0);const We=110,mt=2*Math.sqrt(We)*.8;m.vx+=(We*(gt-m.x)-mt*m.vx)*a,m.vy+=(We*(vt-m.y)-mt*m.vy)*a,m.x+=m.vx*a,m.y+=m.vy*a,(Math.abs(gt-m.x)+Math.abs(vt-m.y)>.2||Math.abs(m.vx)+Math.abs(m.vy)>.5)&&(r=!0);const Ht=n.cardH;let Oe=t.lensWidth*v/2,Ne=t.lensHeight*v/2;const xt=Math.abs(J)*y;Oe*=1+xt*.16,Ne*=1-xt*.08;const Tt=m.x-J*14*y;for(let E=0;E<i;E++){const w=k[E];w.loaded&&w.ready<1&&(w.ready=Math.min(1,w.ready+a/.45),r=!0)}const Wt=!d.done;if(A||r||s.dragging){A=!1,pe=[];const E=L.dpr;S.uniforms.uResolution.value=[v,q],S.uniforms.uDpr.value=E,S.uniforms.uRadius.value=t.radius;const w=1-$(t.squeeze)*se,re=[];for(let h=0;h<i;h++){const F=n.widths[h],Ot=ie(n.centers[h]-f,n.loop);for(let Xe=-3;Xe<=3;Xe++){const K=Ot+Xe*n.loop;if(Math.abs(K)-F/2>v+40)continue;const z=ye.card?ye.card(K):null;let Me=He+K+(z?z.x:0),ze=w*(z?z.scale:1),$e=z?z.alpha:1;if(De>0)if(h===u.index&&Math.abs(K)<F)ze*=1+(ft-1)*Fe;else{const Nt=Math.min(Math.abs(K)/v,1)*.25,yt=ue(De*1.25-Nt);Me+=Math.sign(K)*yt*v*.7,$e*=1-yt}const Ue=F*ze;$e<=.001||Me+Ue/2<-40||Me-Ue/2>v+40||re.push({i:h,rel:K,x:Me,y:Te+(z?z.y:0),cw:Ue,ch:Ht*ze,alpha:$e})}}re.sort((h,F)=>Math.abs(F.rel)-Math.abs(h.rel));let ee=!0;for(const h of re){const F=k[h.i];S.uniforms.tMap.value=F.texture,S.uniforms.uRect.value=[h.x,h.y,h.cw+2,h.ch+2],S.uniforms.uSize.value=[h.cw,h.ch],S.uniforms.uImage.value=F.image,S.uniforms.uAlpha.value=h.alpha,S.uniforms.uReady.value=F.ready,S.uniforms.uShift.value=V?0:Math.max(-1,Math.min(1,h.rel/(v*.75))),S.uniforms.uPlaceholder.value=F.color,L.render({scene:Rt,target:N,clear:ee}),ee=!1,pe.push({index:h.i,x0:h.x-h.cw/2,x1:h.x+h.cw/2,y0:h.y-h.ch/2,y1:h.y+h.ch/2})}ee&&(L.bindFramebuffer(N),g.viewport(0,0,N.width,N.height),g.clear(g.COLOR_BUFFER_BIT)),L.bindFramebuffer(),N.texture.bind(),g.generateMipmap(g.TEXTURE_2D),M.uResolution.value=[v,q],M.uDpr.value=E,M.uCenter.value=[Tt,m.y],M.uHalf.value=[Math.max(Oe,1),Math.max(Ne,1)],M.uAngle.value=t.tilt*Math.PI/180,M.uExponent.value=2+Math.pow(1-$(t.roundness),1.5)*10;const le=Math.max(Oe,1),oe=Math.max(Ne,1),be=Math.max(4,t.reach*(le+oe)*.5);M.uInner.value=be,M.uOuter.value=be*1.6,M.uFlow.value=t.bend*(le+oe)*.45,M.uCurl.value=t.curl==="rise"?1:t.curl==="fall"?-1:0,M.uDispersion.value=t.dispersion*.12*(1+Math.abs(J)*y*1.2),M.uStrength.value=ye.strength*(1-Fe),M.uSceneAlpha.value=ye.sceneAlpha,L.render({scene:It})}let we="";if(s.over&&!s.dragging&&d.done&&t.focusOnClick){const E=pe.find(w=>s.x>=w.x0&&s.x<=w.x1&&s.y>=w.y0&&s.y<=w.y1);u.target>0?we="close":E&&(we="open")}we!==fe&&(fe=we,fe?l.setAttribute("data-hover",fe):l.removeAttribute("data-hover")),ne&&(r||Wt||A||s.down)&&(j=requestAnimationFrame(Pe))},x=()=>{j||!ne||!ae||(Ce=performance.now(),j=requestAnimationFrame(Pe))},qe=e=>{const t=l.getBoundingClientRect();return[e.clientX-t.left,e.clientY-t.top]},Je=e=>{if(e.button!==void 0&&e.button>0)return;me();const[t,a]=qe(e);s.down=!0,s.id=e.pointerId,s.touch=e.pointerType==="touch",s.startX=t,s.startY=a,s.x=t,s.y=a,s.startPos=f,s.dragging=!1,s.samples=[{x:t,t:performance.now()}],Q=performance.now(),Math.abs(_)>40&&(p=f,_=0),A=!0,x()},Ze=e=>{const[t,a]=qe(e);if(s.x=t,s.y=a,s.over=!0,s.down&&e.pointerId===s.id){const n=t-s.startX,i=a-s.startY,r=s.touch?10:5;if(!s.dragging){if(s.touch&&Math.abs(i)>r&&Math.abs(i)>Math.abs(n)){s.down=!1;return}if(Math.abs(n)>r){s.dragging=!0,s.startX=t,s.startPos=f,H();try{l.setPointerCapture(e.pointerId)}catch{s.dragging=!0}l.setAttribute("data-dragging","")}}if(s.dragging){f=s.startPos-(t-s.startX),p=f,_=0;const c=performance.now();for(s.samples.push({x:t,t:c});s.samples.length>2&&c-s.samples[0].t>100;)s.samples.shift()}}A=!0,x()},et=e=>{if(!s.down||e.pointerId!==s.id)return;s.down=!1,l.removeAttribute("data-dragging");const t=W;if(!t)return;const a=he(t);if(Q=performance.now(),s.dragging){s.dragging=!1;const c=performance.now(),R=s.samples[0],I=s.samples[s.samples.length-1];let y=0;R&&I&&I.t>R.t&&c-I.t<70&&(y=-((I.x-R.x)/(I.t-R.t))*1e3),_=y;const xe=G(a,f+y*.32);p=xe,Math.abs(y)>400&&Math.abs(xe-f)<1&&ve(a,y>0?1:-1),P="spring",x();return}if(H())return;const[n,i]=qe(e),r=pe.find(c=>n>=c.x0&&n<=c.x1&&i>=c.y0&&i<=c.y1);if(r)if(r.index===C&&Math.abs(p-f)<2)o.onSelect?.(r.index,T[r.index]),t.focusOnClick&&ke(r.index);else{const c=(r.x0+r.x1)/2-v/2;p=G(a,f+c),P="spring",t.focusOnClick&&(u.pending=r.index),x()}},tt=()=>{s.over=!1,A=!0,x()},nt=()=>{s.down=!1,s.dragging=!1,l.removeAttribute("data-dragging");const e=W;e&&(p=G(he(e),f),P="spring",x())},at=e=>{const t=W;if(!t||e.ctrlKey)return;let a=e.deltaX,n=e.deltaY;e.shiftKey&&Math.abs(a)<Math.abs(n)&&(a=n,n=0);const i=e.deltaMode===1?16:e.deltaMode===2?q:1,r=Math.abs(a)>Math.abs(n);if(!r&&!t.captureWheel||(e.preventDefault(),me(),Q=performance.now(),H()))return;const c=Math.max(-120,Math.min(120,(r?a:n)*i));p+=c*1.25,P="wheel",Be=performance.now(),x()},st=e=>{const t=W;if(!t)return;const a=he(t);if(e.key==="ArrowRight"||e.key==="ArrowDown")e.preventDefault(),me(),H(),Q=performance.now(),ve(a,1);else if(e.key==="ArrowLeft"||e.key==="ArrowUp")e.preventDefault(),me(),H(),Q=performance.now(),ve(a,-1);else if(e.key==="Home")e.preventDefault(),H(),je(a,0);else if(e.key==="End")e.preventDefault(),H(),je(a,k.length-1);else if(e.key==="Escape")H()&&e.preventDefault();else if(e.key==="Enter"||e.key===" "){if(e.preventDefault(),H()||C<0)return;o.onSelect?.(C,T[C]),t.focusOnClick&&ke(C)}},rt=()=>{Re=!0},lt=()=>{Re=!1},ot=()=>{document.hidden||x()};l.addEventListener("pointerdown",Je),l.addEventListener("pointermove",Ze),l.addEventListener("pointerup",et),l.addEventListener("pointerleave",tt),l.addEventListener("pointercancel",nt),l.addEventListener("wheel",at,{passive:!1}),l.addEventListener("keydown",st),l.addEventListener("focus",rt),l.addEventListener("blur",lt),document.addEventListener("visibilitychange",ot);const it=new ResizeObserver(Qe);it.observe(l);const ut=new IntersectionObserver(([e])=>{ne=e.isIntersecting,x()});return ut.observe(l),Qe(),Ke(T),{destroy:()=>{ae=!1,ne=!1,cancelAnimationFrame(j),it.disconnect(),ut.disconnect(),l.removeEventListener("pointerdown",Je),l.removeEventListener("pointermove",Ze),l.removeEventListener("pointerup",et),l.removeEventListener("pointerleave",tt),l.removeEventListener("pointercancel",nt),l.removeEventListener("wheel",at),l.removeEventListener("keydown",st),l.removeEventListener("focus",rt),l.removeEventListener("blur",lt),document.removeEventListener("visibilitychange",ot),k.forEach(e=>e.dispose()),k=[],g.getExtension("WEBGL_lose_context")?.loseContext(),O.parentNode&&O.parentNode.removeChild(O)},setItems:Ke,wake:()=>{A=!0,x()}}}export{At as BEND_PRESETS,Bt as DEFAULT_ITEMS,tn as initFlexCarousel,en as photo};
